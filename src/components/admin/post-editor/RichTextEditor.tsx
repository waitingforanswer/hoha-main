import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { Placeholder } from "@tiptap/extensions";
import {
  AlignCenter,
  AlignLeft,
  Bold,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Loader2,
  MessageSquareQuote,
  Redo2,
  Undo2,
  Video,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { getYoutubeId } from "@/lib/postContent";
import { MAX_VIDEO_MB, validatePostVideo } from "@/lib/postMedia";
import { usePostsApi } from "@/lib/postsApi";
import { PostMedia, youtubeNode } from "./PostMediaNode";

interface RichTextEditorProps {
  initialHtml: string;
  onChange: (html: string) => void;
  uploadImages: (files: File[]) => Promise<{ url: string }[]>;
  onUploaded: (urls: string[]) => void;
  onBusyChange: (busy: boolean) => void;
}

export default function RichTextEditor({ initialHtml, onChange, uploadImages, onUploaded, onBusyChange }: RichTextEditorProps) {
  const [uploadingImages, setUploadingImages] = useState(false);
  const [dialog, setDialog] = useState<"video" | "message" | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<Editor | null>(null);

  const insertImages = async (files: File[]) => {
    if (files.length === 0) return;
    setUploadingImages(true);
    onBusyChange(true);
    try {
      const results = await uploadImages(files);
      if (results.length === 0) return;
      onUploaded(results.map((r) => r.url));
      // Nhiều ảnh cùng lúc thì xếp 2 ảnh một hàng cho gọn.
      const size = results.length > 1 ? "half" : "full";
      insertBlocks(
        editorRef.current,
        results.map((r) => ({ type: "postMedia", attrs: { kind: "image", src: r.url, caption: "", size } }))
      );
    } finally {
      setUploadingImages(false);
      onBusyChange(false);
    }
  };
  const insertImagesRef = useRef(insertImages);
  insertImagesRef.current = insertImages;

  const takeImages = (data: DataTransfer | null) => {
    const files = Array.from(data?.files || []).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return false;
    void insertImagesRef.current(files);
    return true;
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false,
        codeBlock: false,
        link: { openOnClick: false, defaultProtocol: "https" },
      }),
      TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center"] }),
      Placeholder.configure({ placeholder: "Viết hoặc dán nội dung từ Zalo vào đây..." }),
      PostMedia,
    ],
    content: initialHtml,
    editorProps: {
      attributes: {
        class: "post-content min-h-[45vh] px-4 py-4 focus:outline-none md:px-6",
        "aria-label": "Nội dung bài viết",
      },
      handlePaste: (_view, event) => {
        // Word/Excel dán kèm cả ảnh chụp lẫn chữ: khi có chữ thì ưu tiên chữ.
        if (event.clipboardData?.getData("text/plain")) return false;
        return takeImages(event.clipboardData);
      },
      handleDrop: (_view, event, _slice, moved) => (moved ? false : takeImages(event.dataTransfer)),
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  if (!editor) return null;

  return (
    <div className="rounded-lg border bg-background">
      <Toolbar
        editor={editor}
        uploadingImages={uploadingImages}
        onImage={() => imageInputRef.current?.click()}
        onVideo={() => setDialog("video")}
        onMessage={() => setDialog("message")}
      />
      <EditorContent editor={editor} />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*,.heic,.heif"
        multiple
        className="hidden"
        data-testid="content-image-input"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          void insertImages(files);
        }}
      />
      <VideoDialog
        open={dialog === "video"}
        onClose={() => setDialog(null)}
        onInsert={(node) => insertBlocks(editor, [node])}
        onUploaded={onUploaded}
        onBusyChange={onBusyChange}
      />
      <MessageDialog
        open={dialog === "message"}
        onClose={() => setDialog(null)}
        onInsert={(node) => insertBlocks(editor, [node])}
      />
    </div>
  );
}

/** Chèn khối ngay sau đoạn đang đặt con trỏ, rồi đưa con trỏ xuống dưới để viết tiếp. */
function insertBlocks(editor: Editor | null, blocks: JSONContent[]) {
  if (!editor || editor.isDestroyed) return;
  const { $to } = editor.state.selection;
  const current = $to.depth > 0 ? $to.node(1) : null;
  const replaceEmpty = current?.type.name === "paragraph" && current.content.size === 0;
  const end = $to.depth > 0 ? $to.after(1) : $to.pos;
  const start = replaceEmpty ? $to.before(1) : end;
  const sizeBefore = editor.state.doc.content.size;

  editor.chain().insertContentAt({ from: start, to: end }, [...blocks, { type: "paragraph" }]).run();
  const inserted = editor.state.doc.content.size - sizeBefore + (end - start);
  editor.chain().focus(start + inserted - 1).run();
}

interface ToolbarProps {
  editor: Editor;
  uploadingImages: boolean;
  onImage: () => void;
  onVideo: () => void;
  onMessage: () => void;
}

