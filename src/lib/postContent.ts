import createDOMPurify from "dompurify";

/**
 * Nội dung bài viết được lưu trong cột `posts.content` theo 1 trong 2 dạng:
 * - Bài cũ: chữ thuần (plain text).
 * - Bài soạn bằng trình soạn thảo mới: HTML.
 */

const RICH_CONTENT = /^\s*<(p|h[1-6]|ul|ol|blockquote|figure|hr)[\s>/]/i;
const YOUTUBE_EMBED = /^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]{11}$/;

export const isRichContent = (content: string) => RICH_CONTENT.test(content);

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Chuyển chữ thuần thành HTML, mỗi dòng là một đoạn. */
export const plainTextToHtml = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");

export const toEditorHtml = (content: string) =>
  !content || isRichContent(content) ? content : plainTextToHtml(content);

// Bản DOMPurify riêng để hook bên dưới không ảnh hưởng nơi khác.
const purifier = createDOMPurify(window);

purifier.addHook("uponSanitizeElement", (node, data) => {
  if (data.tagName !== "iframe") return;
  const element = node as Element;
  if (!YOUTUBE_EMBED.test(element.getAttribute("src") || "")) element.remove();
});

export const sanitizePostHtml = (html: string) =>
  purifier.sanitize(html, {
    ALLOWED_TAGS: [
      "p", "br", "h2", "h3", "strong", "b", "em", "i", "u", "s", "a", "ul", "ol", "li",
      "blockquote", "hr", "figure", "figcaption", "img", "video", "iframe",
    ],
    ALLOWED_ATTR: [
      "href", "target", "rel", "src", "alt", "style", "controls", "preload", "playsinline",
      "allowfullscreen", "referrerpolicy", "loading", "title", "start", "data-media", "data-size",
    ],
    ALLOW_DATA_ATTR: false,
  });

/** Lấy phần chữ (để đếm từ, kiểm tra bài trống). */
export const getPostText = (content: string | null) => {
  if (!content) return "";
  if (!isRichContent(content)) return content.trim();
  const spaced = content.replace(/<\/(p|h[1-6]|li|figcaption)>|<br\s*\/?>/gi, " $&");
  const doc = new DOMParser().parseFromString(spaced, "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
};

export const getPostImages = (content: string | null) => {
  if (!content || !isRichContent(content)) return [];
  const doc = new DOMParser().parseFromString(content, "text/html");
  return Array.from(doc.querySelectorAll("img[src]")).map((img) => ({
    url: img.getAttribute("src")!,
    caption: img.closest("figure")?.querySelector("figcaption")?.textContent || "",
  }));
};

/** Link file video tải trực tiếp lên website (không tính YouTube). */
export const getPostVideoFiles = (content: string | null) => {
  if (!content || !isRichContent(content)) return [];
  const doc = new DOMParser().parseFromString(content, "text/html");
  return Array.from(doc.querySelectorAll("video[src]")).map((v) => v.getAttribute("src")!);
};

export const getYoutubeId = (input: string): string | null => {
  try {
    const raw = input.trim();
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = url.hostname.replace(/^(www|m|music)\./, "");
    let id: string | null = null;
    if (host === "youtu.be") {
      id = url.pathname.split("/")[1];
    } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      id =
        url.pathname === "/watch"
          ? url.searchParams.get("v")
          : url.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/]+)/)?.[1] ?? null;
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
};

export const youtubeEmbedUrl = (id: string) => `https://www.youtube-nocookie.com/embed/${id}`;
