// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from "npm:@supabase/supabase-js@2";

// Quản lý bài viết cho quản trị viên phụ đăng nhập bằng tài khoản app (username/số điện thoại).
// Các tài khoản này không có phiên Supabase Auth nên RLS chặn ghi trực tiếp;
// hàm này kiểm tra phiên + quyền MANAGE_POSTS rồi mới ghi bằng service role.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET = "post-images";
const UPLOAD_FOLDERS = ["featured", "gallery", "content", "videos"];
const UPLOAD_EXTENSIONS = ["jpg", "jpeg", "png", "gif", "webp", "avif", "bmp", "mp4", "mov", "m4v", "webm", "3gp", "ogv"];
const POST_FIELDS = ["title", "slug", "excerpt", "content", "featured_image", "is_published", "published_at", "author_name"];

const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const fail = (status: number, code: string, message: string) => json({ error: { code, message } }, status);

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

interface Editor {
  id: string;
  name: string;
}

/** Trả về người dùng nếu phiên còn hạn, tài khoản đang hoạt động và được giao quyền đăng bài. */
async function authorize(req: Request): Promise<Editor | Response> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return fail(401, "SESSION_EXPIRED", "Chưa đăng nhập");

  const { data: session, error: sessionError } = await supabase
    .from("app_user_sessions")
    .select("app_user_id, expires_at")
    .eq("token", token)
    .maybeSingle();
  if (sessionError) throw sessionError;
  if (!session || new Date(session.expires_at) <= new Date()) {
    return fail(401, "SESSION_EXPIRED", "Phiên đăng nhập đã hết hạn");
  }

  const userId = session.app_user_id;
  const [user, roles, permissions] = await Promise.all([
    supabase.from("app_users").select("full_name, username, status").eq("id", userId).maybeSingle(),
    supabase.from("app_user_roles").select("roles:role_id(code)").eq("app_user_id", userId),
    supabase.from("user_permissions").select("permissions:permission_id(code)").eq("user_id", userId),
  ]);
  const queryError = user.error || roles.error || permissions.error;
  if (queryError) throw queryError;

  // Không dùng app_user_has_permission vì hàm đó không kiểm tra vai trò quản trị:
  // người đã bị gỡ vai trò sub_admin nhưng còn quyền cũ vẫn sẽ đăng bài được.
  const roleCodes = (roles.data || []).map((r: any) => r.roles?.code?.toLowerCase());
  const granted = (permissions.data || []).some((p: any) => p.permissions?.code === "MANAGE_POSTS");
  const allowed = roleCodes.includes("admin") || (roleCodes.includes("sub_admin") && granted);

  if (!user.data || user.data.status !== "ACTIVE" || !allowed) {
    return fail(403, "42501", "Bạn không có quyền quản lý bài viết");
  }
  return { id: userId, name: user.data.full_name || user.data.username };
}

const pick = (source: Record<string, unknown>, fields: string[]) =>
  Object.fromEntries(fields.filter((f) => source?.[f] !== undefined).map((f) => [f, source[f]]));

async function handle(body: any, editor: Editor): Promise<Response> {
  switch (body.action) {
    case "list": {
      const { data, error } = await supabase.from("posts").select("*").order("updated_at", { ascending: false });
      if (error) throw error;
      return json(data);
    }

    case "gallery": {
      const { data, error } = await supabase
        .from("post_images")
        .select("*")
        .eq("post_id", body.postId)
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return json(data);
    }

    case "save": {
      const post = { ...pick(body.post, POST_FIELDS), updated_by: editor.name };
      const query = body.postId
        ? supabase.from("posts").update(post).eq("id", body.postId)
        : supabase.from("posts").insert(post);
      const { data, error } = await query.select("id").single();
      if (error) throw error;
      return json(data);
    }

    case "save_gallery": {
      const { postId, removedIds = [], rows = [] } = body;
      if (!postId) return fail(400, "BAD_REQUEST", "Thiếu mã bài viết");
      if (removedIds.length > 0) {
        const { error } = await supabase.from("post_images").delete().eq("post_id", postId).in("id", removedIds);
        if (error) throw error;
      }
      const fields = ["image_url", "caption", "sort_order"];
      for (const row of rows.filter((r: { id?: string }) => r.id)) {
        const { error } = await supabase
          .from("post_images")
          .update(pick(row, fields))
          .eq("post_id", postId)
          .eq("id", row.id);
        if (error) throw error;
      }
      const added = rows
        .filter((r: { id?: string }) => !r.id)
        .map((r: Record<string, unknown>) => ({ ...pick(r, fields), post_id: postId }));
      if (added.length > 0) {
        const { error } = await supabase.from("post_images").insert(added);
        if (error) throw error;
      }
      return json({ success: true });
    }

    case "delete": {
      const { data, error } = await supabase.from("posts").delete().eq("id", body.postId).select("id").single();
      if (error) throw error;
      return json(data);
    }

    case "upload_url": {
      const extension = String(body.extension || "").toLowerCase();
      if (!UPLOAD_FOLDERS.includes(body.folder) || !UPLOAD_EXTENSIONS.includes(extension)) {
        return fail(400, "BAD_REQUEST", "Định dạng file không được hỗ trợ");
      }
      const path = `${body.folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${extension}`;
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error) throw error;
      return json({ path: data.path, token: data.token });
    }

    case "cleanup": {
      const paths = (Array.isArray(body.paths) ? body.paths : []).filter(
        (p: unknown) => typeof p === "string" && p.length > 10 && UPLOAD_FOLDERS.includes(p.split("/")[0])
      );
      if (paths.length === 0) return json({ removed: 0 });
      const [posts, images] = await Promise.all([
        supabase.from("posts").select("content, featured_image"),
        supabase.from("post_images").select("image_url"),
      ]);
      if (posts.error || images.error) throw posts.error || images.error;
      const inUse = JSON.stringify([posts.data, images.data]);
      const unused = paths.filter((p: string) => !inUse.includes(p));
      if (unused.length > 0) {
        const { error } = await supabase.storage.from(BUCKET).remove(unused);
        if (error) throw error;
      }
      return json({ removed: unused.length });
    }

    default:
      return fail(400, "BAD_REQUEST", "Yêu cầu không hợp lệ");
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail(405, "BAD_REQUEST", "Method not allowed");

  try {
    const editor = await authorize(req);
    if (editor instanceof Response) return editor;
    return await handle(await req.json(), editor);
  } catch (error) {
    const { code = "INTERNAL", message = "Lỗi máy chủ" } = (error ?? {}) as { code?: string; message?: string };
    console.error("manage-posts error:", code, message);
    return fail(code === "23505" ? 409 : 500, code, message);
  }
});
