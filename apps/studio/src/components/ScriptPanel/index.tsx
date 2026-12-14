import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { BookmarkPlus, FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
    `新增 ${res.createdShotsCount} 个分镜`,
    `${res.createdCharactersCount} 个角色`,
    `${res.createdScenesCount} 个场景`,
    `${res.createdPropsCount} 个道具`,
  ];
  if (res.extractedDialoguesCount > 0) {
    parts.push(`提取 ${res.extractedDialoguesCount} 条台词配音`);
  }
  return `${prefix}：${parts.join("、")}`;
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
      notify("请先输入画风描述再保存为风格资产", "error");
      return;
    }
    if (!trimmedName) {
      notify("请为这套风格输入名称", "error");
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
      notify(error instanceof Error ? error.message : "保存风格资产失败", "error");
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
      notify(formatBreakdownSummary("AI 拆解完成", res));
    } catch (error) {
      notify(error instanceof Error ? error.message : "AI 剧本拆解失败", "error");
    } finally {
      setBreakingDown(false);
    }
  }

  async function processMarkdownFile(file: File) {
    if (!MARKDOWN_EXT_RE.test(file.name)) {
      notify("仅支持导入 .md 或 .markdown 格式的剧本文件", "error");
      return;
    }
    const content = (await file.text()).replace(/^\uFEFF/, "").trim();
    if (!content) {
      notify("所选 Markdown 文件内容为空，请检查文件内容后重试", "error");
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
      notify(formatBreakdownSummary(`已导入「${file.name}」并完成自动拆解`, res));
    } catch (error) {
      // 导入原稿可能已保存，刷新一次以确保界面与后端原稿状态一致
      await refresh().catch(() => {});
      notify(error instanceof Error ? error.message : "导入 Markdown 剧本并拆解失败", "error");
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
      <Card className="gap-2 border-border bg-secondary py-2.5 shadow-none">
        <CardContent className="flex flex-col gap-2 px-2.5">
          <div className="field-header">
            <Label className="text-xs text-muted-foreground">剧目全局画风锁（跨集生效）</Label>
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
                  存为应用风格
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
                  保存画风
                </Button>
              ) : null}
            </div>
          </div>
          {styleAssets.length > 0 ? (
            <Select value={matchedStyleAsset?.id ?? ""} onValueChange={(val) => void handleSelectStyleAsset(val)}>
              <SelectTrigger size="sm" className="h-7 w-full bg-background text-xs">
                <SelectValue placeholder="从应用风格资产中选择预设..." />
              </SelectTrigger>
              <SelectContent>
                {styleAssets.map((asset) => (
                  <SelectItem key={asset.id} value={asset.id} className="text-xs">
                    {asset.name}
                    {asset.seriesId === null ? "（应用通用）" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          {savingStylePreset ? (
            <div className="flex items-center gap-1.5">
              <Input
                className="h-7 flex-1 bg-background text-xs"
                placeholder="输入风格名称，如：暗黑仙侠 3D"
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
                {submittingPreset ? "保存中..." : "保存"}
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
            className="min-h-[56px] bg-background text-xs"
            rows={2}
            placeholder="例如：国漫厚涂赛博朋克画风，冷暖霓虹对比，电影宽银幕构图"
            value={styleVal}
            onChange={(event) => setStyleDraft(event.target.value)}
          />
        </CardContent>
      </Card>

      <div className="field-group">
        <Label className="text-xs text-muted-foreground">本集标题（第 {project.episodeNumber} 集）</Label>
        <Input
          className="h-8 bg-background text-xs"
          value={project.name}
          onChange={(event) => patchProject({ name: event.target.value })}
        />
      </div>

      <div className="field-group">
        <Label className="text-xs text-muted-foreground">本集氛围基调</Label>
        <Textarea
          className="min-h-[56px] bg-background text-xs"
          rows={2}
          placeholder="例如：暴雨夜、压抑悬疑气氛"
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
          <Label className="text-xs text-muted-foreground">分集剧本 / 导播稿</Label>
          <div className="script-header-actions">
            <Button
              type="button"
              variant="link"
              size="xs"
              className="h-auto p-0 text-xs"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              导入 .md
            </Button>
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
        </div>
        <Textarea
          className="bg-background text-xs"
          rows={5}
          placeholder="输入故事或拖入 .md 剧本文件，系统将自动提取角色、场景、道具、台词配音与运镜并生成分镜"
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
            {importingFile ? `正在导入并拆解「${importingFile}」...` : "导入 .md 并自动拆解"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="flex-1 border border-input text-xs"
            disabled={busy}
            onClick={() => void handleAiBreakdown()}
          >
            {breakingDown ? "AI 正在解析剧本与分镜..." : "AI 智能拆解"}
          </Button>
        </div>
      </div>

      <div className="field-group">
        <Label className="text-xs text-muted-foreground">对白 / 旁白台本</Label>
        <Textarea
          className="bg-background text-xs"
          rows={3}
          placeholder="记录本集角色对白与旁白内容，导入拆解后会自动汇总各镜台词与配音建议"
          value={project.voiceoverScript}
          onChange={(event) => patchProject({ voiceoverScript: event.target.value })}
        />
      </div>
    </div>
  );
}
