import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface SharePostDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  url: string;
}

type CopyStatus = "idle" | "copied" | "failed";

export default function SharePostDialog({ open, onOpenChange, url }: SharePostDialogProps) {
  const [status, setStatus] = useState<CopyStatus>("idle");
  const linkRef = useRef<HTMLTextAreaElement>(null);
  const copyButtonRef = useRef<HTMLButtonElement>(null);

  const selectLink = () => {
    linkRef.current?.focus();
    linkRef.current?.setSelectionRange(0, url.length);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      // Trình duyệt bên trong Zalo/Facebook hoặc máy cũ có thể chặn clipboard API
      selectLink();
      setStatus(document.execCommand("copy") ? "copied" : "failed");
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) setStatus("idle");
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="w-[calc(100%-2rem)] rounded-xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          copyButtonRef.current?.focus();
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle className="pr-8 text-2xl leading-snug">Chia sẻ bài viết</DialogTitle>
          <DialogDescription className="text-lg">
            Bấm nút bên dưới để sao chép đường link, rồi gửi cho người thân.
          </DialogDescription>
        </DialogHeader>

        <textarea
          ref={linkRef}
          readOnly
          rows={3}
          value={url}
          onClick={selectLink}
          aria-label="Đường link bài viết"
          className="w-full resize-none break-all rounded-lg border border-input bg-muted p-3 text-lg text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />

        <Button ref={copyButtonRef} onClick={handleCopy} className="h-14 w-full text-lg">
          {status === "copied" ? <Check className="mr-2 !h-6 !w-6" /> : <Copy className="mr-2 !h-6 !w-6" />}
          {status === "copied" ? "Đã sao chép" : "Sao chép đường link"}
        </Button>

        <p role="status" className="text-lg text-foreground empty:hidden">
          {status === "copied" &&
            "Bây giờ hãy mở Zalo hoặc Facebook, nhấn giữ vào ô tin nhắn rồi chọn “Dán”."}
          {status === "failed" &&
            "Máy chưa cho sao chép tự động. Hãy nhấn giữ vào đường link ở trên rồi chọn “Sao chép”."}
        </p>

        <Button variant="outline" onClick={() => handleOpenChange(false)} className="h-12 w-full text-lg">
          Đóng
        </Button>
      </DialogContent>
    </Dialog>
  );
}
