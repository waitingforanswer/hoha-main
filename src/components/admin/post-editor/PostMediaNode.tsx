import { useEffect, useRef, useState } from "react";
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getYoutubeId, youtubeEmbedUrl } from "@/lib/postContent";

export type MediaKind = "image" | "video" | "youtube";
export type MediaSize = "half" | "medium" | "full";

const SIZES: { value: MediaSize; label: string }[] = [
  { value: "half", label: "Nửa hàng" },
  { value: "medium", label: "Vừa" },
  { value: "full", label: "Rộng" },
];

const mediaAttributes = (kind: MediaKind, src: string, caption: string) => {
  if (kind === "image") return { src, alt: caption, loading: "lazy" };
  if (kind === "video") return { src, controls: "true", preload: "metadata", playsinline: "true" };
  return {
    src,
    title: caption || "Video YouTube",
    allowfullscreen: "true",
    loading: "lazy",
    referrerpolicy: "strict-origin-when-cross-origin",
  };
};

const TAGS: Record<MediaKind, string> = { image: "img", video: "video", youtube: "iframe" };

/**
 * Tiptap vẽ lại khối ảnh chậm hơn một nhịp so với lúc gõ. Nếu ô nhập lấy chữ trực tiếp từ
 * tài liệu thì bộ gõ tiếng Việt bị ngắt giữa chừng, chữ lặp và nhảy con trỏ.
 * Vì vậy ô này tự giữ chữ đang gõ, và chỉ lấy lại từ tài liệu khi không được chọn (ví dụ Hoàn tác).
 */
function CaptionInput({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const [text, setText] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (document.activeElement !== inputRef.current) setText(value);
  }, [value]);

  return (
    <input
      ref={inputRef}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value);
      }}
      onBlur={() => setText(value)}
      placeholder="Chú thích (không bắt buộc)..."
      aria-label="Chú thích"
      className="mt-2 w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
    />
  );
}

function MediaNodeView({ node, editor, getPos, updateAttributes, deleteNode }: NodeViewProps) {
  const { kind, src, caption, size } = node.attrs;

  // Đổi chỗ với khối liền trước hoặc liền sau.
  const move = (direction: -1 | 1) => {
    const pos = getPos();
    if (pos === undefined) return;
    const { state, view } = editor;
    const $pos = state.doc.resolve(pos);
    const neighbour = direction === -1 ? $pos.nodeBefore : state.doc.resolve(pos + node.nodeSize).nodeAfter;
    if (!neighbour) return;
    const target = direction === -1 ? pos - neighbour.nodeSize : pos + neighbour.nodeSize;
    view.dispatch(state.tr.delete(pos, pos + node.nodeSize).insert(target, node));
  };

  return (
    <NodeViewWrapper className="rounded-lg border bg-card p-2">
      <div className="mb-2 flex flex-wrap items-center gap-1" contentEditable={false}>
        {SIZES.map((option) => (
          <Button
            key={option.value}
            type="button"
            size="sm"
            variant={size === option.value ? "default" : "outline"}
            className="h-8 px-2 text-xs"
            aria-pressed={size === option.value}
            onClick={() => updateAttributes({ size: option.value })}
          >
            {option.label}
          </Button>
        ))}
        <div className="ml-auto flex gap-1">
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8" title="Chuyển lên" aria-label="Chuyển lên" onClick={() => move(-1)}>
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8" title="Chuyển xuống" aria-label="Chuyển xuống" onClick={() => move(1)}>
            <ArrowDown className="h-4 w-4" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-destructive" title="Bỏ khỏi bài" aria-label="Bỏ khỏi bài" onClick={deleteNode}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
      {kind === "image" && <img src={src} alt={caption} draggable={false} />}
      {kind === "video" && <video src={src} controls preload="metadata" playsInline />}
      {kind === "youtube" && (
        <iframe src={src} title={caption || "Video YouTube"} allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      )}
      <CaptionInput value={caption} onChange={(text) => updateAttributes({ caption: text })} />
    </NodeViewWrapper>
  );
}

/** Ảnh, video tải lên hoặc video YouTube nằm trong bài, có chú thích và chọn được độ rộng. */
export const PostMedia = Node.create({
  name: "postMedia",
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      kind: { default: "image" },
      src: { default: null },
      caption: { default: "" },
      size: { default: "full" },
    };
  },

  parseHTML() {
    return [
      {
        tag: "figure[data-media]",
        getAttrs: (element) => {
          const kind = element.getAttribute("data-media") as MediaKind;
          const src = TAGS[kind] && element.querySelector(TAGS[kind])?.getAttribute("src");
          if (!src) return false;
          if (kind === "youtube" && !getYoutubeId(src)) return false;
          const size = element.getAttribute("data-size");
          return {
            kind,
            src,
            caption: element.querySelector("figcaption")?.textContent || "",
            size: SIZES.some((s) => s.value === size) ? size : "full",
          };
        },
      },
      {
        // Ảnh dán từ trang khác.
        tag: 'img[src^="https://"]',
        getAttrs: (element) => ({
          kind: "image",
          src: element.getAttribute("src"),
          caption: element.getAttribute("alt") || "",
        }),
      },
    ];
  },

  renderHTML({ node }) {
    const { kind, src, caption, size } = node.attrs as {
      kind: MediaKind;
      src: string;
      caption: string;
      size: MediaSize;
    };
    const figure = { "data-media": kind, "data-size": size };
    const media = [TAGS[kind], mergeAttributes(mediaAttributes(kind, src, caption))] as const;
    return caption ? ["figure", figure, media, ["figcaption", {}, caption]] : ["figure", figure, media];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MediaNodeView, {
      attrs: ({ node }) => ({ "data-media": node.attrs.kind, "data-size": node.attrs.size }),
    });
  },
});

export const youtubeNode = (id: string) => ({
  type: "postMedia",
  attrs: { kind: "youtube", src: youtubeEmbedUrl(id), caption: "", size: "full" },
});
