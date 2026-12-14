import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { BookmarkPlus, FileUp, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { aiApi, type ScriptBreakdownResponse } from "../../helper";
import { useStudio } from "../../store";
import "./index.less";

const MARKDOWN_EXT_RE = /\.(md|markdown)$/i;

function formatBreakdownSummary(prefix: string, res: ScriptBreakdownResponse): string {
  const parts = [
    `${res.createdShotsCount} 镜`,
    `${res.createdCharactersCount} 角色`,
    `${res.createdScenesCount} 场景`,
    `${res.createdPropsCount} 道具`,
  ];
  if (res.extractedDialoguesCount > 0) {
    parts.push(`${res.extractedDialoguesCount} 台词`);
  }
  return `${prefix}：${parts.join(" · ")}`;
}

export function ScriptPanel() {
  const bundle = useStudio((s) => s.bundle);
  const patchProject = useStudio((s) => s.patchProject);
  const updateSeriesStyle = useStudio((s) => s.updateSeriesStyle);
  const addAsset = useStudio((s) => s.addAsset);
  const splitScriptToShots = useStudio((s) => s.splitScriptToShots);
  const flush = useStudio((s) => s.flush);
  const refresh = useStudio((s) => s.refresh);
  const notify = useStudio((s) => s.notify);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [styleDraft, setStyleDraft] = useState<string | null>(null);
  const [savingStylePreset, setSavingStylePreset] = useState(false);
  const [newStyleName, setNewStyleName] = useState("");
  const [submittingPreset, setSubmittingPreset] = useState(false);
  const [breakingDown, setBreakingDown] = useState(false);
  const [importingFile, setImportingFile] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  if (!bundle) return null;
  const { project, series } = bundle;
  const styleVal = styleDraft ?? series.stylePrompt;
  const styleAssets = bundle.assets.filter((asset) => asset.kind === "style");
  const matchedStyleAsset = styleAssets.find((asset) => asset.description.trim() === styleVal.trim()) ?? null;
  const busy = breakingDown || Boolean(importingFile);

  async function handleSelectStyleAsset(assetId: string) {
    const chosen = styleAssets.find((asset) => asset.id === assetId);
    if (!chosen) return;
    setStyleDraft(null);
    await updateSeriesStyle(chosen.description);
  }

  async function handleSaveAsAppStyle() {
    const trimmedPrompt = styleVal.trim();
    const trimmedName = newStyleName.trim();
    if (!trimmedPrompt) {
      notify("请先输入画风", "error");
      return;
    }
    if (!trimmedName) {
      notify("请输入风格名称", "error");
      return;
    }
    setSubmittingPreset(true);
    try {
      await addAsset({
        kind: "style",
        name: trimmedName,
        description: trimmedPrompt,
        angles: [],
        global: true,
      });
      if (styleDraft !== null && styleDraft !== series.stylePrompt) {
        await updateSeriesStyle(trimmedPrompt);
        setStyleDraft(null);
      }
      setNewStyleName("");
      setSavingStylePreset(false);
    } catch (error) {
      notify(error instanceof Error ? error.message : "保存失败", "error");
    } finally {
      setSubmittingPreset(false);
    }
  }

  async function handleAiBreakdown() {
    setBreakingDown(true);
    try {
      await flush();
      const res = await aiApi.breakdownScript(project.id);
      await refresh();
      notify(formatBreakdownSummary("拆解完成", res));
    } catch (error) {
      notify(error instanceof Error ? error.message : "AI 拆解失败", "error");
    } finally {
      setBreakingDown(false);
    }
  }

  async function processMarkdownFile(file: File) {
    if (!MARKDOWN_EXT_RE.test(file.name)) {
      notify("仅支持 .md / .markdown 文件", "error");
      return;
    }
    const content = (await file.text()).replace(/^\uFEFF/, "").trim();
    if (!content) {
      notify("文件内容为空", "error");
      return;
    }

    setImportingFile(file.name);
    try {
      await flush();
      const res = await aiApi.importMarkdownScript(project.id, {
        filename: file.name,
        content,
      });
      await refresh();
      notify(formatBreakdownSummary(`已导入「${file.name}」`, res));
    } catch (error) {
      await refresh().catch(() => {});
      notify(error instanceof Error ? error.message : "导入失败", "error");
    } finally {
      setImportingFile(null);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void processMarkdownFile(file);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!busy) setDragOver(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragOver(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    if (busy) return;
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    void processMarkdownFile(file);
  }

  return (
    <div className="stack-md script-panel">
      <div className="style-lock-card">
        <div className="field-header">
          <Label className="text-xs font-medium text-foreground">全局画风</Label>
          <div className="script-header-actions">
            {styleVal.trim() && !matchedStyleAsset ? (
              <Button
                type="button"
                variant="link"
                size="xs"
                className="h-auto p-0 text-xs"
                onClick={() => setSavingStylePreset((v) => !v)}
              >
                <BookmarkPlus className="mr-0.5 size-3" />
                存为预设
              </Button>
            ) : null}
            {styleDraft !== null && styleDraft !== series.stylePrompt ? (
              <Button
                type="button"
                variant="link"
                size="xs"
                className="h-auto p-0 text-xs"
                onClick={async () => {
                  await updateSeriesStyle(styleDraft);
                  setStyleDraft(null);
                }}
              >
                保存
              </Button>
            ) : null}
          </div>
        </div>
        {styleAssets.length > 0 ? (
          <Select value={matchedStyleAsset?.id ?? ""} onValueChange={(val) => void handleSelectStyleAsset(val)}>
            <SelectTrigger size="sm" className="h-8 w-full bg-background text-xs">
              <SelectValue placeholder="选用风格预设" />
            </SelectTrigger>
            <SelectContent>
              {styleAssets.map((asset) => (
                <SelectItem key={asset.id} value={asset.id} className="text-xs">
                  {asset.name}
                  {asset.seriesId === null ? " · 全局" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {savingStylePreset ? (
          <div className="flex items-center gap-1.5">
            <Input
              className="h-7 flex-1 bg-background text-xs"
              placeholder="风格名称"
              value={newStyleName}
              onChange={(event) => setNewStyleName(event.target.value)}
            />
            <Button
              type="button"
              variant="default"
              size="xs"
              disabled={submittingPreset}
              onClick={() => void handleSaveAsAppStyle()}
            >
              {submittingPreset ? "..." : "保存"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                setSavingStylePreset(false);
                setNewStyleName("");
              }}
            >
              取消
            </Button>
          </div>
        ) : null}
        <Textarea
          className="min-h-[60px] bg-background text-xs"
          rows={2}
          placeholder="画风关键词"
          value={styleVal}
          onChange={(event) => setStyleDraft(event.target.value)}
        />
      </div>

      <div className="field-group">
        <Label className="text-xs text-muted-foreground">EP{project.episodeNumber} 标题</Label>
        <Input
          className="h-8 bg-background text-xs"
          value={project.name}
          onChange={(event) => patchProject({ name: event.target.value })}
        />
      </div>

      <div className="field-group">
        <Label className="text-xs text-muted-foreground">氛围基调</Label>
        <Textarea
          className="min-h-[60px] bg-background text-xs"
          rows={2}
          placeholder="氛围、时段或情绪"
          value={project.freePrompt}
          onChange={(event) => patchProject({ freePrompt: event.target.value })}
        />
      </div>

      <div
        className={`field-group script-dropzone${dragOver ? " is-drag-over" : ""}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,text/markdown"
          className="hidden"
          onChange={handleFileChange}
        />
        <div className="field-header">
          <Label className="text-xs text-muted-foreground">剧本</Label>
          <Button
            type="button"
            variant="link"
            size="xs"
            className="h-auto p-0 text-xs"
            disabled={busy}
            onClick={() => void splitScriptToShots()}
          >
            按段拆镜
          </Button>
        </div>
        <Textarea
          className="min-h-[148px] bg-background text-xs leading-relaxed"
          rows={6}
          placeholder="输入剧本或拖入 .md 文件"
          value={project.directorScript}
          onChange={(event) => patchProject({ directorScript: event.target.value })}
        />
        <div className="script-action-row">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1 text-xs"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            <FileUp className="size-3.5" />
            {importingFile ? "导入中..." : "导入 .md"}
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            className="flex-1 text-xs"
            disabled={busy}
            onClick={() => void handleAiBreakdown()}
          >
            <Sparkles className="size-3.5" />
            {breakingDown ? "拆解中..." : "AI 拆镜"}
          </Button>
        </div>
      </div>

      <div className="field-group">
        <Label className="text-xs text-muted-foreground">台本</Label>
        <Textarea
          className="min-h-[84px] bg-background text-xs leading-relaxed"
          rows={3}
          placeholder="角色对白或旁白"
          value={project.voiceoverScript}
          onChange={(event) => patchProject({ voiceoverScript: event.target.value })}
        />
      </div>
    </div>
  );
}