function Toolbar({ editor, uploadingImages, onImage, onVideo, onMessage }: ToolbarProps) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      h2: editor.isActive("heading", { level: 2 }),
      h3: editor.isActive("heading", { level: 3 }),
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      bullet: editor.isActive("bulletList"),
      ordered: editor.isActive("orderedList"),
      center: editor.isActive({ textAlign: "center" }),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  });

  const tool = (label: string, Icon: LucideIcon, active: boolean, run: () => void, disabled = false) => (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      className={cn("h-9 w-9 shrink-0", active && "bg-secondary text-secondary-foreground")}
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      <Icon className="h-4 w-4" />
    </Button>
  );

  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 rounded-t-lg border-b bg-card p-2">
      <Button type="button" size="sm" variant="secondary" onClick={onImage} disabled={uploadingImages}>
        {uploadingImages ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-1.5 h-4 w-4" />}
        {uploadingImages ? "Đang tải ảnh..." : "Ảnh"}
      </Button>
      <Button type="button" size="sm" variant="secondary" onClick={onVideo}>
        <Video className="mr-1.5 h-4 w-4" />
        Video
      </Button>
      <Button type="button" size="sm" variant="secondary" onClick={onMessage}>
        <MessageSquareQuote className="mr-1.5 h-4 w-4" />
        Lời nhắn
      </Button>
      <div className="mx-1 hidden h-6 w-px bg-border sm:block" />
      {tool("Tiêu đề lớn", Heading2, state.h2, () => editor.chain().focus().toggleHeading({ level: 2 }).run())}
      {tool("Tiêu đề nhỏ", Heading3, state.h3, () => editor.chain().focus().toggleHeading({ level: 3 }).run())}
      {tool("Chữ đậm", Bold, state.bold, () => editor.chain().focus().toggleBold().run())}
      {tool("Chữ nghiêng", Italic, state.italic, () => editor.chain().focus().toggleItalic().run())}
      {tool("Danh sách", List, state.bullet, () => editor.chain().focus().toggleBulletList().run())}
      {tool("Danh sách số", ListOrdered, state.ordered, () => editor.chain().focus().toggleOrderedList().run())}
      {tool("Căn trái", AlignLeft, !state.center, () => editor.chain().focus().unsetTextAlign().run())}
      {tool("Căn giữa", AlignCenter, state.center, () => editor.chain().focus().setTextAlign("center").run())}
      {tool("Hoàn tác", Undo2, false, () => editor.chain().focus().undo().run(), !state.canUndo)}
      {tool("Làm lại", Redo2, false, () => editor.chain().focus().redo().run(), !state.canRedo)}
    </div>
  );
}

interface VideoDialogProps {
  open: boolean;
  onClose: () => void;
  onInsert: (node: JSONContent) => void;
  onUploaded: (urls: string[]) => void;
  onBusyChange: (busy: boolean) => void;
}

function VideoDialog({ open, onClose, onInsert, onUploaded, onBusyChange }: VideoDialogProps) {
  const { upload } = usePostsApi();
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const close = () => {
    if (uploading) return;
    setLink("");
    setError("");
    onClose();
  };

  const addLink = () => {
    const id = getYoutubeId(link);
    if (!id) {
      setError("Link này không phải link video YouTube. Ví dụ đúng: https://youtu.be/abc123...");
      return;
    }
    onInsert(youtubeNode(id));
    close();
  };

  const addFile = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    setUploading(true);
    onBusyChange(true);
    try {
      await validatePostVideo(file);
      const { url: src } = await upload("videos", file);
      onUploaded([src]);
      onInsert({ type: "postMedia", attrs: { kind: "video", src, caption: "", size: "full" } });
      setLink("");
      onClose();
    } catch (e) {
      setError((e as { message?: string })?.message || "Không thể tải video lên. Vui lòng thử lại.");
    } finally {
      setUploading(false);
      onBusyChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Thêm video</DialogTitle>
          <DialogDescription>Video sẽ nằm ngay tại vị trí con trỏ trong bài.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="youtubeLink">Cách 1: Dán link YouTube (nên dùng cho video dài)</Label>
          <div className="flex gap-2">
            <Input
              id="youtubeLink"
              value={link}
              disabled={uploading}
              onChange={(e) => {
                setLink(e.target.value);
                setError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addLink();
                }
              }}
              placeholder="https://youtu.be/..."
            />
            <Button type="button" onClick={addLink} disabled={!link.trim() || uploading}>
              Chèn
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            Khi đăng lên YouTube, chọn chế độ "Không công khai" thì chỉ người có link hoặc người đọc bài mới xem được.
          </p>
        </div>
        <div className="space-y-2 border-t pt-4">
          <Label>Cách 2: Tải clip ngắn từ máy (tối đa {MAX_VIDEO_MB}MB)</Label>
          <Button type="button" variant="outline" className="w-full" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Video className="mr-2 h-4 w-4" />}
            {uploading ? "Đang tải video lên, vui lòng chờ..." : "Chọn video"}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="video/*"
            className="hidden"
            data-testid="content-video-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void addFile(file);
            }}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface MessageDialogProps {
  open: boolean;
  onClose: () => void;
  onInsert: (node: JSONContent) => void;
}

function MessageDialog({ open, onClose, onInsert }: MessageDialogProps) {
  const [sender, setSender] = useState("");
  const [message, setMessage] = useState("");

  const insert = () => {
    const lines = message.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const paragraphs: JSONContent[] = lines.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] }));
    if (sender.trim()) {
      paragraphs.unshift({
        type: "paragraph",
        content: [{ type: "text", text: sender.trim(), marks: [{ type: "bold" }] }],
      });
    }
    onInsert({ type: "blockquote", content: paragraphs });
    setSender("");
    setMessage("");
    onClose();
  };

  return (
    // Bấm ra ngoài chỉ đóng khung, chữ đã nhập vẫn còn khi mở lại.
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Thêm lời nhắn từ nhóm chat</DialogTitle>
          <DialogDescription>Lời nhắn được đóng khung riêng, kèm tên người gửi.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="messageSender">Người gửi</Label>
          <Input id="messageSender" value={sender} onChange={(e) => setSender(e.target.value)} placeholder="Ví dụ: Bác Hà Quang A" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="messageText">Nội dung</Label>
          <Textarea id="messageText" rows={5} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Dán lời nhắn vào đây..." />
        </div>
        <DialogFooter>
          <Button type="button" onClick={insert} disabled={!message.trim()}>
            Chèn vào bài
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
