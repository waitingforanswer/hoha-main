import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { MainLayout } from "@/components/layout";
import { supabase } from "@/integrations/supabase/client";
import { ArrowLeft, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import PostArticle from "@/components/posts/PostArticle";
import SharePostDialog from "@/components/posts/SharePostDialog";

interface Post {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  content: string | null;
  featured_image: string | null;
  published_at: string | null;
  created_at: string;
  author_name: string | null;
}

interface PostImage {
  id: string;
  image_url: string;
  caption: string | null;
  sort_order: number;
}

// Link cũ dùng mã bài viết, link mới dùng tiêu đề không dấu. Cả hai đều phải mở được.
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default function PostDetail() {
  const { slug } = useParams<{ slug: string }>();
  const [post, setPost] = useState<Post | null>(null);
  const [galleryImages, setGalleryImages] = useState<PostImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    if (slug) {
      fetchPost(slug);
    }
  }, [slug]);

  useEffect(() => {
    if (!post) return;
    document.title = post.title;
    return () => {
      document.title = "Gia Phả Dòng Họ Hà Quang";
    };
  }, [post]);

  const fetchPost = async (key: string) => {
    try {
      const { data, error } = await supabase
        .from("posts")
        .select("*, post_images(*)")
        .eq(UUID.test(key) ? "id" : "slug", key)
        .eq("is_published", true)
        .order("sort_order", { referencedTable: "post_images", ascending: true })
        .single();

      if (error) throw error;
      const { post_images, ...postData } = data;
      setPost(postData);
      setGalleryImages(post_images);
    } catch (error) {
      console.error("Error fetching post:", error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <MainLayout>
        <PostDetailSkeleton />
      </MainLayout>
    );
  }

  if (!post) {
    return (
      <MainLayout>
        <div className="min-h-[60vh] flex items-center justify-center px-4">
          <div className="text-center">
            <h2 className="text-2xl md:text-3xl font-bold text-foreground mb-4">
              Không tìm thấy bài viết
            </h2>
            <p className="text-muted-foreground text-lg mb-6">
              Bài viết này có thể đã bị xóa hoặc chưa được xuất bản
            </p>
            <Link to="/bai-viet">
              <Button size="lg" className="text-base px-6 py-3 h-auto">
                <ArrowLeft className="w-5 h-5 mr-2" />
                Quay lại danh sách
              </Button>
            </Link>
          </div>
        </div>
      </MainLayout>
    );
  }

  return (
    <MainLayout>
      {/* Back Navigation - Sticky trên mobile */}
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border/50 sm:relative sm:border-0 sm:bg-transparent">
        <div className="container px-4 md:px-6 py-3 md:py-6">
          <Link
            to="/bai-viet"
            className="inline-flex items-center gap-2 text-muted-foreground hover:text-primary transition-colors text-base font-medium"
          >
            <ArrowLeft className="w-5 h-5" />
            <span>Tất cả bài viết</span>
          </Link>
        </div>
      </div>

      <article className="pb-12 md:pb-20">
        <div className="container px-4 md:px-6 max-w-3xl mx-auto">
          <PostArticle
            title={post.title}
            excerpt={post.excerpt}
            content={post.content}
            featuredImage={post.featured_image}
            date={post.published_at || post.created_at}
            authorName={post.author_name}
            images={galleryImages}
          />

          {/* Share Button - Floating trên mobile */}
          <div className="fixed bottom-6 right-4 md:relative md:bottom-auto md:right-auto md:mt-10">
            <Button
              onClick={() => setShareOpen(true)}
              aria-label="Chia sẻ bài viết"
              size="lg"
              variant="outline"
              className="rounded-full shadow-lg md:shadow-none h-14 w-14 md:h-auto md:w-auto md:px-6 md:py-3"
            >
              <Share2 className="w-6 h-6 md:mr-2" />
              <span className="hidden md:inline text-base">Chia sẻ bài viết</span>
            </Button>
          </div>
        </div>
      </article>

      <SharePostDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        url={`${window.location.origin}/bai-viet/${post.slug}`}
      />
    </MainLayout>
  );
}

function PostDetailSkeleton() {
  return (
    <div className="container px-4 md:px-6 max-w-3xl mx-auto py-8 md:py-12">
      <Skeleton className="w-32 h-8 mb-6" />
      <Skeleton className="aspect-video rounded-2xl mb-8" />
      <Skeleton className="w-3/4 h-10 mb-4" />
      <div className="flex gap-4 mb-8">
        <Skeleton className="w-32 h-6" />
        <Skeleton className="w-24 h-6" />
      </div>
      <Skeleton className="w-full h-24 rounded-xl mb-8" />
      <div className="space-y-4">
        <Skeleton className="w-full h-6" />
        <Skeleton className="w-full h-6" />
        <Skeleton className="w-3/4 h-6" />
        <Skeleton className="w-full h-6" />
        <Skeleton className="w-5/6 h-6" />
      </div>
    </div>
  );
}
