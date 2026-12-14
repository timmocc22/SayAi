import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useStudio } from "../../store";
import { formatStamp } from "../../utils";
import "./index.less";

export function HistoryModal() {
  const open = useStudio((s) => s.historyOpen);
  const bundle = useStudio((s) => s.bundle);
  const setHistoryOpen = useStudio((s) => s.setHistoryOpen);
  const restoreHistory = useStudio((s) => s.restoreHistory);

  if (!bundle) return null;

  return (
    <Dialog open={open} onOpenChange={setHistoryOpen}>
      <DialogContent className="flex max-h-[86vh] max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[480px]">
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <DialogTitle className="text-[15px]">草稿历史 ({bundle.history.length})</DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 py-4">
          {bundle.history.length === 0 ? (
            <p className="muted-hint">暂无快照</p>
          ) : (
            bundle.history.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/60 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <strong className="block truncate text-[13px]">{item.summary}</strong>
                  <div className="muted-hint">{formatStamp(item.savedAt)}</div>
                </div>
                <Button type="button" variant="outline" size="xs" onClick={() => void restoreHistory(item.id)}>
                  恢复
                </Button>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
