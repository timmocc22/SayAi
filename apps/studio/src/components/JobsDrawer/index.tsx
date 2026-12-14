import { isTerminal } from "@sayai/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useNow } from "../../hooks";
import { useStudio } from "../../store";
import { formatDurationMs, formatStamp, getJobDurationMs } from "../../utils";
import "./index.less";

const KIND_TEXT: Record<string, string> = {
  generate: "分镜生成",
  continue: "分镜续作",
  ken_burns: "2.5D 静态运镜",
  deliver: "超分与插帧",
  mux: "母版合成",
};

const STATE_TEXT: Record<string, string> = {
  queued: "排队中",
  running: "执行中",
  polling: "轮询中",
  awaiting_callback: "等待回调",
  retry: "等待重试",
  succeeded: "已完成",
  failed: "失败",
  timeout: "超时",
  cancelled: "已取消",
};

export function JobsDrawer() {
  const open = useStudio((s) => s.jobsOpen);
  const bundle = useStudio((s) => s.bundle);
  const setJobsOpen = useStudio((s) => s.setJobsOpen);
  const cancelJob = useStudio((s) => s.cancelJob);
  const retryJob = useStudio((s) => s.retryJob);

  const hasActiveJobs = Boolean(open && bundle?.jobs.some((job) => !isTerminal(job.state)));
  const now = useNow(hasActiveJobs);

  if (!bundle) return null;

  return (
    <Sheet open={open} onOpenChange={setJobsOpen}>
      <SheetContent side="right" className="flex w-[440px] max-w-[92vw] flex-col gap-0 bg-card p-0 sm:max-w-[440px]">
        <SheetHeader className="border-b border-border px-5 py-4 text-left">
          <SheetTitle className="text-[15px]">任务队列 ({bundle.jobs.length})</SheetTitle>
          <SheetDescription className="text-xs">
            通过 SSE 实时接收任务进度、降级记录与执行结果。
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 py-4">
          {bundle.jobs.length === 0 ? (
            <p className="muted-hint">当前分集还没有任务记录。</p>
          ) : (
            bundle.jobs.map((job) => {
              const shot = bundle.shots.find((s) => s.id === job.shotId);
              const terminal = isTerminal(job.state);
              const canRetry = ["failed", "timeout", "cancelled"].includes(job.state);
              return (
                <Card key={job.id} className="gap-1.5 border-border bg-secondary py-2.5 shadow-none">
                  <CardContent className="flex flex-col gap-1.5 px-3">
                    <div className="job-card-head">
                      <div>
                        <strong className="text-[13px]">{KIND_TEXT[job.kind] || job.kind}</strong>
                        <span className="muted-hint"> · {shot ? shot.title : job.provider}</span>
                      </div>
                      <Badge variant="secondary" className={`bg-muted text-[11px] state-${job.state}`}>
                        {STATE_TEXT[job.state] || job.state}
                      </Badge>
                    </div>

                    <div className="job-meta">
                      <span>供应商：{job.provider}</span>
                      <span>创建：{formatStamp(job.createdAt)}</span>
                      <span className="tabular-nums">耗时：{formatDurationMs(getJobDurationMs(job, now))}</span>
                    </div>

                    {job.error ? <p className="job-error">{job.error}</p> : null}

                    {job.degradations.length > 0 ? (
                      <ul className="job-degradations">
                        {job.degradations.map((deg, idx) => (
                          <li key={idx}>{deg.message}</li>
                        ))}
                      </ul>
                    ) : null}

                    {!terminal || canRetry ? (
                      <div className="job-actions">
                        {!terminal ? (
                          <Button type="button" variant="outline" size="xs" onClick={() => void cancelJob(job.id)}>
                            取消任务
                          </Button>
                        ) : null}
                        {canRetry ? (
                          <Button type="button" size="xs" onClick={() => void retryJob(job.id)}>
                            重新入队
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
