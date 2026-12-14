import { useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "../../store";
import type { AssetKind } from "../../types";
import { readFileAsDataUrl } from "../../utils";
import { ImagePreviewModal } from "../ImagePreviewModal";
import "./index.less";

const KIND_LABELS: Record<AssetKind, string> = {
  character: "角色",
  scene: "场景",
  prop: "道具",
  style: "风格",
};

export function AssetCreateModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const addAsset = useStudio((s) => s.addAsset);
  const notify = useStudio((s) => s.notify);

  const [kind, setKind] = useState<AssetKind>("character");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [voiceLabel, setVoiceLabel] = useState("");
  const [timeOfDay, setTimeOfDay] = useState("");
  const [lighting, setLighting] = useState("");
  const [ambience, setAmbience] = useState("");
  const [angles, setAngles] = useState<{ label: string; dataUrl: string }[]>([]);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function onFiles(list: FileList | null) {
    const files = [...(list ?? [])].filter((f) => f.type.startsWith("image/")).slice(0, 8 - angles.length);
    for (const file of files) {
      const dataUrl = await readFileAsDataUrl(file);
      setAngles((prev) => [...prev, { label: file.name.replace(/\.[^.]+$/, "").slice(0, 20), dataUrl }]);
    }
  }

  async function handleCreate() {
    if (!name.trim()) {
      notify("请填写名称", "error");
      return;
    }
    setSubmitting(true);
    try {
      await addAsset({
        kind,
        name: name.trim(),
        description: description.trim(),
        angles,
        voice:
          kind === "character" && voiceLabel.trim()
            ? { provider: "minimax", voiceId: voiceLabel.trim(), label: voiceLabel.trim(), speed: 1 }
            : null,
        sceneMeta:
          kind === "scene" && (timeOfDay.trim() || lighting.trim() || ambience.trim())
            ? { timeOfDay: timeOfDay.trim(), lighting: lighting.trim(), ambience: ambience.trim() }
            : null,
      });
      setName("");
      setDescription("");
      setVoiceLabel("");
      setTimeOfDay("");
      setLighting("");
      setAmbience("");
      setAngles([]);
      onClose();
    } catch (error) {
      notify(error instanceof Error ? error.message : "创建失败", "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(nextOpen) => (!nextOpen ? onClose() : undefined)}>
        <DialogContent className="asset-create-modal flex max-h-[86vh] max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[500px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">新建资产</DialogTitle>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
            <div className="two-col">
              <div className="field-group">
                <Label className="text-xs text-muted-foreground">类型</Label>
                <Select value={kind} onValueChange={(v) => setKind(v as AssetKind)}>
                  <SelectTrigger size="sm" className="w-full bg-background text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(KIND_LABELS).map(([k, label]) => (
                      <SelectItem key={k} value={k} className="text-xs">
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="field-group">
                <Label className="text-xs text-muted-foreground">名称</Label>
                <Input
                  className="h-8 bg-background text-xs"
                  placeholder="资产名称"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            </div>

            <div className="field-group">
              <Label className="text-xs text-muted-foreground">特征</Label>
              <Textarea
                className="bg-background text-xs"
                rows={3}
                placeholder="外观、材质或环境特征"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {kind === "character" ? (
              <div className="field-group">
                <Label className="text-xs text-muted-foreground">音色 ID</Label>
                <Input
                  className="h-8 bg-background text-xs"
                  placeholder="选填，如 female-yujie"
                  value={voiceLabel}
                  onChange={(e) => setVoiceLabel(e.target.value)}
                />
              </div>
            ) : null}

            {kind === "scene" ? (
              <div className="two-col">
                <div className="field-group">
                  <Label className="text-xs text-muted-foreground">时段</Label>
                  <Input
                    className="h-8 bg-background text-xs"
                    placeholder="选填"
                    value={timeOfDay}
                    onChange={(e) => setTimeOfDay(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <Label className="text-xs text-muted-foreground">布光</Label>
                  <Input
                    className="h-8 bg-background text-xs"
                    placeholder="选填"
                    value={lighting}
                    onChange={(e) => setLighting(e.target.value)}
                  />
                </div>
                <div className="field-group full-span">
                  <Label className="text-xs text-muted-foreground">环境音</Label>
                  <Input
                    className="h-8 bg-background text-xs"
                    placeholder="选填"
                    value={ambience}
                    onChange={(e) => setAmbience(e.target.value)}
                  />
                </div>
              </div>
            ) : null}

            <div className="field-group">
              <Label className="text-xs text-muted-foreground">参考图</Label>
              <div className="angle-strip">
                {angles.map((a, idx) => (
                  <div key={idx} className="angle-thumb">
                    <img
                      src={a.dataUrl}
                      alt={a.label}
                      title={a.label}
                      onClick={() => setPreviewIndex(idx)}
                    />
                    <Button
                      type="button"
                      variant="destructive"
                      size="icon-xs"
                      className="thumb-x"
                      onClick={() => setAngles((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <X />
                    </Button>
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" className="angle-add" onClick={() => fileRef.current?.click()}>
                  <Plus />
                  上传
                </Button>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  void onFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>

            <Button type="button" variant="default" className="w-full" disabled={submitting} onClick={() => void handleCreate()}>
              {submitting ? "保存中..." : "保存资产"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <ImagePreviewModal
        open={previewIndex !== null}
        images={angles.map((a) => ({ src: a.dataUrl, alt: a.label, label: a.label }))}
        index={previewIndex ?? 0}
        title={name.trim() || "预览"}
        onIndexChange={setPreviewIndex}
        onClose={() => setPreviewIndex(null)}
      />
    </>
  );
}
