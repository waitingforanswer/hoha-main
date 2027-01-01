import { useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { POST_BUCKET, storagePath, usedInLocalDrafts } from "@/lib/postMedia";

export type PostInput = Omit<TablesInsert<"posts">, "id" | "created_at" | "updated_at">;

export interface GalleryRow {
  id?: string;
  image_url: string;
  caption: string | null;
  sort_order: number;
}

export interface PostsApi {
  list: () => Promise<Tables<"posts">[]>;
  gallery: (postId: string) => Promise<Tables<"post_images">[]>;
  /** Tạo bài mới khi postId là null. Trả về id của bài. */
  save: (postId: string | null, post: Partial<PostInput>) => Promise<string>;
  saveGallery: (postId: string, removedIds: string[], rows: GalleryRow[]) => Promise<void>;
  remove: (postId: string) => Promise<void>;
  upload: (folder: string, file: File) => Promise<{ url: string; path: string }>;
  /** Xóa các file không còn bài viết hoặc bản nháp nào dùng tới. */
  cleanup: (urls: (string | null | undefined)[]) => Promise<void>;
}

const extensionOf = (file: File) =>
  file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || (file.type.startsWith("video/") ? "mp4" : "jpg");

const publicUrl = (path: string) => supabase.storage.from(POST_BUCKET).getPublicUrl(path).data.publicUrl;

const uploadOptions = (file: File) => ({ contentType: file.type, cacheControl: "31536000" });

const cleanupPaths = (urls: (string | null | undefined)[]) =>
  [...new Set(urls.map(storagePath))].filter((path): path is string => !!path && !usedInLocalDrafts(path));

/** Quản trị viên chính: có phiên Supabase Auth, ghi trực tiếp và được RLS kiểm tra. */
const directApi: PostsApi = {
  async list() {
    const { data, error } = await supabase.from("posts").select("*").order("updated_at", { ascending: false });
    if (error) throw error;
    return data;
  },
  async gallery(postId) {
    const { data, error } = await supabase
      .from("post_images")
      .select("*")
      .eq("post_id", postId)
      .order("sort_order", { ascending: true });
    if (error) throw error;
    return data;
  },
  async save(postId, post) {
    // .select().single() để báo lỗi khi không có quyền, thay vì im lặng không lưu gì.
    const query = postId
      ? supabase.from("posts").update(post).eq("id", postId)
      : supabase.from("posts").insert(post as PostInput);
    const { data, error } = await query.select("id").single();
    if (error) throw error;
    return data.id;
  },
  async saveGallery(postId, removedIds, rows) {
    if (removedIds.length > 0) {
      const { error } = await supabase.from("post_images").delete().in("id", removedIds);
      if (error) throw error;
    }
    for (const { id, ...row } of rows) {
      if (!id) continue;
      const { error } = await supabase.from("post_images").update(row).eq("id", id);
      if (error) throw error;
    }
    const added = rows.filter((r) => !r.id).map(({ id: _id, ...row }) => ({ ...row, post_id: postId }));
    if (added.length > 0) {
      const { error } = await supabase.from("post_images").insert(added);
      if (error) throw error;
    }
  },
  async remove(postId) {
    const { error } = await supabase.from("posts").delete().eq("id", postId).select("id").single();
    if (error) throw error;
  },
  async upload(folder, file) {
    const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${extensionOf(file)}`;
    const { error } = await supabase.storage.from(POST_BUCKET).upload(path, file, uploadOptions(file));
    if (error) throw error;
    return { url: publicUrl(path), path };
  },
  async cleanup(urls) {
    const paths = cleanupPaths(urls);
    if (paths.length === 0) return;
    // Nếu không kiểm tra được thì giữ lại file: thừa file vẫn tốt hơn mất ảnh.
    const [posts, images] = await Promise.all([
      supabase.from("posts").select("content, featured_image"),
      supabase.from("post_images").select("image_url"),
    ]);
    if (posts.error || images.error) return;
    const inUse = JSON.stringify([posts.data, images.data]);
    const unused = paths.filter((path) => !inUse.includes(path));
    if (unused.length > 0) await supabase.storage.from(POST_BUCKET).remove(unused);
  },
};

/** Quản trị viên phụ: đăng nhập bằng tài khoản app, mọi thao tác đi qua Edge Function kiểm tra quyền. */
const createFunctionApi = (token: string): PostsApi => {
  const call = async <T,>(body: Record<string, unknown>): Promise<T> => {
    const { data, error } = await supabase.functions.invoke("manage-posts", {
      headers: { Authorization: `Bearer ${token}` },
      body,
    });
    if (error) {
      const details = error.context instanceof Response ? await error.context.json().catch(() => null) : null;
      throw details?.error ?? { message: "Không kết nối được máy chủ" };
    }
    return data as T;
  };

  return {
    list: () => call({ action: "list" }),
    gallery: (postId) => call({ action: "gallery", postId }),
    save: async (postId, post) => (await call<{ id: string }>({ action: "save", postId, post })).id,
    saveGallery: async (postId, removedIds, rows) => {
      if (removedIds.length === 0 && rows.length === 0) return;
      await call({ action: "save_gallery", postId, removedIds, rows });
    },
    remove: async (postId) => {
      await call({ action: "delete", postId });
    },
    upload: async (folder, file) => {
      const signed = await call<{ path: string; token: string }>({
        action: "upload_url",
        folder,
        extension: extensionOf(file),
      });
      const { error } = await supabase.storage
        .from(POST_BUCKET)
        .uploadToSignedUrl(signed.path, signed.token, file, uploadOptions(file));
      if (error) throw error;
      return { url: publicUrl(signed.path), path: signed.path };
    },
    cleanup: async (urls) => {
      const paths = cleanupPaths(urls);
      if (paths.length === 0) return;
      await call({ action: "cleanup", paths }).catch((error) => console.error("Media cleanup error:", error));
    },
  };
};

export const usePostsApi = (): PostsApi => {
  const { supabaseUser, appSession } = useAdminAuth();
  const token = supabaseUser ? null : appSession?.token ?? null;
  return useMemo(() => (token ? createFunctionApi(token) : directApi), [token]);
};
