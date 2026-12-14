import { useRef, useState } from "react";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { computeClipDurationSec, resolveTimelineClips } from "../../helper";
import { useStudio } from "../../store";
import type { TimelineAudioClip, TimelineVideoClip } from "../../types";
import { readFileAsDataUrl } from "../../utils";
import { VoiceSynthesisModal } from "../VoiceSynthesisModal";
import "./index.less";

export function TimelineView() {
  const bundle = useStudio((s) => s.bundle);
  const selectShot = useStudio((s) => s.selectShot);
  const updateTimeline = useStudio((s) => s.updateTimeline);
  const syncTimelineFromShots = useStudio((s) => s.syncTimelineFromShots);
  const addAudio = useStudio((s) => s.addAudio);
  const removeAudio = useStudio((s) => s.removeAudio);
  const renderMaster = useStudio((s) => s.renderMaster);
  const notify = useStudio((s) => s.notify);

  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const audioInputRef = useRef<HTMLInputElement>(null);

  if (!bundle) return null;

  const videoClips = resolveTimelineClips(bundle);
  const audioClips: TimelineAudioClip[] = bundle.project.timeline.audioClips;

  const totalSec = videoClips.reduce((sum, clip) => {
    const shot = bundle.shots.find((s) => s.id === clip.shotId);
    return sum + computeClipDurationSec(clip, shot);
  }, 0);

  const selectedClip = videoClips.find((c) => c.id === selectedClipId) ?? null;

  async function patchVideoClip(clipId: string, partial: Partial<TimelineVideoClip>) {
    const nextClips = videoClips.map((c) => (c.id === clipId ? { ...c, ...partial } : c));
    await updateTimeline({ clips: nextClips, audioClips });
  }

  async function patchAudioClip(clipId: string, partial: Partial<TimelineAudioClip>) {
    const nextAudio = audioClips.map((c) => (c.id === clipId ? { ...c, ...partial } : c));
    await updateTimeline({ clips: videoClips, audioClips: nextAudio });
  }

  async function handleAudioUpload(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      await addAudio(file.name.replace(/\.[^.]+$/, ""), dataUrl);
    } catch (error) {
      notify(error instanceof Error ? error.message : "音频上传失败", "error");
    }
  }

  async function addAudioToTimeline(audioId: string) {
    if (audioClips.some((c) => c.audioId === audioId)) return;
    const next: TimelineAudioClip = {
      id: crypto.randomUUID(),
      audioId,
      track: audioClips.length === 0 ? "voiceover" : "bgm",
      startSec: 0,
      volume: 1,
      muted: false,
    };
    await updateTimeline({ clips: videoClips, audioClips: [...audioClips, next] });
  }

  return (
    <div className="timeline-wrap">
      <div className="timeline-toolbar">
        <div className="timeline-meta">
          <span>预计总时长：{totalSec.toFixed(1)} 秒</span>
          <span>视频片段：{videoClips.length} 段</span>
          <span>音轨：{audioClips.length} 条</span>
        </div>

        <div className="timeline-actions">
          <Button type="button" variant="outline" size="xs" onClick={() => void syncTimelineFromShots()}>
            从分镜板同步轨道
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            className="border border-input"
            onClick={() => setVoiceModalOpen(true)}
          >
            + AI 角色配音
          </Button>
          <Button type="button" variant="outline" size="xs" onClick={() => audioInputRef.current?.click()}>
            + 导入本地音频
          </Button>
          <Button type="button" size="xs" onClick={() => void renderMaster()}>
            按时间线渲染母版
          </Button>
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            hidden
            onChange={(event) => {
              void handleAudioUpload(event.target.files);
              event.target.value = "";
            }}
          />
        </div>
      </div>

      <div className="timeline-tracks">
        <div className="track-row">
          <div className="track-header">V1 视频轨</div>
          <div className="track-lane">
            {videoClips.map((clip, idx) => {
              const shot = bundle.shots.find((s) => s.id === clip.shotId);
              const hasVideo = Boolean(clip.generationId || shot?.selectedGenerationId);
              const effDur = computeClipDurationSec(clip, shot);
              const widthPx = Math.max(110, Math.round(effDur * 26));

              return (
                <Button
                  key={clip.id}
                  type="button"
                  variant="outline"
                  style={{ width: `${widthPx}px` }}
                  className={`timeline-clip h-auto flex-col items-start justify-center gap-0.5 px-2.5 py-1.5 text-left ${hasVideo ? "ready" : "missing"} ${selectedClipId === clip.id ? "selected" : ""}`}
                  onClick={() => {
                    setSelectedClipId(clip.id);
                    if (shot) selectShot(shot.id);
                  }}
                >
                  <span className="clip-title">
                    #{idx + 1} {shot?.title || "未命名分镜"}
                  </span>
                  <span className="clip-sub">
                    {effDur.toFixed(1)}s {clip.trimStartSec > 0 || clip.trimEndSec ? "(已裁切)" : ""} ·{" "}
                    {hasVideo ? "已就绪" : "缺成片"}
                  </span>
                </Button>
              );
            })}
          </div>
        </div>

        <div className="track-row">
          <div className="track-header">A1 音频轨</div>
          <div className="track-lane audio-lane">
            {bundle.audio.length === 0 ? (
              <span className="muted-hint">尚未导入音频，可点击右上角导入本地对白配音或背景音乐。</span>
            ) : (
              bundle.audio.map((track) => {
                const placed = audioClips.find((c) => c.audioId === track.id);
                return (
                  <div key={track.id} className={placed ? "audio-chip placed" : "audio-chip"}>
                    <span className="audio-name">{track.name}</span>
                    {placed ? (
                      <div className="audio-controls">
                        <div className="flex items-center gap-1.5">
                          <Label className="text-[11px] text-muted-foreground">起始(s)</Label>
                          <Input
                            type="number"
                            min={0}
                            step={0.5}
                            className="mini-num h-6 w-16 bg-background px-1.5 text-xs"
                            value={placed.startSec}
                            onChange={(e) =>
                              void patchAudioClip(placed.id, { startSec: Math.max(0, Number(e.target.value) || 0) })
                            }
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <Label className="text-[11px] text-muted-foreground">音量</Label>
                          <div className="w-20">
                            <Slider
                              min={0}
                              max={2}
                              step={0.1}
                              value={[placed.volume]}
                              onValueChange={(vals) => void patchAudioClip(placed.id, { volume: vals[0] ?? 1 })}
                            />
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant={placed.muted ? "secondary" : "outline"}
                          size="xs"
                          onClick={() => void patchAudioClip(placed.id, { muted: !placed.muted })}
                        >
                          {placed.muted ? "已静音" : "静音"}
                        </Button>
                      </div>
                    ) : (
                      <Button type="button" variant="outline" size="xs" onClick={() => void addAudioToTimeline(track.id)}>
                        加入时间线
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground hover:text-destructive"
                      title="删除音频"
                      onClick={() => void removeAudio(track.id)}
                    >
                      <XIcon className="size-3.5" />
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {selectedClip ? (
        <div className="clip-trim-bar">
          <span className="trim-label">
            片段裁切：{bundle.shots.find((s) => s.id === selectedClip.shotId)?.title || selectedClip.shotId}
          </span>
          <div className="flex items-center gap-1.5">
            <Label className="text-xs text-muted-foreground">入点 (秒)</Label>
            <Input
              type="number"
              min={0}
              step={0.5}
              className="mini-num h-7 w-16 bg-background px-2 text-xs"
              value={selectedClip.trimStartSec}
              onChange={(e) =>
                void patchVideoClip(selectedClip.id, { trimStartSec: Math.max(0, Number(e.target.value) || 0) })
              }
            />
          </div>
          <div className="flex items-center gap-1.5">
            <Label className="text-xs text-muted-foreground">出点 (秒，留空为片尾)</Label>
            <Input
              type="number"
              min={0}
              step={0.5}
              className="mini-num h-7 w-20 bg-background px-2 text-xs"
              value={selectedClip.trimEndSec ?? ""}
              placeholder="完整"
              onChange={(e) => {
                const raw = e.target.value.trim();
                void patchVideoClip(selectedClip.id, { trimEndSec: raw ? Math.max(0.5, Number(raw) || 0) : null });
              }}
            />
          </div>
        </div>
      ) : null}

      <VoiceSynthesisModal open={voiceModalOpen} onClose={() => setVoiceModalOpen(false)} />
    </div>
  );
}
