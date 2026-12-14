import { useMemo, useState } from "react";
import { Copy, FileText, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "../../store";
import type { PromptPreset, PromptPresetCategory } from "../../types";
import { formatStamp } from "../../utils";

export const PROMPT_CATEGORY_LABELS: Record<PromptPresetCategory, string> = {
  scene: "画面描述",
  lighting: "光影氛围",
  action: "人物动作",
  quality: "画质增强",
  negative: "避坑约束",
  general: "通用模板",
};

type PromptFormState = {
  mode: "create" | "edit";
  id?: string;
  name: string;
  category: PromptPresetCategory;
  description: string;
  content: string;
};

export function PromptLibraryTab() {
  const promptPresets = useStudio((s) => s.promptPresets);
  const createPromptPreset = useStudio((s) => s.createPromptPreset);
  const updatePromptPreset = useStudio((s) => s.updatePromptPreset);
  const deletePromptPreset = useStudio((s) => s.deletePromptPreset);
  const notify = useStudio((s) => s.notify);

  const [categoryFilter, setCategoryFilter] = useState<PromptPresetCategory | "all">("all");
  const [keyword, setKeyword] = useState("");
  const [form, setForm] = useState<PromptFormState | null>(null);
  const [deleting, setDeleting] = useState<PromptPreset | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return promptPresets.filter((item) => {
      if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [promptPresets, categoryFilter, keyword]);

  async function handleSubmit() {
    if (!form) return;
    const name = form.name.trim();
    const content = form.content.trim();
    if (!name || !content) return;
    setSubmitting(true);
    try {
      if (form.mode === "create") {
        await createPromptPreset({
          name,
          category: form.category,
          content,
          description: form.description.trim(),
        });
      } else if (form.id) {
        await updatePromptPreset(form.id, {
          name,
          category: form.category,
          content,
          description: form.description.trim(),
        });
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
      await deletePromptPreset(deleting.id);
      setDeleting(null);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify("已复制提示词模板到剪贴板");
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
              placeholder="搜索提示词名称或正文"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>

          <Button
            type="button"
            size="xs"
            variant={categoryFilter === "all" ? "secondary" : "outline"}
            onClick={() => setCategoryFilter("all")}
          >
            全部 ({promptPresets.length})
          </Button>
          {(Object.keys(PROMPT_CATEGORY_LABELS) as PromptPresetCategory[]).map((cat) => (
            <Button
              key={cat}
              type="button"
              size="xs"
              variant={categoryFilter === cat ? "secondary" : "outline"}
              onClick={() => setCategoryFilter(cat)}
            >
              {PROMPT_CATEGORY_LABELS[cat]}
            </Button>
          ))}
        </div>

        <Button
          type="button"
          variant="default"
          size="sm"
          onClick={() =>
            setForm({
              mode: "create",
              name: "",
              category: categoryFilter === "all" ? "scene" : categoryFilter,
              description: "",
              content: "",
            })
          }
        >
          <Plus />
          新建提示词
        </Button>
      </div>

      {filtered.length === 0 ? (
        <div className="hub-empty">
          <FileText className="size-8 text-muted-foreground" />
          <p>暂无匹配的提示词模板</p>
          <span>可在此集中沉淀高频光影、动作与画质模板，在分镜制作中一键插入。</span>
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
                    title="复制提示词"
                    onClick={() => void handleCopy(item.content)}
                  >
                    <Copy />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title="编辑提示词"
                    onClick={() =>
                      setForm({
                        mode: "edit",
                        id: item.id,
                        name: item.name,
                        category: item.category,
                        description: item.description,
                        content: item.content,
                      })
                    }
                  >
                    <Pencil />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title="删除提示词"
                    onClick={() => setDeleting(item)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>

              {item.description ? <p className="preset-card-desc">{item.description}</p> : null}

              <div className="preset-card-content">{item.content}</div>

              <div className="preset-card-foot">
                <span className="meta-pill">{PROMPT_CATEGORY_LABELS[item.category] ?? item.category}</span>
                <span>更新于 {formatStamp(item.updatedAt)}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      <Dialog open={form !== null} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-[500px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">
              {form?.mode === "edit" ? "编辑提示词模板" : "新建提示词模板"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              保存后可在分镜制作的「画面提示词」面板中直接一键插入。
            </DialogDescription>
          </DialogHeader>
          {form ? (
            <div className="space-y-3.5 px-5 py-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">模板名称</Label>
                  <Input
                    className="h-9 bg-background text-xs"
                    placeholder="例如：雨夜霓虹反射"
                    value={form.name}
                    autoFocus
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">分类</Label>
                  <Select
                    value={form.category}
                    onValueChange={(val) => setForm({ ...form, category: val as PromptPresetCategory })}
                  >
                    <SelectTrigger size="sm" className="h-9 w-full bg-background text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {(Object.keys(PROMPT_CATEGORY_LABELS) as PromptPresetCategory[]).map((cat) => (
                        <SelectItem key={cat} value={cat} className="text-xs">
                          {PROMPT_CATEGORY_LABELS[cat]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">适用场景说明（选填）</Label>
                <Input
                  className="h-9 bg-background text-xs"
                  placeholder="说明该模板适合哪类镜头或阶段"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">提示词正文</Label>
                <Textarea
                  className="bg-background text-xs"
                  rows={5}
                  placeholder="输入可复用的画面、光影、动作或画质提示词"
                  value={form.content}
                  onChange={(e) => setForm({ ...form, content: e.target.value })}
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
                  disabled={!form.name.trim() || !form.content.trim() || submitting}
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
            <DialogTitle className="text-[15px]">确认删除提示词模板</DialogTitle>
            <DialogDescription className="text-xs">
              确定删除提示词模板「{deleting?.name}」吗？该操作无法撤销。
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
