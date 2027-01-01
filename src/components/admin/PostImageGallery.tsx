import { useRef } from "react";
import { useImageUpload } from "@/hooks/useImageUpload";
import { POST_BUCKET } from "@/lib/postMedia";
import { usePostsApi } from "@/lib/postsApi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowLeft, ArrowRight, ImagePlus, Loader2, Trash2 } from "lucide-react";

export interface GalleryItem {
  /** Có id khi ảnh đã được lưu trong cơ sở dữ liệu. */
  id?: string;
  url: string;
  caption: string;
}

interface PostImageGalleryProps {
  items: GalleryItem[];
  onChange: (update: (items: GalleryItem[]) => GalleryItem[]) => void;
  onUploaded: (urls: string[]) => void;
  onBusyChange: (busy: boolean) => void;
}

/** Album ảnh trượt ở đầu bài. Mọi thay đổi chỉ được lưu khi bấm lưu bài viết. */
export default function PostImageGallery({ items, onChange, onUploaded, onBusyChange }: PostImageGalleryProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { upload } = usePostsApi();
  const { uploading, progress, uploadImages } = useImageUpload({
    bucket: POST_BUCKET,
    folder: "gallery",
    maxSizeMB: 2,
    maxWidthOrHeight: 1920,
    uploader: upload,
  });

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    onBusyChange(true);
    try {
      const results = await uploadImages(files);
      if (results.length === 0) return;
      onUploaded(results.map((r) => r.url));
      onChange((current) => [...current, ...results.map((r) => ({ url: r.url, caption: "" }))]);
    } finally {
      onBusyChange(false);
    }
  };

  const move = (from: number, to: number) =>
    onChange((current) => {
      const next = [...current];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });

  return (
    <div className="space-y-3">
      {items.length > 0 && (
        <ul className="grid grid-cols-2 gap-3">
          {items.map((item, index) => (
            <li key={item.url} className="min-w-0 overflow-hidden rounded-lg border bg-card">
              <div className="relative aspect-square bg-muted">
                <img src={item.url} alt={item.caption} className="h-full w-full object-cover" />
                <span className="absolute left-2 top-2 rounded bg-background/90 px-2 py-0.5 text-xs font-medium">
                  {index + 1}
                </span>
              </div>
              <div className="flex justify-between p-1">
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Chuyển ảnh lên trước" title="Chuyển lên trước" disabled={index === 0} onClick={() => move(index, index - 1)}>
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Chuyển ảnh ra sau" title="Chuyển ra sau" disabled={index === items.length - 1} onClick={() => move(index, index + 1)}>
                  <ArrowRight className="h-4 w-4" />
                </Button>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-destructive" aria-label="Bỏ ảnh" title="Bỏ ảnh" onClick={() => onChange((current) => current.filter((i) => i.url !== item.url))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <Input
                value={item.caption}
                aria-label={`Chú thích ảnh ${index + 1}`}
                placeholder="Chú thích..."
                className="h-9 rounded-none border-0 border-t text-sm"
                onChange={(e) => {
                  const caption = e.target.value;
                  onChange((current) => current.map((i) => (i.url === item.url ? { ...i, caption } : i)));
                }}
              />
            </li>
          ))}
        </ul>
      )}
      <Button type="button" variant="outline" className="w-full" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
        {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-2 h-4 w-4" />}
        {uploading ? `Đang tải (${progress}%)` : "Thêm ảnh vào album"}
      </Button>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.heic,.heif"
        multiple
        className="hidden"
        data-testid="gallery-input"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          void handleFiles(files);
        }}
      />
    </div>
  );
}
