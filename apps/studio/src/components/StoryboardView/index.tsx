import { useEffect, useState } from "react";
import { isTerminal } from "@sayai/contracts";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ClockIcon,
  ImageIcon,
  PencilIcon,
  PlusIcon,
  SparklesIcon,
  Undo2Icon,
  XIcon,
  ZapIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { aiApi } from "../../helper";
import { useNow } from "../../hooks";
import { useStudio } from "../../store";
import type { Shot } from "../../types";
import { fileUrl, formatDurationMs, getJobDurationMs } from "../../utils";
import "./index.less";

const QUICK_DURATIONS = [4, 5, 6, 8, 10];

const HIGH_MOTION_RE =
  /破土|裂开|崩裂|坍塌|奔跑|疾驰|冲向|追逐|打斗|搏斗|挥剑|劈砍|拔剑|起跳|坠落|翻滚|爆炸|飞溅|猛扣|骤然|狂风|烈火|涌出|嘶吼|大喊|咆哮|挣扎|转身|挥手|走来|走出|流泪|哭泣/;
const LOW_MOTION_RE =
  /空镜|远景|全景|静物|环境|定格|凝视|静立|伫立|背影|沉思|建筑|山河|夜景|剪影|俯瞰|航拍|氛围|气氛|静止|特写/;

function isLowMotionShot(shot: Shot): boolean {
  const text = `${shot.title} ${shot.prompt}`;
  if (HIGH_MOTION_RE.test(text)) return false;
  return shot.camera?.move === "static" || LOW_MOTION_RE.test(text);
}

