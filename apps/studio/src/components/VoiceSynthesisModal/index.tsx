import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { aiApi, type VoicePreset } from "../../helper";
import { useStudio } from "../../store";
import "./index.less";

const EMOTIONS = [
  { id: "neutral", label: "平静" },
  { id: "happy", label: "愉快" },
  { id: "sad", label: "低落" },
  { id: "angry", label: "激烈" },
  { id: "fearful", label: "紧张" },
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
      notify("请输入台词", "error");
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
      notify("配音已加入时间线");
      setText("");
      setTrackName("");
      onClose();
    } catch (error) {
      notify(error instanceof Error ? error.message : "配音失败", "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => (!nextOpen ? onClose() : undefined)}>
      <DialogContent className="flex max-h-[86vh] max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[500px]">
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <DialogTitle className="text-[15px]">AI 配音</DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {characterAssets.length > 0 ? (
            <div className="field-group">
              <Label className="text-xs text-muted-foreground">角色</Label>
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
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="two-col">
            <div className="field-group">
              <Label className="text-xs text-muted-foreground">音色</Label>
              <Select value={voiceId} onValueChange={setVoiceId}>
                <SelectTrigger size="sm" className="w-full bg-background text-xs">
                  <SelectValue placeholder="音色" />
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
              <Label className="text-xs text-muted-foreground">情绪</Label>
              <Select value={emotion} onValueChange={setEmotion}>
                <SelectTrigger size="sm" className="w-full bg-background text-xs">
                  <SelectValue />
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
              <Label className="text-xs text-muted-foreground">音轨名</Label>
              <Input
                className="h-8 bg-background text-xs"
                placeholder="选填"
                value={trackName}
                onChange={(e) => setTrackName(e.target.value)}
              />
            </div>

            <div className="field-group">
              <Label className="text-xs text-muted-foreground">语速 {speed.toFixed(1)}x</Label>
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
            <Label className="text-xs text-muted-foreground">台词</Label>
            <Textarea
              className="bg-background text-xs"
              rows={4}
              placeholder="输入台词或旁白"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>

          <Button type="button" className="w-full" disabled={submitting} onClick={() => void handleSubmit()}>
            {submitting ? "合成中..." : "生成配音"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
