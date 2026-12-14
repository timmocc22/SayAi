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
  formatStamp,
  getJobDurationMs,
  isShotGenerationJob,
} from "../../utils";
import "./index.less";

const STATUS_LABEL: Record<string, string> = {
  queued: "排队中",
  running: "生成中",
  polling: "轮询中",
  awaiting_callback: "等待回调",
  retry: "重试中",
  succeeded: "已完成",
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
      notify(`已收藏「${defaultTitle}」到剧目片段库，可跨集免费复用`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "收藏片段失败", "error");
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
          <Badge variant="secondary" className="text-xs font-medium">
            {previewMasterPath ? "母版审片" : shot ? shot.title : "预览银幕"}
          </Badge>
          <span className="monitor-meta">
            {bundle.project.delivery.width}×{bundle.project.delivery.height} · {bundle.project.delivery.fps}fps
          </span>
          {activeGen && !previewMasterPath ? (
            <span className="monitor-meta">
              版本 V{activeGen.versionIndex} · {activeGen.provider}
              {activeGen.model ? ` / ${activeGen.model}` : ""}
            </span>
          ) : null}
          {!previewMasterPath && activeShotJob ? (
            <span className="monitor-meta monitor-meta-live">
              {STATUS_LABEL[activeShotJob.state] || activeShotJob.state} · 已耗时{" "}
              {formatDurationMs(getJobDurationMs(activeShotJob, now))}
            </span>
          ) : null}
          {!previewMasterPath && activeGenJob && activeGenJob.id !== activeShotJob?.id ? (
            <span className="monitor-meta">
              生成耗时 {formatDurationMs(getJobDurationMs(activeGenJob, now))}
            </span>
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
              {previewMasterPath ? "返回当前分镜" : `查看最新母版 (${formatStamp(latestMaster.createdAt)})`}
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
                {shot.selectedGenerationId === activeGen.id ? "已选为当前镜成片" : "选用此版本"}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void saveToLibrary(activeGen.id, `${shot.title} · V${activeGen.versionIndex}`)}
              >
                收藏片段
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void deliver(activeGen.id, true, true)}
              >
                超分与插帧交付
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
            <p className="monitor-empty-title">
              {shot ? `「${shot.title}」暂无可播放成片` : "请选择或创建一个分镜"}
            </p>
            <p className="monitor-empty-sub">
              在右侧检查器上传首帧定妆图渲染 2.5D 运镜，或编写提示词并选择视频模型生成成片。
            </p>
          </div>
        )}
      </div>

      {!previewMasterPath && shot ? (
        <div className="version-strip">
          <span className="strip-label">分镜版本 ({shotGens.length})</span>
          <div className="version-list">
            {shotGens.length === 0 ? (
              <span className="muted-hint">尚未生成版本</span>
            ) : (
              shotGens.map((gen) => {
                const isSelected = shot.selectedGenerationId === gen.id;
                const isActive = activeGen?.id === gen.id;
                const genJob = findGenerationJob(bundle.jobs, gen.id);
                return (
                  <Button
                    key={gen.id}
                    type="button"
                    size="xs"
                    variant={isActive ? "secondary" : "outline"}
                    className={`version-chip h-6 px-2 text-[11px] ${isActive ? "active" : ""} ${isSelected ? "chosen" : ""}`}
                    onClick={() => setPreviewGeneration(gen.id)}
                  >
                    <span>V{gen.versionIndex}</span>
                    <span className="chip-provider">{gen.provider}</span>
                    <span className={`chip-state state-${gen.status}`}>{STATUS_LABEL[gen.status] || gen.status}</span>
                    {genJob ? (
                      <span className="chip-elapsed">{formatDurationMs(getJobDurationMs(genJob, now))}</span>
                    ) : null}
                    {isSelected ? <span className="chip-star">★</span> : null}
                  </Button>
                );
              })
            )}
          </div>
          {activeGen && activeGen.degradations.length > 0 ? (
            <div className="degradation-bar" title={activeGen.degradations.map((d) => d.message).join("\n")}>
              参数适配提示：{activeGen.degradations[0].message}
              {activeGen.degradations.length > 1 ? ` 等 ${activeGen.degradations.length} 项` : ""}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
