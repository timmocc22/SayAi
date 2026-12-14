import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { studioApi } from "../../helper";
import { useStudio } from "../../store";
import { fileUrl, formatStamp } from "../../utils";
import "./index.less";

export function ClipLibraryModal({
  open,
  shotId,
  onClose,
}: {
  open: boolean;
  shotId: string | null;
  onClose: () => void;
}) {
  const bundle = useStudio((s) => s.bundle);
  const refresh = useStudio((s) => s.refresh);
  const notify = useStudio((s) => s.notify);

  if (!bundle) return null;
  const clips = bundle.clips ?? [];

  async function handleReuse(clipId: string, title: string) {
    if (!shotId) return;
    try {
      await studioApi.reuseClipForShot(shotId, clipId);
      await refresh();
      notify(`已复用「${title}」`);
      onClose();
    } catch (error) {
      notify(error instanceof Error ? error.message : "复用失败", "error");
    }
  }

  async function handleDelete(clipId: string) {
    try {
      await studioApi.deleteClip(clipId);
      await refresh();
      notify("已移除");
    } catch (error) {
      notify(error instanceof Error ? error.message : "移除失败", "error");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => (!nextOpen ? onClose() : undefined)}>
      <DialogContent className="clip-library-modal flex max-h-[86vh] max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[740px]">
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <DialogTitle className="text-[15px]">片段库 ({clips.length})</DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {clips.length === 0 ? (
            <div className="clip-empty">
              <p>暂无片段</p>
            </div>
          ) : (
            <div className="clip-grid">
              {clips.map((clip) => (
                <div key={clip.id} className="clip-card">
                  <div className="clip-thumb">
                    {clip.thumbPath ? (
                      <img src={fileUrl(clip.thumbPath)} alt={clip.title} />
                    ) : (
                      <video src={fileUrl(clip.videoPath)} muted playsInline />
                    )}
                    <span className="clip-dur">{clip.durationSec}s</span>
                  </div>
                  <div className="clip-info">
                    <strong className="clip-name">{clip.title}</strong>
                    <span className="muted-hint">
                      {clip.provider} · {formatStamp(clip.createdAt)}
                    </span>
                  </div>
                  <div className="clip-actions">
                    {shotId ? (
                      <Button
                        type="button"
                        variant="default"
                        size="xs"
                        onClick={() => void handleReuse(clip.id, clip.title)}
                      >
                        复用
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="移除"
                      onClick={() => void handleDelete(clip.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
