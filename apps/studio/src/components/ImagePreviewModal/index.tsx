import { useEffect } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import "./index.less";

export interface PreviewImageItem {
  src: string;
  alt: string;
  label?: string;
}

export function ImagePreviewModal({
  open,
  images,
  index,
  title,
  onIndexChange,
  onClose,
}: {
  open: boolean;
  images: PreviewImageItem[];
  index: number;
  title?: string;
  onIndexChange?: (nextIndex: number) => void;
  onClose: () => void;
}) {
  const total = images.length;
  const safeIndex = total > 0 ? Math.min(Math.max(index, 0), total - 1) : 0;
  const current = images[safeIndex];
  const canNavigate = total > 1 && Boolean(onIndexChange);

  useEffect(() => {
    if (!open || !canNavigate || !onIndexChange) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        onIndexChange?.((safeIndex - 1 + total) % total);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        onIndexChange?.((safeIndex + 1) % total);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, canNavigate, onIndexChange, safeIndex, total]);

  const heading = title || current?.label || current?.alt || "图片预览";
  const subtitle = title && current?.label && current.label !== title ? current.label : null;

  return (
    <Dialog open={open && Boolean(current)} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="image-preview-modal gap-3 border-border bg-card p-4 sm:max-w-4xl">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="flex items-center gap-2 text-sm font-medium">
            <span className="truncate">{heading}</span>
            {subtitle ? <span className="text-xs font-normal text-muted-foreground">· {subtitle}</span> : null}
            {total > 1 ? (
              <span className="text-xs font-normal text-muted-foreground">
                ({safeIndex + 1} / {total})
              </span>
            ) : null}
          </DialogTitle>
        </DialogHeader>

        {current ? (
          <div className="image-preview-stage">
            {canNavigate ? (
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                className="image-preview-nav image-preview-prev"
                title="上一张"
                onClick={() => onIndexChange?.((safeIndex - 1 + total) % total)}
              >
                <ChevronLeftIcon className="size-4" />
              </Button>
            ) : null}

            <img className="image-preview-img" src={current.src} alt={current.alt} />

            {canNavigate ? (
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                className="image-preview-nav image-preview-next"
                title="下一张"
                onClick={() => onIndexChange?.((safeIndex + 1) % total)}
              >
                <ChevronRightIcon className="size-4" />
              </Button>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
