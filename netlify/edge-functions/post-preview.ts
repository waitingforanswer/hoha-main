/**
 * Zalo, Facebook... không chạy JavaScript nên chỉ đọc được thông tin có sẵn trong HTML.
 * Hàm này chạy trên Netlify, điền tiêu đề, mô tả và ảnh bìa của từng bài viết vào HTML
 * trước khi trả về. Nếu có lỗi, trang vẫn mở bình thường với thông tin chung của website.
 */

declare const Netlify: { env: { get(name: string): string | undefined } };

interface PostPreview {
  title: string;
  slug: string;
  excerpt: string | null;
  content: string | null;
  featured_image: string | null;
  post_images: { image_url: string }[];
}

const SITE_NAME = "Gia Phả Dòng Họ Hà Quang";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const REPLACED_TAGS =
  /\s*(?:<title>[\s\S]*?<\/title>|<meta\s+(?:name="(?:description|twitter:[^"]*)"|property="og:[^"]*")[^>]*>)/gi;

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const decodeEntities = (text: string) =>
  text
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

const shorten = (text: string, max = 200) => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max).replace(/\s+\S*$/, "")}…` : clean;
};

const describe = (post: PostPreview) =>
  shorten(post.excerpt?.trim() || decodeEntities((post.content ?? "").replace(/<[^>]+>/g, " "))) ||
  `Bài viết trên website ${SITE_NAME}`;

const fetchPost = async (key: string): Promise<PostPreview | null> => {
  const baseUrl = Netlify.env.get("VITE_SUPABASE_URL");
  const apiKey = Netlify.env.get("VITE_SUPABASE_PUBLISHABLE_KEY");
  if (!baseUrl || !apiKey) throw new Error("Thiếu VITE_SUPABASE_URL hoặc VITE_SUPABASE_PUBLISHABLE_KEY");

  const query = new URLSearchParams({
    select: "title,slug,excerpt,content,featured_image,post_images(image_url)",
    [UUID.test(key) ? "id" : "slug"]: `eq.${key}`,
    is_published: "eq.true",
    "post_images.order": "sort_order.asc",
    "post_images.limit": "1",
  });
  const response = await fetch(`${baseUrl}/rest/v1/posts?${query}`, {
    headers: { apikey: apiKey },
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error(`Supabase trả về ${response.status}`);
  const posts: PostPreview[] = await response.json();
  return posts[0] ?? null;
};

/** Ảnh thu nhỏ có tải được không. Chờ quá lâu thì vẫn dùng, vì Netlify chỉ chậm ở lần tạo ảnh đầu tiên. */
const isImageReady = async (url: string) => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    await response.body?.cancel();
    if (!response.ok) console.error("post-preview: ảnh thu nhỏ trả về", response.status);
    return response.ok;
  } catch {
    return true;
  }
};

const previewTags = async (post: PostPreview, origin: string) => {
  const contentImage = post.content?.match(/<img[^>]+src="([^"]+)"/i)?.[1];
  const source = post.featured_image || post.post_images[0]?.image_url || (contentImage && decodeEntities(contentImage));
  // Ảnh JPG 1200x630: cỡ chuẩn cho ảnh xem trước, và nhẹ hơn nhiều so với ảnh gốc.
  const resized =
    source &&
    `${origin}/.netlify/images?${new URLSearchParams({ url: source, w: "1200", h: "630", fit: "cover", fm: "jpg" })}`;
  const useResized = !!resized && (await isImageReady(resized));
  const image = (useResized ? resized : source) || `${origin}/logo-gia-pha.png`;
  const title = escapeHtml(post.title);
  const description = escapeHtml(describe(post));

  return [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${origin}/bai-viet/${encodeURIComponent(post.slug)}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    ...(useResized
      ? [`<meta property="og:image:width" content="1200" />`, `<meta property="og:image:height" content="630" />`]
      : []),
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
  ].join("\n    ");
};

export default async (request: Request, context: { next: () => Promise<Response> }) => {
  const url = new URL(request.url);
  const key = url.pathname.split("/")[2] ?? "";
  if (!/^[a-z0-9-]+$/i.test(key)) return;

  const [page, post] = await Promise.all([
    context.next(),
    fetchPost(key).catch((error) => {
      console.error("post-preview:", error);
      return null;
    }),
  ]);
  if (!post || !page.headers.get("content-type")?.includes("text/html")) return page;

  const html = await page.text();
  const headers = new Headers(page.headers);
  headers.delete("content-length");
  headers.delete("etag");
  const tags = await previewTags(post, url.origin);
  return new Response(
    html.replace(REPLACED_TAGS, "").replace("</head>", () => `  ${tags}\n  </head>`),
    { status: page.status, headers }
  );
};

export const config = {
  path: "/bai-viet/:slug",
  onError: "bypass",
};