export function StoryboardView() {
  const bundle = useStudio((s) => s.bundle);
  const shotId = useStudio((s) => s.shotId);
  const selectShot = useStudio((s) => s.selectShot);
  const patchShot = useStudio((s) => s.patchShot);
  const addShot = useStudio((s) => s.addShot);
  const removeShot = useStudio((s) => s.removeShot);
  const undoRemoveShot = useStudio((s) => s.undoRemoveShot);
  const deletedShotStack = useStudio((s) => s.deletedShotStack);
  const restoringShot = useStudio((s) => s.restoringShot);
  const moveShot = useStudio((s) => s.moveShot);
  const generate = useStudio((s) => s.generate);
  const generateBatch = useStudio((s) => s.generateBatch);
  const renderStatic = useStudio((s) => s.renderStatic);
  const flush = useStudio((s) => s.flush);
  const refresh = useStudio((s) => s.refresh);
  const setJobsOpen = useStudio((s) => s.setJobsOpen);
  const notify = useStudio((s) => s.notify);

  const [editingShotId, setEditingShotId] = useState<string | null>(null);
  const [draftPrompt, setDraftPrompt] = useState("");
  const [batchSubmitting, setBatchSubmitting] = useState(false);
  const [keyframesSubmitting, setKeyframesSubmitting] = useState(false);

  const hasActiveJob = Boolean(bundle?.jobs.some((j) => j.shotId && !isTerminal(j.state)));
  const now = useNow(hasActiveJob);

  const projectId = bundle?.project.id ?? null;
  const projectDeletedShots = projectId
    ? deletedShotStack.filter((item) => item.projectId === projectId)
    : [];
  const latestDeletedShot = projectDeletedShots[projectDeletedShots.length - 1] ?? null;

  useEffect(() => {
    if (!latestDeletedShot) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (editingShotId) return;
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== "z") return;

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      event.preventDefault();
      void undoRemoveShot();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editingShotId, latestDeletedShot, undoRemoveShot]);

  if (!bundle) return null;

  const activeJobShotIds = new Set(
    bundle.jobs.filter((j) => Boolean(j.shotId) && !isTerminal(j.state)).map((j) => j.shotId as string),
  );
  const completedShotIds = new Set(bundle.generations.filter((g) => Boolean(g.videoPath)).map((g) => g.shotId));
  const pendingCount = bundle.shots.filter(
    (shot) => !activeJobShotIds.has(shot.id) && !completedShotIds.has(shot.id),
  ).length;
  const runningCount = activeJobShotIds.size;
  const lowMotionVideoShots = bundle.shots.filter((shot) => shot.motionMode === "video" && isLowMotionShot(shot));
  const missingKeyframeCount = bundle.shots.filter((shot) => !shot.keyframePath).length;
  const longDurationShots = bundle.shots.filter((shot) => shot.durationSec > 5);

  const editingIndex = editingShotId ? bundle.shots.findIndex((s) => s.id === editingShotId) : -1;
  const editingShot = editingIndex >= 0 ? bundle.shots[editingIndex] : null;

  async function handleBatchKeyframes() {
    if (!bundle || keyframesSubmitting || missingKeyframeCount === 0) return;
    setKeyframesSubmitting(true);
    try {
      await flush();
      const result = await aiApi.batchGenerateKeyframes(bundle.project.id, { onlyMissing: true });
      await refresh();
      if (result.generated > 0 && result.failed === 0) {
        notify(`已批量生成 ${result.generated} 张分镜首帧定妆图，确认画面满意后再生成视频`);
      } else if (result.generated > 0 && result.failed > 0) {
        notify(`已生成 ${result.generated} 张首帧，另有 ${result.failed} 镜失败：${result.errors[0]?.error || ""}`, "error");
      } else if (result.failed > 0) {
        notify(`批量生成首帧失败：${result.errors[0]?.error || "请检查 MiniMax 密钥配置"}`, "error");
      } else {
        notify("所有分镜均已有首帧定妆图");
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "批量生成首帧失败", "error");
    } finally {
      setKeyframesSubmitting(false);
    }
  }

  function compactLongDurations() {
    if (longDurationShots.length === 0) {
      notify("所有分镜时长均已在 5 秒以内");
      return;
    }
    for (const target of longDurationShots) {
      patchShot(target.id, { durationSec: 5 });
    }
    notify(`已将 ${longDurationShots.length} 个超长分镜压缩至 5 秒，可在卡片右上角随时微调单镜时长`);
  }

  function applyLowMotionTo25D() {
    if (lowMotionVideoShots.length === 0) {
      notify("当前没有可自动识别为弱动态的 AI 视频分镜，可在卡片右上角手动切换 2.5D");
      return;
    }
    for (const target of lowMotionVideoShots) {
      patchShot(target.id, { motionMode: "ken_burns" });
    }
    const missingKf = lowMotionVideoShots.filter((shot) => !shot.keyframePath).length;
    const tip = missingKf > 0 ? `（其中 ${missingKf} 镜尚未生成首帧，渲染前请先补齐首帧）` : "";
    notify(`已将 ${lowMotionVideoShots.length} 个弱动态分镜切换为本地 2.5D 运镜${tip}`);
  }

  async function handleBatchGenerate() {
    if (batchSubmitting || pendingCount === 0) return;
    setBatchSubmitting(true);
    try {
      await generateBatch({ onlyPending: true });
    } finally {
      setBatchSubmitting(false);
    }
  }

  function openPromptEditor(targetId: string, currentPrompt: string) {
    selectShot(targetId);
    setEditingShotId(targetId);
    setDraftPrompt(currentPrompt);
  }

  function closePromptEditor() {
    setEditingShotId(null);
  }

  function savePrompt() {
    if (!editingShot) return;
    patchShot(editingShot.id, { prompt: draftPrompt });
    setEditingShotId(null);
  }

  return (
    <div className="storyboard-container">
      <div className="storyboard-toolbar">
        <div className="storyboard-toolbar-meta">
          <span className="storyboard-toolbar-title">分镜列表</span>
          <span>共 {bundle.shots.length} 镜</span>
          <span>·</span>
          <span>待生成 {pendingCount} 镜</span>
          {runningCount > 0 ? (
            <>
              <span>·</span>
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={() => setJobsOpen(true)}
              >
                执行中 {runningCount} 镜
              </button>
            </>
          ) : null}
        </div>

        <div className="storyboard-toolbar-actions">
          {latestDeletedShot ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={restoringShot}
              title={`撤销删除「${latestDeletedShot.title}」（快捷键 Cmd/Ctrl + Z）`}
              onClick={() => void undoRemoveShot()}
            >
              <Undo2Icon className="size-3" />
              {restoringShot
                ? "恢复中..."
                : projectDeletedShots.length > 1
                  ? `撤销删除 (${projectDeletedShots.length})`
                  : "撤销删除"}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={keyframesSubmitting || missingKeyframeCount === 0}
            title="先并发为缺少首帧的分镜生成定妆图（最多 3 路并发），确认构图与角色造型后再生成视频以减少返工"
            onClick={() => void handleBatchKeyframes()}
          >
            <ImageIcon className="size-3" />
            {keyframesSubmitting
              ? "补首帧中..."
              : missingKeyframeCount > 0
                ? `批量补首帧 (${missingKeyframeCount})`
                : "首帧已齐"}
          </Button>
          {longDurationShots.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              title="将超过 5 秒的分镜一键压至 5 秒，降低单次生成耗时与按秒费用"
              onClick={compactLongDurations}
            >
              <ClockIcon className="size-3" />
              控时长 ≤5s ({longDurationShots.length})
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={lowMotionVideoShots.length === 0}
            title="自动识别空镜、远景、静态特写等弱动态镜头并切换为本地 2.5D 运镜（零接口费用）"
            onClick={applyLowMotionTo25D}
          >
            <SparklesIcon className="size-3" />
            {lowMotionVideoShots.length > 0 ? `弱动态切 2.5D (${lowMotionVideoShots.length})` : "弱动态已优化"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={batchSubmitting || pendingCount === 0}
            title="并发提交所有未生成分镜，后台最多同时执行 4 路云端视频与 2 路本地 2.5D 渲染"
            onClick={() => void handleBatchGenerate()}
          >
            <ZapIcon className="size-3" />
            {batchSubmitting
              ? "提交中..."
              : pendingCount > 0
                ? `一键并发生成 (${pendingCount})`
                : "全部已生成"}
          </Button>
        </div>
      </div>

      <div className="storyboard-wrap">
        <div className="storyboard-strip">
        {bundle.shots.map((shot, index) => {
          const isCurrent = shot.id === shotId;
          const gens = bundle.generations.filter((g) => g.shotId === shot.id);
          const selected = gens.find((g) => g.id === shot.selectedGenerationId) || gens[0] || null;
          const thumb = selected?.lastFramePath
            ? fileUrl(selected.lastFramePath)
            : shot.keyframePath
              ? fileUrl(shot.keyframePath)
              : "";
          const activeJob = bundle.jobs.find(
            (j) =>
              j.shotId === shot.id &&
              ["queued", "running", "polling", "awaiting_callback", "retry"].includes(j.state),
          );

          return (
            <Card
              key={shot.id}
              className={
                isCurrent ? "shot-card active gap-1.5 p-2.5 shadow-none" : "shot-card gap-1.5 p-2.5 shadow-none"
              }
              onClick={() => selectShot(shot.id)}
            >
              <div className="shot-card-top">
                <span className="shot-index">#{index + 1}</span>
                <span className="shot-title-text">{shot.title}</span>
                <button
                  type="button"
                  className={shot.motionMode === "ken_burns" ? "shot-mode-pill is-ken-burns" : "shot-mode-pill"}
                  title={
                    shot.motionMode === "ken_burns"
                      ? "当前：本地 2.5D 运镜（¥0），点击切换为 AI 视频模型"
                      : "当前：AI 视频模型，点击切换为本地 2.5D 运镜（¥0）"
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    patchShot(shot.id, {
                      motionMode: shot.motionMode === "ken_burns" ? "video" : "ken_burns",
                    });
                  }}
                >
                  {shot.motionMode === "ken_burns" ? "2.5D" : "AI"}
                </button>
                <select
                  aria-label="分镜时长"
                  className="shot-duration-select"
                  title="点击快捷调整单镜时长（4–5 秒更省时省钱）"
                  value={shot.durationSec}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    e.stopPropagation();
                    patchShot(shot.id, { durationSec: Math.max(1, Math.min(60, Number(e.target.value) || 5)) });
                  }}
                >
                  {(QUICK_DURATIONS.includes(shot.durationSec)
                    ? QUICK_DURATIONS
                    : [...QUICK_DURATIONS, shot.durationSec].sort((a, b) => a - b)
                  ).map((sec) => (
                    <option key={sec} value={sec}>
                      {sec}s
                    </option>
                  ))}
                </select>
              </div>

              <div className="shot-thumb">
                {thumb ? (
                  <img src={thumb} alt={shot.title} />
                ) : selected?.videoPath ? (
                  <div className="shot-thumb-ready">已生成成片 (V{selected.versionIndex})</div>
                ) : (
                  <div className="shot-thumb-empty">
                    {activeJob ? `生成中 · ${formatDurationMs(getJobDurationMs(activeJob, now))}` : "未生成"}
                  </div>
                )}
                {activeJob ? (
                  <Badge className="shot-running-badge h-4 px-1.5 text-[10px]">
                    执行中 {formatDurationMs(getJobDurationMs(activeJob, now))}
                  </Badge>
                ) : null}
              </div>

              <button
                type="button"
                className="shot-prompt-trigger"
                title={shot.prompt ? `${shot.prompt}\n\n点击编辑画面提示词` : "点击编辑画面提示词"}
                onClick={(e) => {
                  e.stopPropagation();
                  openPromptEditor(shot.id, shot.prompt);
                }}
              >
                <p className={shot.prompt ? "shot-prompt-preview" : "shot-prompt-preview is-empty"}>
                  {shot.prompt || "点击编辑本镜画面提示词"}
                </p>
                <span className="shot-prompt-edit-icon" aria-hidden="true">
                  <PencilIcon className="size-3" />
                </span>
              </button>

              <div className="shot-card-footer" onClick={(e) => e.stopPropagation()}>
                <div className="shot-order-btns">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-xs"
                    title="左移"
                    disabled={index === 0}
                    onClick={() => void moveShot(shot.id, -1)}
                  >
                    <ArrowLeftIcon className="size-3" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-xs"
                    title="右移"
                    disabled={index === bundle.shots.length - 1}
                    onClick={() => void moveShot(shot.id, 1)}
                  >
                    <ArrowRightIcon className="size-3" />
                  </Button>
                </div>

                <div className="shot-card-actions">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() =>
                      void (shot.motionMode === "ken_burns" ? renderStatic(shot.id) : generate(shot.id, "generate"))
                    }
                  >
                    {shot.motionMode === "ken_burns" ? "2.5D 渲染" : "生成"}
                  </Button>
                  {bundle.shots.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground hover:text-destructive"
                      title="删除分镜"
                      onClick={() => void removeShot(shot.id)}
                    >
                      <XIcon className="size-3.5" />
                    </Button>
                  ) : null}
                </div>
              </div>
            </Card>
          );
        })}

          <Button
            type="button"
            variant="outline"
            className="shot-add-card h-auto flex-col border-dashed"
            onClick={() => void addShot()}
          >
            <PlusIcon className="size-5" />
            <span>新增分镜</span>
          </Button>
        </div>
      </div>

      <Dialog open={Boolean(editingShot)} onOpenChange={(open) => (!open ? closePromptEditor() : undefined)}>
        <DialogContent className="bg-card sm:max-w-[540px]">
          <DialogHeader className="text-left">
            <DialogTitle className="text-[15px]">
              {editingShot ? `编辑画面提示词 · #${editingIndex + 1} ${editingShot.title}` : "编辑画面提示词"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              描述本镜头的景别、主体动作、表情、构图与光影变化，保存后将同步更新至右侧检查器。
            </DialogDescription>
          </DialogHeader>

          <Textarea
            autoFocus
            rows={7}
            className="min-h-[160px] bg-background text-sm leading-relaxed"
            placeholder="输入本镜头的画面提示词..."
            value={draftPrompt}
            onChange={(e) => setDraftPrompt(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                savePrompt();
              }
            }}
          />

          <DialogFooter className="items-center sm:justify-between">
            <span className="text-xs text-muted-foreground">
              {draftPrompt.length} 字 · 按 ⌘/Ctrl + Enter 保存
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={closePromptEditor}>
                取消
              </Button>
              <Button type="button" size="sm" onClick={savePrompt}>
                保存
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
