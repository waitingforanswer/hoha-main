import { useMemo, useState } from "react";
import { Calendar, Clock } from "lucide-react";
import { format } from "date-fns";
import { vi } from "date-fns/locale";
import PostCarousel, { LightboxDialog } from "@/components/posts/PostCarousel";
import { getPostImages, getPostText, isRichContent, sanitizePostHtml } from "@/lib/postContent";

interface PostArticleProps {
  title: string;
  excerpt: string | null;
  content: string | null;
  featuredImage: string | null;
  date: string | null;
  authorName: string | null;
  images: { id: string; image_url: string; caption: string | null; sort_order: number }[];
}

const formatDate = (date: string | null) =>
  date ? format(new Date(date), "dd MMMM, yyyy", { locale: vi }) : "";

/** Phần hiển thị một bài viết, dùng chung cho trang công khai và nút "Xem trước" ở trang quản trị. */
export default function PostArticle({ title, excerpt, content, featuredImage, date, authorName, images }: PostArticleProps) {
  const contentImages = useMemo(() => getPostImages(content), [content]);
  const readTime = Math.max(1, Math.ceil(getPostText(content).split(/\s+/).length / 200));
  // Ảnh đại diện đã nằm trong bài thì không lặp lại ở đầu trang.
  const showFeatured =
    images.length === 0 && featuredImage && !contentImages.some((image) => image.url === featuredImage);

  return (
    <>
      {images.length > 0 && <PostCarousel images={images} className="mb-6 md:mb-8" />}

      {showFeatured && (
        <div className="aspect-[16/10] md:aspect-video rounded-xl md:rounded-2xl overflow-hidden mb-6 md:mb-8 shadow-card">
          <img src={featuredImage} alt={title} className="w-full h-full object-cover" />
        </div>
      )}

      <header className="mb-6 md:mb-8">
        <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-foreground mb-4 leading-tight break-words">{title}</h1>
        <div className="flex flex-wrap items-center gap-4 text-muted-foreground">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5" />
            <time className="text-base">{formatDate(date)}</time>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5" />
            <span className="text-base">{readTime} phút đọc</span>
          </div>
          {authorName && (
            <span className="text-base">
              Tác giả: <span className="font-medium">{authorName}</span>
            </span>
          )}
        </div>
      </header>

      {excerpt && (
        <div className="text-lg md:text-xl text-muted-foreground leading-relaxed mb-6 md:mb-8 p-4 md:p-6 bg-muted/30 rounded-xl border-l-4 border-primary">
          {excerpt}
        </div>
      )}

      {content && <PostContent content={content} images={contentImages} />}
    </>
  );
}

function PostContent({ content, images }: { content: string; images: { url: string; caption: string }[] }) {
  const [zoomed, setZoomed] = useState<number | null>(null);
  const html = useMemo(() => (isRichContent(content) ? sanitizePostHtml(content) : null), [content]);

  if (html === null) {
    return <div className="post-content whitespace-pre-wrap">{content}</div>;
  }

  return (
    <>
      <div
        className="post-content post-content-view"
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (target.tagName !== "IMG") return;
          const index = images.findIndex((image) => image.url === target.getAttribute("src"));
          if (index >= 0) setZoomed(index);
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      <LightboxDialog
        open={zoomed !== null}
        onOpenChange={(open) => !open && setZoomed(null)}
        images={images.map((image, index) => ({
          id: String(index),
          image_url: image.url,
          caption: image.caption || null,
          sort_order: index,
        }))}
        currentIndex={zoomed ?? 0}
        onNavigate={(direction) =>
          setZoomed((current) => ((current ?? 0) + (direction === "next" ? 1 : -1) + images.length) % images.length)
        }
      />
    </>
  );
}
