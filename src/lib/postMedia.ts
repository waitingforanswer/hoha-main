import { supabase } from "@/integrations/supabase/client";

export const POST_BUCKET = "post-images";
export const POST_DRAFT_PREFIX = "post-draft:";

// Gói Supabase miễn phí có giới hạn dung lượng và băng thông, nên chỉ nhận clip ngắn.
export const MAX_VIDEO_MB = 25;

const storagePath = (url: string) => {
  try {
    const match = new URL(url).pathname.match(new RegExp(`/object/public/${POST_BUCKET}/(.+)$`));
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
};

const localDrafts = () => {
  const drafts: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(POST_DRAFT_PREFIX)) drafts.push(localStorage.getItem(key) || "");
  }
  return drafts.join("\n");
};

/**
 * Xóa các file không còn bài viết hoặc bản nháp nào dùng tới.
 * Nếu không kiểm tra được thì giữ lại file: thừa file vẫn tốt hơn mất ảnh.
 */
export const removeUnusedMedia = async (urls: (string | null | undefined)[]) => {
  const paths = [...new Set(urls.map((url) => url && storagePath(url)).filter(Boolean))] as string[];
  if (paths.length === 0) return;

  try {
    const [posts, images] = await Promise.all([
      supabase.from("posts").select("content, featured_image"),
      supabase.from("post_images").select("image_url"),
    ]);
    if (posts.error || images.error) return;

    const inUse = JSON.stringify([posts.data, images.data]) + localDrafts();
    const unused = paths.filter((path) => !inUse.includes(path));
    if (unused.length > 0) await supabase.storage.from(POST_BUCKET).remove(unused);
  } catch (error) {
    console.error("Media cleanup error:", error);
  }
};

/** Kiểm tra trình duyệt có phát được video không (video HEVC của iPhone thường không phát được). */
const canPlayVideo = (file: File) =>
  new Promise<boolean>((resolve) => {
    const video = document.createElement("video");
    const objectUrl = URL.createObjectURL(file);
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 15000);
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => finish(video.videoWidth > 0);
    video.onerror = () => finish(false);
    video.src = objectUrl;
  });

export const uploadPostVideo = async (file: File): Promise<string> => {
  if (!file.type.startsWith("video/")) throw new Error("Vui lòng chọn một file video.");
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
    throw new Error(
      `Video này nặng ${Math.ceil(file.size / 1024 / 1024)}MB, vượt mức ${MAX_VIDEO_MB}MB. Hãy đăng lên YouTube rồi dán link vào ô bên trên.`
    );
  }
  if (!(await canPlayVideo(file))) {
    throw new Error(
      "Trình duyệt không phát được định dạng video này nên người xem cũng có thể không xem được. Hãy đăng lên YouTube rồi dán link."
    );
  }

  const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
  const path = `videos/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage
    .from(POST_BUCKET)
    .upload(path, file, { contentType: file.type, cacheControl: "31536000" });
  if (error) throw error;
  return supabase.storage.from(POST_BUCKET).getPublicUrl(path).data.publicUrl;
};
