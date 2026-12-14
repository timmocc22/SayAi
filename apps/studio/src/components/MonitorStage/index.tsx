import { Film } from "lucide-react";
import { isTerminal } from "@sayai/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { studioApi } from "../../helper";
import { useActiveShot, useNow } from "../../hooks";
import { useStudio } from "../../store";
import {
  fileUrl,
  findGenerationJob,
  formatDurationMs,
  getJobDurationMs,
  isShotGenerationJob,
} from "../../utils";
import "./index.less";

const STATUS_LABEL: Record<string, string> = {
  queued: "排队",
  running: "生成中",
  polling: "轮询",
  awaiting_callback: "等待",
  retry: "重试",
  succeeded: "完成",
  failed: "失败",
  timeout: "超时",
  cancelled: "已取消",
};

export function MonitorStage() {
  const { bundle, shot } = useActiveShot();
  const previewGenerationId = useStudio((s) => s.previewGenerationId);
  const previewMasterPath = useStudio((s) => s.previewMasterPath);
  const setPreviewGeneration = useStudio((s) => s.setPreviewGeneration);
  const setPreviewMaster = useStudio((s) => s.setPreviewMaster);
  const chooseGeneration = useStudio((s) => s.chooseGeneration);
  const deliver = useStudio((s) => s.deliver);
  const refresh = useStudio((s) => s.refresh);
  const notify = useStudio((s) => s.notify);

  async function saveToLibrary(generationId: string, defaultTitle: string) {
    try {
      await studioApi.saveGenerationToClip(generationId, { title: defaultTitle });
      await refresh();
      notify(`已收藏「${defaultTitle}」`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "收藏失败", "error");
    }
  }

  const activeShotJob =
    bundle && shot
      ? bundle.jobs.find((j) => j.shotId === shot.id && isShotGenerationJob(j) && !isTerminal(j.state)) ?? null
      : null;
  const now = useNow(Boolean(activeShotJob));

  if (!bundle) return null;

  const shotGens = shot
    ? bundle.generations.filter((g) => g.shotId === shot.id).sort((a, b) => b.versionIndex - a.versionIndex)
    : [];
  const activeGen =
    shotGens.find((g) => g.id === previewGenerationId) ||
    shotGens.find((g) => g.id === shot?.selectedGenerationId) ||
    shotGens[0] ||
    null;
  const activeGenJob = activeGen ? findGenerationJob(bundle.jobs, activeGen.id) : undefined;

  const activeClipRel = activeGen
    ? activeGen.deliveryPath || activeGen.upscaledPath || activeGen.interpolatedPath || activeGen.videoPath
    : null;
  const videoSrc = previewMasterPath ? fileUrl(previewMasterPath) : activeClipRel ? fileUrl(activeClipRel) : "";
  const latestMaster = bundle.masters[0] ?? null;

  return (
    <section className="monitor-stage">
      <div className="monitor-header">
        <div className="monitor-title-row">
          <Badge variant="secondary" className="rounded-md bg-white/[0.08] px-2.5 text-xs font-medium text-white">
            {previewMasterPath ? "母版" : shot ? shot.title : "预览"}
          </Badge>
          <span className="monitor-meta">
            {bundle.project.delivery.width}×{bundle.project.delivery.height}
          </span>
          {activeGen && !previewMasterPath ? (
            <span className="monitor-meta">
              V{activeGen.versionIndex} · {activeGen.provider}
            </span>
          ) : null}
          {!previewMasterPath && activeShotJob ? (
            <span className="monitor-meta monitor-meta-live">
              {STATUS_LABEL[activeShotJob.state] || activeShotJob.state} ·{" "}
              {formatDurationMs(getJobDurationMs(activeShotJob, now))}
            </span>
          ) : null}
          {!previewMasterPath && activeGenJob && activeGenJob.id !== activeShotJob?.id ? (
            <span className="monitor-meta">{formatDurationMs(getJobDurationMs(activeGenJob, now))}</span>
          ) : null}
        </div>

        <div className="monitor-actions">
          {latestMaster ? (
            <Button
              type="button"
              size="xs"
              variant={previewMasterPath ? "default" : "outline"}
              onClick={() => setPreviewMaster(previewMasterPath ? null : latestMaster.path)}
            >
              {previewMasterPath ? "返回分镜" : "母版预览"}
            </Button>
          ) : null}

          {activeGen && activeGen.videoPath && shot && !previewMasterPath ? (
            <>
              <Button
                type="button"
                size="xs"
                variant={shot.selectedGenerationId === activeGen.id ? "default" : "outline"}
                onClick={() => void chooseGeneration(shot.id, activeGen.id)}
              >
                {shot.selectedGenerationId === activeGen.id ? "当前成片" : "选用"}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void saveToLibrary(activeGen.id, `${shot.title} · V${activeGen.versionIndex}`)}
              >
                收藏
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void deliver(activeGen.id, true, true)}
              >
                超分插帧
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="monitor-viewport">
        {videoSrc ? (
          <video key={videoSrc} className="monitor-video" src={videoSrc} controls playsInline />
        ) : (
          <div className="monitor-empty">
            <Film className="size-7 text-[#9b9ba4]" />
            <p className="monitor-empty-title">
              {activeGenJob?.error ? "生成失败" : shot ? "暂无成片" : "选择分镜"}
            </p>
            {activeGenJob?.error ? (
              <p className="monitor-empty-error">{activeGenJob.error}</p>
            ) : null}
          </div>
        )}
      </div>

      {!previewMasterPath && shot && shotGens.length > 0 ? (
        <div className="version-strip">
          <span className="strip-label">版本 ({shotGens.length})</span>
          <div className="version-list">
            {shotGens.map((gen) => {
                const isSelected = shot.selectedGenerationId === gen.id;
                const isActive = activeGen?.id === gen.id;
                const genJob = findGenerationJob(bundle.jobs, gen.id);
                return (
                  <button
                    key={gen.id}
                    type="button"
                    className={`version-chip ${isActive ? "active" : ""} ${isSelected ? "chosen" : ""}`}
                    onClick={() => setPreviewGeneration(gen.id)}
                  >
                    <span>V{gen.versionIndex}</span>
                    <span className="chip-provider">{gen.provider}</span>
                    <span className={`chip-state state-${gen.status}`}>{STATUS_LABEL[gen.status] || gen.status}</span>
                    {genJob ? (
                      <span className="chip-elapsed">{formatDurationMs(getJobDurationMs(genJob, now))}</span>
                    ) : null}
                    {isSelected ? <span className="chip-star">★</span> : null}
                  </button>
                );
              })}
          </div>
          {activeGen && activeGen.degradations.length > 0 ? (
            <div className="degradation-bar" title={activeGen.degradations.map((d) => d.message).join("\n")}>
              {activeGen.degradations[0].message}
              {activeGen.degradations.length > 1 ? ` (+${activeGen.degradations.length - 1})` : ""}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
