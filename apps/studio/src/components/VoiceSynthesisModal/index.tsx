import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { aiApi, type VoicePreset } from "../../helper";
import { useStudio } from "../../store";
import "./index.less";

const EMOTIONS = [
  { id: "neutral", label: "自然平静" },
  { id: "happy", label: "愉快" },
  { id: "sad", label: "低落/悲伤" },
  { id: "angry", label: "愤怒/激烈" },
  { id: "fearful", label: "紧张/恐惧" },
  { id: "surprised", label: "惊讶" },
];

export function VoiceSynthesisModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const bundle = useStudio((s) => s.bundle);
  const refresh = useStudio((s) => s.refresh);
  const notify = useStudio((s) => s.notify);

  const [voices, setVoices] = useState<VoicePreset[]>([]);
  const [voiceId, setVoiceId] = useState("female-yujie");
  const [emotion, setEmotion] = useState("neutral");
  const [speed, setSpeed] = useState(1);
  const [trackName, setTrackName] = useState("");
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || voices.length > 0) return;
    void aiApi
      .listVoices()
      .then((res) => setVoices(res.voices))
      .catch(() => {});
  }, [open, voices.length]);

  if (!bundle) return null;

  const characterAssets = bundle.assets.filter((a) => a.kind === "character");

  async function handleSubmit() {
    if (!bundle) return;
    if (!text.trim()) {
      notify("请输入台词或旁白文本", "error");
      return;
    }
    setSubmitting(true);
    try {
      await aiApi.synthesizeSpeech(bundle.project.id, {
        name: trackName.trim() || undefined,
        text: text.trim(),
        voiceId,
        speed,
        emotion,
        appendToTimeline: true,
      });
      await refresh();
      notify("AI 配音已生成并加入时间线音频轨");
      setText("");
      setTrackName("");
      onClose();
    } catch (error) {
      notify(error instanceof Error ? error.message : "AI 配音合成失败", "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => (!nextOpen ? onClose() : undefined)}>
      <DialogContent className="flex max-h-[86vh] max-w-[92vw] flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-[540px]">
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <DialogTitle className="text-[15px]">AI 多角色配音合成（MiniMax TTS）</DialogTitle>
          <DialogDescription className="text-xs">
            合成完成后自动入库并挂载到当前分集时间线的音频轨。
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {characterAssets.length > 0 ? (
            <div className="field-group">
              <Label className="text-xs text-muted-foreground">快捷选用剧目角色</Label>
              <div className="tag-list">
                {characterAssets.map((c) => (
                  <Button
                    key={c.id}
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      setTrackName(`${c.name}对白`);
                      if (c.voice?.voiceId) setVoiceId(c.voice.voiceId);
                    }}
                  >
                    {c.name}
                    {c.voice ? ` (${c.voice.label})` : ""}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="two-col">
            <div className="field-group">
              <Label className="text-xs text-muted-foreground">音色选择</Label>
              <Select value={voiceId} onValueChange={setVoiceId}>
                <SelectTrigger size="sm" className="w-full bg-background text-xs">
                  <SelectValue placeholder="选择音色" />
                </SelectTrigger>
                <SelectContent>
                  {voices.map((v) => (
                    <SelectItem key={v.id} value={v.id} className="text-xs">
                      {v.label} · {v.style}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="field-group">
              <Label className="text-xs text-muted-foreground">表演情绪</Label>
              <Select value={emotion} onValueChange={setEmotion}>
                <SelectTrigger size="sm" className="w-full bg-background text-xs">
                  <SelectValue placeholder="选择情绪" />
                </SelectTrigger>
                <SelectContent>
                  {EMOTIONS.map((e) => (
                    <SelectItem key={e.id} value={e.id} className="text-xs">
                      {e.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="two-col">
            <div className="field-group">
              <Label className="text-xs text-muted-foreground">音轨名称（可选）</Label>
              <Input
                className="h-8 bg-background text-xs"
                placeholder="例如：林夏-第1场台词"
                value={trackName}
                onChange={(e) => setTrackName(e.target.value)}
              />
            </div>

            <div className="field-group">
              <Label className="text-xs text-muted-foreground">语速：{speed.toFixed(1)}x</Label>
              <div className="flex h-8 items-center">
                <Slider
                  min={0.6}
                  max={1.6}
                  step={0.1}
                  value={[speed]}
                  onValueChange={(vals) => setSpeed(vals[0] ?? 1)}
                />
              </div>
            </div>
          </div>

          <div className="field-group">
            <Label className="text-xs text-muted-foreground">台词 / 旁白文本</Label>
            <Textarea
              className="bg-background text-xs"
              rows={4}
              placeholder="输入需要配音的台词或旁白内容"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>

          <Button type="button" className="w-full" disabled={submitting} onClick={() => void handleSubmit()}>
            {submitting ? "正在合成配音..." : "生成配音并加入时间线"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
