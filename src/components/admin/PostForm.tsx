import { useCallback, useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { Eye, Image as ImageIcon, Loader2, PenLine, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { useImageUpload } from "@/hooks/useImageUpload";
import { useToast } from "@/hooks/use-toast";
import { getPostImages, getPostText, getPostVideoFiles, toEditorHtml } from "@/lib/postContent";
import { POST_BUCKET, removeUnusedMedia } from "@/lib/postMedia";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogOverlay, DialogPortal } from "@/components/ui/dialog";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import PostArticle from "@/components/posts/PostArticle";
import PostImageGallery from "./PostImageGallery";
import RichTextEditor from "./post-editor/RichTextEditor";
import { clearDraft, readDraft, writeDraft, type PostFormValues } from "./post-editor/postDraft";

type Post = Tables<"posts">;

interface PostFormProps {
  post: Post | null;
  onClose: () => void;
  onSaved: () => void;
}

const LOCAL_DATE = "yyyy-MM-dd'T'HH:mm";

const initialValues = (post: Post | null, defaultAuthor: string): PostFormValues => ({
  title: post?.title ?? "",
  excerpt: post?.excerpt ?? "",
  content: toEditorHtml(post?.content ?? ""),
  featuredImage: post?.featured_image ?? null,
  publishedAt: format(post?.published_at ? new Date(post.published_at) : new Date(), LOCAL_DATE),
  authorName: post ? post.author_name ?? "" : defaultAuthor,
  gallery: [],
});

const generateSlug = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-") || "bai-viet";

const saveErrorMessage = (error: { code?: string; message?: string }) =>
  error.code === "42501" || error.code === "PGRST116"
    ? "Tài khoản này không có quyền lưu bài viết, hoặc phiên đăng nhập đã hết hạn. Nội dung vẫn được giữ trên máy này, hãy đăng nhập lại rồi mở bài để lưu."
    : `${error.message || "Không thể lưu bài viết"}. Nội dung vẫn được giữ trên máy này.`;

/**
 * Màn hình soạn bài viết. Được gắn mới mỗi lần mở, nên dữ liệu chỉ khởi tạo một lần:
 * quay lại từ tab khác (ví dụ sang Zalo để copy) không làm mất nội dung đang viết.
 */
export default function PostForm({ post, onClose, onSaved }: PostFormProps) {
  const { supabaseUser, appUser } = useAdminAuth();
  const { toast } = useToast();
  // Tên này hiện công khai trong bài, nên không dùng nguyên địa chỉ email.
  const currentUserName: string =
    supabaseUser?.user_metadata?.full_name || supabaseUser?.email?.split("@")[0] || appUser?.full_name || "Admin";

  const [restored] = useState(() => readDraft(post?.id ?? null));
  const [baseline, setBaseline] = useState(() => initialValues(post, currentUserName));
  const [values, setValues] = useState<PostFormValues>(() => restored?.values ?? baseline);
  const [showRestored, setShowRestored] = useState(!!restored);
  const [editorKey, setEditorKey] = useState(0);
  const [galleryStatus, setGalleryStatus] = useState<"loading" | "ready" | "error">(post ? "loading" : "ready");
  const [preview, setPreview] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [saving, setSaving] = useState<"draft" | "publish" | null>(null);
  const [busyCount, setBusyCount] = useState(0);
  const [autosave, setAutosave] = useState<{ at: Date } | "failed" | null>(null);

  const uploadsRef = useRef<string[]>(restored?.uploads ?? []);
  const savedIdRef = useRef<string | null>(post?.id ?? null);
  const finishedRef = useRef(false);
  const featuredInputRef = useRef<HTMLInputElement>(null);

  const { uploading: uploadingFeatured, uploadImage } = useImageUpload({
    bucket: POST_BUCKET,
    folder: "featured",
    maxSizeMB: 2,
    maxWidthOrHeight: 1920,
  });
  const { uploadImages: uploadContentImages } = useImageUpload({
    bucket: POST_BUCKET,
    folder: "content",
    maxSizeMB: 2,
    maxWidthOrHeight: 1920,
  });

  const set = <K extends keyof PostFormValues>(key: K, value: PostFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const onBusyChange = useCallback((busy: boolean) => setBusyCount((n) => n + (busy ? 1 : -1)), []);
  const onUploaded = useCallback((urls: string[]) => {
    uploadsRef.current = [...uploadsRef.current, ...urls];
  }, []);

  // Tải album của bài đang sửa.
  const loadGallery = useCallback(async () => {
    if (!post) return;
    setGalleryStatus("loading");
    const { data, error } = await supabase
      .from("post_images")
      .select("*")
      .eq("post_id", post.id)
      .order("sort_order", { ascending: true });
    if (error) {
      setGalleryStatus("error");
      return;
    }
    const gallery = data.map((image) => ({ id: image.id, url: image.image_url, caption: image.caption ?? "" }));
    setBaseline((current) => ({ ...current, gallery }));
    if (!restored) setValues((current) => ({ ...current, gallery }));
    setGalleryStatus("ready");
  }, [post, restored]);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  const dirty = galleryStatus === "ready" && JSON.stringify(values) !== JSON.stringify(baseline);
  const uploading = busyCount > 0 || uploadingFeatured;

  // Tự lưu bản đang viết vào trình duyệt.
  const latest = useRef({ values, dirty });
  latest.current = { values, dirty };
  const saveLocal = useCallback(() => {
    if (finishedRef.current || !latest.current.dirty) return;
    const at = new Date();
    const ok = writeDraft(post?.id ?? null, {
      values: latest.current.values,
      uploads: uploadsRef.current,
      savedAt: at.toISOString(),
      baseUpdatedAt: post?.updated_at ?? null,
    });
    setAutosave(ok ? { at } : "failed");
  }, [post]);

  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(saveLocal, 800);
    return () => clearTimeout(timer);
  }, [values, dirty, saveLocal]);

  useEffect(() => {
    window.addEventListener("pagehide", saveLocal);
    return () => {
      window.removeEventListener("pagehide", saveLocal);
      saveLocal();
    };
  }, [saveLocal]);

  useEffect(() => {
    if (!dirty && !uploading) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, uploading]);

  const requestClose = () => {
    if (saving) return;
    if (uploading) {
      toast({ title: "Đang tải ảnh hoặc video", description: "Vui lòng chờ tải xong rồi hãy đóng." });
      return;
    }
    if (dirty) setConfirmClose(true);
    else {
      finishedRef.current = true;
      clearDraft(post?.id ?? null);
      onClose();
    }
  };

  const keepAndClose = () => {
    saveLocal();
    onClose();
  };

  const discard = () => {
    clearDraft(post?.id ?? null);
    void removeUnusedMedia(uploadsRef.current);
    uploadsRef.current = [];
  };

  const discardAndClose = () => {
    finishedRef.current = true;
    discard();
    onClose();
  };

  const startOver = () => {
    discard();
    setValues(baseline);
    setEditorKey((key) => key + 1);
    setShowRestored(false);
    setAutosave(null);
  };

  const uploadFeatured = async (file: File | undefined) => {
    if (!file) return;
    const result = await uploadImage(file);
    if (!result) return;
    onUploaded([result.url]);
    set("featuredImage", result.url);
  };

  const saveGallery = async (postId: string) => {
    const kept = new Set(values.gallery.map((item) => item.id));
    const removedIds = baseline.gallery.filter((item) => !kept.has(item.id)).map((item) => item.id!);
    if (removedIds.length > 0) {
      const { error } = await supabase.from("post_images").delete().in("id", removedIds);
      if (error) throw error;
    }
    const rows = values.gallery.map((item, index) => ({
      id: item.id,
      post_id: postId,
      image_url: item.url,
      caption: item.caption.trim() || null,
      sort_order: index,
    }));
    for (const { id, ...row } of rows.filter((r) => r.id)) {
      const { error } = await supabase.from("post_images").update(row).eq("id", id!);
      if (error) throw error;
    }
    const added = rows.filter((r) => !r.id).map(({ id: _id, ...row }) => row);
    if (added.length > 0) {
      const { error } = await supabase.from("post_images").insert(added);
      if (error) throw error;
    }
  };

  const save = async (publish: boolean) => {
    const title = values.title.trim();
    if (!title) {
      setPreview(false);
      toast({ title: "Chưa có tiêu đề", description: "Vui lòng nhập tiêu đề bài viết.", variant: "destructive" });
      return;
    }
    if (galleryStatus !== "ready") {
      toast({ title: "Chưa tải được album ảnh của bài", description: "Vui lòng thử lại sau giây lát.", variant: "destructive" });
      return;
    }

    setSaving(publish ? "publish" : "draft");
    try {
      const contentImages = getPostImages(values.content);
      const data = {
        title,
        excerpt: values.excerpt.trim() || null,
        content: values.content || null,
        featured_image: values.featuredImage ?? values.gallery[0]?.url ?? contentImages[0]?.url ?? null,
        is_published: publish,
        published_at: values.publishedAt ? new Date(values.publishedAt).toISOString() : null,
        author_name: values.authorName.trim() || currentUserName,
        updated_by: currentUserName,
      };

      // .select().single() để báo lỗi khi không có quyền, thay vì im lặng không lưu gì.
      if (savedIdRef.current) {
        const { error } = await supabase.from("posts").update(data).eq("id", savedIdRef.current).select("id").single();
        if (error) throw error;
      } else {
        const slug = generateSlug(title);
        const insert = (value: string) =>
          supabase.from("posts").insert({ ...data, slug: value }).select("id").single();
        let result = await insert(slug);
        // Trùng tiêu đề với bài khác.
        if (result.error?.code === "23505") result = await insert(`${slug}-${Date.now().toString(36)}`);
        if (result.error) throw result.error;
        savedIdRef.current = result.data.id;
      }

      await saveGallery(savedIdRef.current!);

      finishedRef.current = true;
      clearDraft(post?.id ?? null);
      void removeUnusedMedia([
        ...uploadsRef.current,
        baseline.featuredImage,
        ...baseline.gallery.map((item) => item.url),
        ...getPostImages(baseline.content).map((image) => image.url),
        ...getPostVideoFiles(baseline.content),
      ]);
      toast({ title: publish ? (post?.is_published ? "Đã cập nhật bài viết!" : "Đã đăng bài viết!") : "Đã lưu bản nháp!" });
      onSaved();
    } catch (error) {
      console.error("Save error:", error);
      saveLocal();
      toast({ title: "Chưa lưu được bài viết", description: saveErrorMessage(error as { code?: string }), variant: "destructive" });
      setSaving(null);
    }
  };

  const disabled = !!saving || uploading || galleryStatus !== "ready";
  const hasContent = !!(getPostText(values.content) || values.content.includes("<figure") || values.gallery.length);
  const staleDraft = restored && post && restored.baseUpdatedAt !== post.updated_at;

  return (
    <Dialog open onOpenChange={(next) => !next && requestClose()}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col bg-background"
          onInteractOutside={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <header className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2 md:px-6 md:py-3">
            <Button type="button" variant="ghost" size="icon" onClick={requestClose} aria-label="Đóng" title="Đóng">
              <X className="h-5 w-5" />
            </Button>
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="truncate font-serif text-lg font-bold md:text-xl">
                {post ? "Chỉnh sửa bài viết" : "Bài viết mới"}
              </DialogPrimitive.Title>
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {uploading
                  ? "Đang tải ảnh hoặc video..."
                  : autosave === "failed"
                    ? "Không tự lưu được trên máy này, hãy bấm lưu thường xuyên"
                    : autosave
                      ? `Đã tự lưu trên máy này lúc ${format(autosave.at, "HH:mm")}`
                      : "Nội dung sẽ được tự lưu khi bạn viết"}
              </p>
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              <Button type="button" variant="ghost" className="flex-1 px-3 sm:flex-none" onClick={() => setPreview(!preview)}>
                {preview ? <PenLine className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                {preview ? "Viết tiếp" : "Xem trước"}
              </Button>
              {!post?.is_published && (
                <Button type="button" variant="outline" className="flex-1 px-3 sm:flex-none" disabled={disabled} onClick={() => save(false)}>
                  {saving === "draft" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Lưu nháp
                </Button>
              )}
              <Button type="button" className="flex-1 px-3 sm:flex-none" disabled={disabled} onClick={() => save(true)}>
                {saving === "publish" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {post?.is_published ? "Cập nhật" : "Đăng bài"}
              </Button>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {preview && (
              <div className="mx-auto max-w-3xl px-4 py-6 md:px-6 md:py-10">
                {!hasContent && <p className="mb-6 rounded-lg bg-muted p-4 text-muted-foreground">Bài viết chưa có nội dung.</p>}
                <PostArticle
                  title={values.title || "Chưa có tiêu đề"}
                  excerpt={values.excerpt.trim() || null}
                  content={values.content || null}
                  featuredImage={values.featuredImage}
                  date={values.publishedAt || null}
                  authorName={values.authorName || currentUserName}
                  images={values.gallery.map((item, index) => ({
                    id: item.url,
                    image_url: item.url,
                    caption: item.caption || null,
                    sort_order: index,
                  }))}
                />
              </div>
            )}

            {/* Vẫn giữ trình soạn thảo khi xem trước để không mất vị trí con trỏ và lịch sử hoàn tác. */}
            <div hidden={preview}>
              <div className="mx-auto grid max-w-6xl gap-6 px-3 py-4 md:px-6 md:py-6 lg:grid-cols-[minmax(0,1fr)_320px]">
                {showRestored && restored && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent bg-secondary p-3 text-sm lg:col-span-2" role="status">
                    <p>
                      Đã mở lại nội dung bạn đang viết dở lúc {format(new Date(restored.savedAt), "HH:mm dd/MM/yyyy")}.
                      {staleDraft && " Lưu ý: bài này đã được sửa ở nơi khác sau thời điểm đó, nếu lưu sẽ ghi đè."}
                    </p>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={startOver}>
                        {post ? "Dùng bản đã lưu trên website" : "Bỏ, viết bài mới"}
                      </Button>
                      <Button type="button" size="sm" onClick={() => setShowRestored(false)}>
                        Viết tiếp
                      </Button>
                    </div>
                  </div>
                )}

                <div className="min-w-0 space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="title">Tiêu đề *</Label>
                    <Input
                      id="title"
                      value={values.title}
                      onChange={(e) => set("title", e.target.value)}
                      placeholder="Nhập tiêu đề bài viết..."
                      className="h-12 text-lg font-semibold md:text-xl"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Nội dung</Label>
                    <RichTextEditor
                      key={editorKey}
                      initialHtml={values.content}
                      onChange={(html) => set("content", html)}
                      uploadImages={uploadContentImages}
                      onUploaded={onUploaded}
                      onBusyChange={onBusyChange}
                    />
                  </div>
                </div>

                <aside className="min-w-0 space-y-6">
                  <section className="space-y-2">
                    <Label>Ảnh đại diện</Label>
                    {values.featuredImage ? (
                      <div className="relative aspect-video overflow-hidden rounded-lg border bg-muted">
                        <img src={values.featuredImage} alt="Ảnh đại diện" className="h-full w-full object-cover" />
                        <Button type="button" variant="destructive" size="icon" className="absolute right-2 top-2 h-8 w-8" aria-label="Bỏ ảnh đại diện" title="Bỏ ảnh đại diện" onClick={() => set("featuredImage", null)}>
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <Button type="button" variant="outline" className="w-full" disabled={uploadingFeatured} onClick={() => featuredInputRef.current?.click()}>
                        {uploadingFeatured ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImageIcon className="mr-2 h-4 w-4" />}
                        {uploadingFeatured ? "Đang tải..." : "Chọn ảnh đại diện"}
                      </Button>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Hiện ở trang danh sách bài viết. Nếu để trống, website dùng ảnh đầu tiên của bài.
                    </p>
                    <input
                      ref={featuredInputRef}
                      type="file"
                      accept="image/*,.heic,.heif"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        void uploadFeatured(file);
                      }}
                    />
                  </section>

                  <section className="space-y-2">
                    <Label htmlFor="excerpt">Tóm tắt</Label>
                    <Textarea id="excerpt" rows={3} value={values.excerpt} onChange={(e) => set("excerpt", e.target.value)} placeholder="Một hai câu giới thiệu bài viết..." />
                  </section>

                  <section className="space-y-2">
                    <Label htmlFor="publishedAt">Ngày hiển thị trên dòng thời gian</Label>
                    <Input id="publishedAt" type="datetime-local" value={values.publishedAt} onChange={(e) => set("publishedAt", e.target.value)} />
                    <p className="text-xs text-muted-foreground">Có thể chọn đúng ngày diễn ra sự kiện.</p>
                  </section>

                  <section className="space-y-2">
                    <Label htmlFor="authorName">Người viết bài</Label>
                    <Input id="authorName" value={values.authorName} onChange={(e) => set("authorName", e.target.value)} placeholder="Tên người viết bài..." />
                  </section>

                  <section className="space-y-2">
                    <Label>Album ảnh đầu bài ({values.gallery.length} ảnh)</Label>
                    <p className="text-xs text-muted-foreground">
                      Các ảnh này trượt qua lại ở đầu bài. Muốn ảnh nằm xen giữa chữ thì dùng nút "Ảnh" trong khung nội dung.
                    </p>
                    {galleryStatus === "loading" && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
                    {galleryStatus === "error" && (
                      <Button type="button" variant="outline" className="w-full" onClick={() => void loadGallery()}>
                        Không tải được album, bấm để thử lại
                      </Button>
                    )}
                    {galleryStatus === "ready" && (
                      <PostImageGallery
                        items={values.gallery}
                        onChange={(update) => setValues((current) => ({ ...current, gallery: update(current.gallery) }))}
                        onUploaded={onUploaded}
                        onBusyChange={onBusyChange}
                      />
                    )}
                  </section>

                  {post && (
                    <p className="border-t pt-4 text-xs text-muted-foreground">
                      Tạo lúc {format(new Date(post.created_at), "HH:mm dd/MM/yyyy")}. Cập nhật lúc{" "}
                      {format(new Date(post.updated_at), "HH:mm dd/MM/yyyy")}
                      {post.updated_by && ` bởi ${post.updated_by}`}.
                    </p>
                  )}
                </aside>
              </div>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>

      <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bạn đang viết dở bài này</AlertDialogTitle>
            <AlertDialogDescription>
              Nội dung chưa được lưu lên website. Bạn có thể giữ lại trên máy này để lần sau mở ra viết tiếp.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={discardAndClose}>
              Bỏ nội dung
            </Button>
            <Button type="button" variant="outline" onClick={keepAndClose}>
              Giữ lại và đóng
            </Button>
            <AlertDialogCancel className="mt-0 bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground">
              Viết tiếp
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
