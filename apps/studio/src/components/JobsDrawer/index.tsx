import { isTerminal } from "@sayai/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useNow } from "../../hooks";
import { useStudio } from "../../store";
import { formatDurationMs, formatStamp, getJobDurationMs } from "../../utils";
import "./index.less";

const KIND_TEXT: Record<string, string> = {
  generate: "生成",
  continue: "续作",
  ken_burns: "2.5D",
  deliver: "超分插帧",
  mux: "母版合成",
};

const STATE_TEXT: Record<string, string> = {
  queued: "排队",
  running: "执行中",
  polling: "轮询",
  awaiting_callback: "等待",
  retry: "重试",
  succeeded: "完成",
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
      <SheetContent
        side="right"
        className="flex w-[420px] max-w-[92vw] flex-col gap-0 border-border bg-[#15181e] p-0 sm:max-w-[420px]"
      >
        <SheetHeader className="border-b border-border px-5 py-4 text-left">
          <SheetTitle className="text-[15px]">任务 ({bundle.jobs.length})</SheetTitle>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
          {bundle.jobs.length === 0 ? (
            <p className="muted-hint">暂无任务</p>
          ) : (
            bundle.jobs.map((job) => {
              const shot = bundle.shots.find((s) => s.id === job.shotId);
              const terminal = isTerminal(job.state);
              const canRetry = ["failed", "timeout", "cancelled"].includes(job.state);
              return (
                <div key={job.id} className="job-card">
                  <div className="job-card-head">
                    <div className="min-w-0 truncate">
                      <strong className="text-[13px]">{KIND_TEXT[job.kind] || job.kind}</strong>
                      <span className="muted-hint"> · {shot ? shot.title : job.provider}</span>
                    </div>
                    <Badge variant="secondary" className={`rounded-md bg-white/[0.07] text-[11px] state-${job.state}`}>
                      {STATE_TEXT[job.state] || job.state}
                    </Badge>
                  </div>

                  <div className="job-meta">
                    <span>{job.provider}</span>
                    <span>{formatStamp(job.createdAt)}</span>
                    <span className="tabular-nums">{formatDurationMs(getJobDurationMs(job, now))}</span>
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
                          取消
                        </Button>
                      ) : null}
                      {canRetry ? (
                        <Button type="button" size="xs" onClick={() => void retryJob(job.id)}>
                          重试
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
