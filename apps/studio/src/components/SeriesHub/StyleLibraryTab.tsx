import { useMemo, useState } from "react";
import { Copy, Palette, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "../../store";
import type { Asset } from "../../types";
import { formatStamp } from "../../utils";

type StyleFormState = {
  mode: "create" | "edit";
  id?: string;
  name: string;
  description: string;
};

export function StyleLibraryTab() {
  const globalStyles = useStudio((s) => s.globalStyles);
  const createStylePreset = useStudio((s) => s.createStylePreset);
  const updateStylePreset = useStudio((s) => s.updateStylePreset);
  const deleteStylePreset = useStudio((s) => s.deleteStylePreset);
  const notify = useStudio((s) => s.notify);

  const [keyword, setKeyword] = useState("");
  const [form, setForm] = useState<StyleFormState | null>(null);
  const [deleting, setDeleting] = useState<Asset | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return globalStyles;
    return globalStyles.filter(
      (item) => item.name.toLowerCase().includes(q) || item.description.toLowerCase().includes(q),
    );
  }, [globalStyles, keyword]);

  async function handleSubmit() {
    if (!form) return;
    const name = form.name.trim();
    const description = form.description.trim();
    if (!name || !description) return;
    setSubmitting(true);
    try {
      if (form.mode === "create") {
        await createStylePreset({ name, description });
      } else if (form.id) {
        await updateStylePreset(form.id, { name, description });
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
      await deleteStylePreset(deleting.id);
      setDeleting(null);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify("已复制画风提示词到剪贴板");
    } catch {
      notify("复制失败，请手动选中复制", "error");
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
              placeholder="搜索风格名称或画风关键词"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          <span className="text-xs text-muted-foreground">
            共 {filtered.length} 套全局风格，新建剧目或配置剧目画风锁时可直接选用。
          </span>
        </div>

        <Button
          type="button"
          variant="default"
          size="sm"
          onClick={() => setForm({ mode: "create", name: "", description: "" })}
        >
          <Plus />
          新建风格
        </Button>
      </div>

      {filtered.length === 0 ? (
        <div className="hub-empty">
          <Palette className="size-8 text-muted-foreground" />
          <p>暂无匹配的风格预设</p>
          <span>点击右上角「新建风格」沉淀可跨剧目复用的统一画风。</span>
        </div>
      ) : (
        <div className="library-grid">
          {filtered.map((item) => (
            <article key={item.id} className="preset-card">
              <div className="preset-card-head">
                <div className="preset-card-title">{item.name}</div>
                <div className="preset-card-actions">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title="复制画风提示词"
                    onClick={() => void handleCopy(item.description)}
                  >
                    <Copy />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title="编辑风格"
                    onClick={() =>
                      setForm({ mode: "edit", id: item.id, name: item.name, description: item.description })
                    }
                  >
                    <Pencil />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title="删除风格"
                    onClick={() => setDeleting(item)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>

              <div className="preset-card-content">{item.description || "暂无画风描述"}</div>

              <div className="preset-card-foot">
                <span className="meta-pill accent">全局可用</span>
                <span>更新于 {formatStamp(item.updatedAt)}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      <Dialog open={form !== null} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-[500px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">{form?.mode === "edit" ? "编辑风格预设" : "新建全局风格"}</DialogTitle>
            <DialogDescription className="text-xs">
              保存为应用级全局风格后，所有剧目在编辑画风锁与分镜生成时均可直接选用。
            </DialogDescription>
          </DialogHeader>
          {form ? (
            <div className="space-y-3.5 px-5 py-4">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">风格名称</Label>
                <Input
                  className="h-9 bg-background text-xs"
                  placeholder="例如：UE5 暗黑玄幻、东方水墨 2D"
                  value={form.name}
                  autoFocus
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">画风提示词正文</Label>
                <Textarea
                  className="bg-background text-xs"
                  rows={6}
                  placeholder="详细描述渲染材质、光影风格、人物骨相、色彩基调与画质约束"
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
                  disabled={!form.name.trim() || !form.description.trim() || submitting}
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
            <DialogTitle className="text-[15px]">确认删除风格</DialogTitle>
            <DialogDescription className="text-xs">
              删除「{deleting?.name}」后，不会影响已将该画风写入设定的历史剧目，但无法再从风格库下拉选用。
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
