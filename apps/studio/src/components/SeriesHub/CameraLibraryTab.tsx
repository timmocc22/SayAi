import { useMemo, useState } from "react";
import { Pencil, Plus, Search, Trash2, Video } from "lucide-react";
import { CAMERA_MOVES } from "@sayai/contracts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "../../store";
import type { CameraAmplitude, CameraMove, CameraPreset, CameraSpeed } from "../../types";
import { formatStamp } from "../../utils";

const SPEED_LABELS: Record<CameraSpeed, string> = {
  slow: "缓慢",
  medium: "中速",
  fast: "较快",
};

const AMPLITUDE_LABELS: Record<CameraAmplitude, string> = {
  small: "小幅度",
  medium: "中幅度",
  large: "大幅度",
};

type CameraFormState = {
  mode: "create" | "edit";
  id?: string;
  name: string;
  move: CameraMove;
  speed: CameraSpeed;
  amplitude: CameraAmplitude;
  promptSuffix: string;
  description: string;
};

export function CameraLibraryTab() {
  const cameraPresets = useStudio((s) => s.cameraPresets);
  const createCameraPreset = useStudio((s) => s.createCameraPreset);
  const updateCameraPreset = useStudio((s) => s.updateCameraPreset);
  const deleteCameraPreset = useStudio((s) => s.deleteCameraPreset);

  const [keyword, setKeyword] = useState("");
  const [form, setForm] = useState<CameraFormState | null>(null);
  const [deleting, setDeleting] = useState<CameraPreset | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return cameraPresets;
    return cameraPresets.filter((item) => {
      const moveLabel = CAMERA_MOVES.find((m) => m.id === item.move)?.label ?? item.move;
      return (
        item.name.toLowerCase().includes(q) ||
        moveLabel.toLowerCase().includes(q) ||
        item.promptSuffix.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [cameraPresets, keyword]);

  async function handleSubmit() {
    if (!form) return;
    const name = form.name.trim();
    if (!name) return;
    setSubmitting(true);
    try {
      const payload = {
        name,
        move: form.move,
        speed: form.speed,
        amplitude: form.amplitude,
        promptSuffix: form.promptSuffix.trim(),
        description: form.description.trim(),
      };
      if (form.mode === "create") {
        await createCameraPreset(payload);
      } else if (form.id) {
        await updateCameraPreset(form.id, payload);
      }
      setForm(null);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleting) return;
    setSubmitting(true);
    try {
      await deleteCameraPreset(deleting.id);
      setDeleting(null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="library-pane">
      <div className="library-toolbar">
        <div className="library-filters">
          <div className="relative library-search">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-8 bg-background pl-8 text-xs"
              placeholder="搜索运镜预设名称或方式"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          <span className="text-xs text-muted-foreground">
            共 {filtered.length} 套运镜预设，在分镜参数面板中可一键套用运动参数与提示词补充。
          </span>
        </div>

        <Button
          type="button"
          variant="default"
          size="sm"
          onClick={() =>
            setForm({
              mode: "create",
              name: "",
              move: "push",
              speed: "slow",
              amplitude: "medium",
              promptSuffix: "",
              description: "",
            })
          }
        >
          <Plus />
          新建运镜预设
        </Button>
      </div>

      {filtered.length === 0 ? (
        <div className="hub-empty">
          <Video className="size-8 text-muted-foreground" />
          <p>暂无匹配的运镜预设</p>
          <span>点击右上角「新建运镜预设」组合常用的镜头运动方式、速度与幅度。</span>
        </div>
      ) : (
        <div className="library-grid">
          {filtered.map((item) => {
            const moveLabel = CAMERA_MOVES.find((m) => m.id === item.move)?.label ?? item.move;
            return (
              <article key={item.id} className="preset-card">
                <div className="preset-card-head">
                  <div className="preset-card-title">{item.name}</div>
                  <div className="preset-card-actions">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="编辑运镜预设"
                      onClick={() =>
                        setForm({
                          mode: "edit",
                          id: item.id,
                          name: item.name,
                          move: item.move,
                          speed: item.speed,
                          amplitude: item.amplitude,
                          promptSuffix: item.promptSuffix,
                          description: item.description,
                        })
                      }
                    >
                      <Pencil />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="删除运镜预设"
                      onClick={() => setDeleting(item)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>

                <div className="series-meta-badges">
                  <span className="meta-pill accent">{moveLabel}</span>
                  <span className="meta-pill">速度：{SPEED_LABELS[item.speed]}</span>
                  <span className="meta-pill">幅度：{AMPLITUDE_LABELS[item.amplitude]}</span>
                </div>

                {item.description ? <p className="preset-card-desc">{item.description}</p> : null}

                {item.promptSuffix ? <div className="preset-card-content">{item.promptSuffix}</div> : null}

                <div className="preset-card-foot">
                  <span>运镜预设</span>
                  <span>更新于 {formatStamp(item.updatedAt)}</span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Dialog open={form !== null} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-[500px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">
              {form?.mode === "edit" ? "编辑运镜预设" : "新建运镜预设"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              配置运镜方式、速度、幅度与可选提示词补充，保存后可在分镜制作中一键套用。
            </DialogDescription>
          </DialogHeader>
          {form ? (
            <div className="space-y-3.5 px-5 py-4">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">预设名称</Label>
                <Input
                  className="h-9 bg-background text-xs"
                  placeholder="例如：缓慢推进·情绪聚焦"
                  value={form.name}
                  autoFocus
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">运镜方式</Label>
                  <Select value={form.move} onValueChange={(val) => setForm({ ...form, move: val as CameraMove })}>
                    <SelectTrigger size="sm" className="h-9 w-full bg-background text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {CAMERA_MOVES.map((m) => (
                        <SelectItem key={m.id} value={m.id} className="text-xs">
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">运动速度</Label>
                  <Select value={form.speed} onValueChange={(val) => setForm({ ...form, speed: val as CameraSpeed })}>
                    <SelectTrigger size="sm" className="h-9 w-full bg-background text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectItem value="slow" className="text-xs">
                        缓慢
                      </SelectItem>
                      <SelectItem value="medium" className="text-xs">
                        中速
                      </SelectItem>
                      <SelectItem value="fast" className="text-xs">
                        较快
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">运动幅度</Label>
                  <Select
                    value={form.amplitude}
                    onValueChange={(val) => setForm({ ...form, amplitude: val as CameraAmplitude })}
                  >
                    <SelectTrigger size="sm" className="h-9 w-full bg-background text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectItem value="small" className="text-xs">
                        小幅度
                      </SelectItem>
                      <SelectItem value="medium" className="text-xs">
                        中幅度
                      </SelectItem>
                      <SelectItem value="large" className="text-xs">
                        大幅度
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">运镜提示词补充（选填）</Label>
                <Textarea
                  className="bg-background text-xs"
                  rows={3}
                  placeholder="套用该预设时可自动附加到分镜画面提示词末尾"
                  value={form.promptSuffix}
                  onChange={(e) => setForm({ ...form, promptSuffix: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">用途说明（选填）</Label>
                <Input
                  className="h-9 bg-background text-xs"
                  placeholder="说明该运镜适合哪类镜头"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setForm(null)}>
                  取消
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={!form.name.trim() || submitting}
                  onClick={() => void handleSubmit()}
                >
                  {form.mode === "edit" ? "保存修改" : "确认新建"}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-[380px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">确认删除运镜预设</DialogTitle>
            <DialogDescription className="text-xs">
              确定删除运镜预设「{deleting?.name}」吗？该操作无法撤销。
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 px-5 py-4">
            <Button type="button" variant="outline" size="sm" onClick={() => setDeleting(null)}>
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={submitting}
              onClick={() => void handleConfirmDelete()}
            >
              确认删除
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
