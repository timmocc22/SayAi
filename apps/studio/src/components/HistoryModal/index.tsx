import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
      <DialogContent className="flex max-h-[86vh] max-w-[92vw] flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-[520px]">
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <DialogTitle className="text-[15px]">草稿历史版本</DialogTitle>
          <DialogDescription className="text-xs">
            系统会自动保存分集剧本与分镜快照，可随时回滚到历史节点。
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 py-4">
          {bundle.history.length === 0 ? (
            <p className="muted-hint">暂无历史快照。</p>
          ) : (
            bundle.history.map((item) => (
              <Card key={item.id} className="border-border bg-secondary py-2.5 shadow-none">
                <CardContent className="flex items-center justify-between gap-3 px-3">
                  <div>
                    <strong className="text-[13px]">{item.summary}</strong>
                    <div className="muted-hint">{formatStamp(item.savedAt)}</div>
                  </div>
                  <Button type="button" variant="outline" size="xs" onClick={() => void restoreHistory(item.id)}>
                    恢复此版本
                  </Button>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
