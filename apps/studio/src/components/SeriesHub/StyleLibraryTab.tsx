import { useMemo, useState } from "react";
import { Copy, Palette, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
      notify("已复制");
    } catch {
      notify("复制失败", "error");
    }
  }

  return (
    <div className="library-pane">
      <div className="library-header-row">
        <h1>风格库</h1>
      </div>
      <div className="library-toolbar">
        <div className="library-filters">
          <div className="relative library-search">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-8 bg-[#171a20] pl-8 text-xs"
              placeholder="搜索风格"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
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
          <p>暂无风格</p>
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
                    title="复制"
                    onClick={() => void handleCopy(item.description)}
                  >
                    <Copy />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title="编辑"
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
                    title="删除"
                    onClick={() => setDeleting(item)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>

              <div className="preset-card-content">{item.description}</div>

              <div className="preset-card-foot">
                <span className="meta-pill accent">全局</span>
                <span>{formatStamp(item.updatedAt)}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      <Dialog open={form !== null} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[460px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">{form?.mode === "edit" ? "编辑风格" : "新建风格"}</DialogTitle>
          </DialogHeader>
          {form ? (
            <div className="space-y-3.5 px-5 py-4">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">名称</Label>
                <Input
                  className="h-9 text-xs"
                  placeholder="风格名称"
                  value={form.name}
                  autoFocus
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">画风提示词</Label>
                <Textarea
                  className="text-xs"
                  rows={5}
                  placeholder="渲染材质、光影、色彩约束"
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
                  {form.mode === "edit" ? "保存" : "创建"}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[340px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">删除「{deleting?.name}」？</DialogTitle>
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
              删除
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
