export const POST_BUCKET = "post-images";
export const POST_DRAFT_PREFIX = "post-draft:";

// Gói Supabase miễn phí có giới hạn dung lượng và băng thông, nên chỉ nhận clip ngắn.
export const MAX_VIDEO_MB = 25;

export const storagePath = (url: string | null | undefined): string | null => {
  if (!url) return null;
  try {
    const match = new URL(url).pathname.match(new RegExp(`/object/public/${POST_BUCKET}/(.+)$`));
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
};

/** File đang được một bản nháp trên máy này dùng. */
export const usedInLocalDrafts = (path: string) => {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(POST_DRAFT_PREFIX) && localStorage.getItem(key)?.includes(path)) return true;
  }
  return false;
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

/** Báo lỗi dễ hiểu nếu video không phù hợp để tải lên. */
export const validatePostVideo = async (file: File) => {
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
};
