import { POST_DRAFT_PREFIX } from "@/lib/postMedia";
import type { GalleryItem } from "@/components/admin/PostImageGallery";

export interface PostFormValues {
  title: string;
  excerpt: string;
  content: string;
  featuredImage: string | null;
  publishedAt: string;
  authorName: string;
  gallery: GalleryItem[];
}

export interface PostDraft {
  values: PostFormValues;
  /** File đã tải lên trong lúc soạn, để dọn nếu cuối cùng không dùng. */
  uploads: string[];
  savedAt: string;
  /** updated_at của bài lúc bắt đầu sửa, để biết bài có bị người khác sửa sau đó không. */
  baseUpdatedAt: string | null;
}

const draftKey = (postId: string | null) => POST_DRAFT_PREFIX + (postId ?? "new");

export const readDraft = (postId: string | null): PostDraft | null => {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey(postId)) || "null");
    return draft?.values && Array.isArray(draft.values.gallery) ? draft : null;
  } catch {
    return null;
  }
};

export const writeDraft = (postId: string | null, draft: PostDraft) => {
  try {
    localStorage.setItem(draftKey(postId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
};

export const clearDraft = (postId: string | null) => {
  try {
    localStorage.removeItem(draftKey(postId));
  } catch {
    // Trình duyệt chặn lưu trữ thì cũng không có gì để xóa.
  }
};
