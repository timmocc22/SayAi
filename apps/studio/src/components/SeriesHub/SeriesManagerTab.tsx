import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { CAMERA_MOVES } from "@sayai/contracts";
import {
  ArrowRight,
  ArrowUp,
  Bot,
  Clapperboard,
  Download,
  ExternalLink,
  FileUp,
  Film,
  Loader2,
  MapPin,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  User,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "../../store";
import type { DeliverySpec, SeriesWithEpisodes } from "../../types";
import { AgentChatPanel } from "../AgentChatPanel";
import {
  buildStoryboardHtmlDocument,
  downloadStoryboardHtml,
  fileUrl,
  formatStamp,
  openStoryboardHtmlPreview,
  renderShotSketchSvg,
} from "../../utils";

const DELIVERY_PRESETS: { key: string; label: string; spec: DeliverySpec }[] = [
  { key: "854x480", label: "480p 横屏", spec: { width: 854, height: 480, fps: 30 } },
  { key: "480x854", label: "480p 竖屏", spec: { width: 480, height: 854, fps: 30 } },
  { key: "1920x1080", label: "1080p 横屏", spec: { width: 1920, height: 1080, fps: 30 } },
  { key: "1080x1920", label: "1080p 竖屏", spec: { width: 1080, height: 1920, fps: 30 } },
  { key: "1280x720", label: "720p 横屏", spec: { width: 1280, height: 720, fps: 30 } },
  { key: "720x1280", label: "720p 竖屏", spec: { width: 720, height: 1280, fps: 30 } },
  { key: "1080x1080", label: "1:1 方形", spec: { width: 1080, height: 1080, fps: 30 } },
];

const DRAMA_BLUEPRINTS = [
  {
    tag: "悬疑",
    label: "雨夜七号站台",
    text: "深夜暴雨，废弃七号站台霓虹闪烁。穿黑色风衣的林夏紧握一枚旧怀表，远处列车灯光刺破雨幕，缓缓停靠在空无一人的站台前。",
  },
  {
    tag: "仙侠",
    label: "孤峰拔剑破境",
    text: "云海翻涌的断崖之巅，白衣剑修独对黑压压的天劫雷云。他缓缓抬手握住剑柄，金光自剑鞘迸发，一剑斩开漫天乌云。",
  },
  {
    tag: "科幻",
    label: "失联深空舱门",
    text: "幽暗的空间站走廊警报红灯交替闪烁，宇航员悬浮在失重舱门前，头盔面罩映出窗外缓慢旋转的蓝色巨行星。",
  },
];

const QUICK_ADJUST_PROMPTS = [
  { label: "精简为 5 镜", text: "请把整体精简为 5 个核心分镜，保留最关键的戏剧转折，节奏更紧凑。" },
  { label: "单镜 ≤ 5s", text: "请把所有分镜时长控制在 4 到 5 秒以内，加快剪辑节奏。" },
  { label: "弱动改 2.5D", text: "请将空镜、静态氛围和道具特写等弱动态分镜切换为 2.5D（ken_burns）模式，动作镜头保持 AI 视频模式。" },
  { label: "加强画面光影", text: "请进一步丰富每个分镜的画面提示词，强化景别对比、镜头语言与光影氛围细节。" },
];

const CAMERA_LABEL_MAP = new Map(CAMERA_MOVES.map((m) => [m.id, m.label]));

const CUSTOM_STYLE_VALUE = "__custom__";
const DEFAULT_STYLE_VALUE = "__default__";
const NEW_SERIES_VALUE = "__new__";
const MARKDOWN_EXT_RE = /\.(md|markdown)$/i;

type SeriesFormState = {
  mode: "create" | "edit";
  id?: string;
  name: string;
  logline: string;
  stylePrompt: string;
  deliveryKey: string;
};

export function SeriesManagerTab() {
  const seriesList = useStudio((s) => s.seriesList);
  const globalStyles = useStudio((s) => s.globalStyles);
  const openProject = useStudio((s) => s.openProject);
  const createSeries = useStudio((s) => s.createSeries);
  const updateSeriesInfo = useStudio((s) => s.updateSeriesInfo);
  const createEpisode = useStudio((s) => s.createEpisode);
  const notify = useStudio((s) => s.notify);

  const directorSession = useStudio((s) => s.directorSession);
  const directorSessionMinimized = useStudio((s) => s.directorSessionMinimized);
  const directorBusy = useStudio((s) => s.directorBusy);
  const directorCommitting = useStudio((s) => s.directorCommitting);
  const sendDirectorMessage = useStudio((s) => s.sendDirectorMessage);
  const updateDirectorPlanTitle = useStudio((s) => s.updateDirectorPlanTitle);
  const commitDirectorPlanAndGenerate = useStudio((s) => s.commitDirectorPlanAndGenerate);

  const [keyword, setKeyword] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [seriesForm, setSeriesForm] = useState<SeriesFormState | null>(null);
  const [episodeModalOpen, setEpisodeModalOpen] = useState(false);
  const [episodeName, setEpisodeName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [composerText, setComposerText] = useState("");
  const [followUpText, setFollowUpText] = useState("");
  const [heroMode, setHeroMode] = useState<"director" | "agent">("director");
  const [planTab, setPlanTab] = useState<"manuscript" | "shots" | "assets">("manuscript");
  const [composerStyleId, setComposerStyleId] = useState<string>("");
  const [composerDelivery, setComposerDelivery] = useState<string>("1920x1080");
  const [composerTargetSeries, setComposerTargetSeries] = useState<string>(NEW_SERIES_VALUE);
  const mdInputRef = useRef<HTMLInputElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  const composerBusy = directorBusy || directorCommitting;

  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [directorSession?.messages.length, directorBusy]);

  const filteredSeries = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return seriesList;
    return seriesList.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.logline.toLowerCase().includes(q) ||
        item.episodes.some((ep) => ep.name.toLowerCase().includes(q)),
    );
  }, [seriesList, keyword]);

  const activeSeries: SeriesWithEpisodes | null = useMemo(() => {
    if (selectedId) {
      const found = filteredSeries.find((s) => s.id === selectedId) ?? seriesList.find((s) => s.id === selectedId);
      if (found) return found;
    }
    return filteredSeries[0] ?? seriesList[0] ?? null;
  }, [selectedId, filteredSeries, seriesList]);

  const selectedStyleObj = useMemo(
    () => globalStyles.find((s) => s.id === composerStyleId) ?? null,
    [globalStyles, composerStyleId],
  );

  function openCreateSeriesModal() {
    setSeriesForm({
      mode: "create",
      name: "",
      logline: "",
      stylePrompt: "",
      deliveryKey: "1920x1080",
    });
  }

  function openEditSeriesModal(target: SeriesWithEpisodes) {
    const key = `${target.defaultDelivery.width}x${target.defaultDelivery.height}`;
    const matchedKey = DELIVERY_PRESETS.some((p) => p.key === key) ? key : "1920x1080";
    setSeriesForm({
      mode: "edit",
      id: target.id,
      name: target.name,
      logline: target.logline,
      stylePrompt: target.stylePrompt,
      deliveryKey: matchedKey,
    });
  }

  async function handleSubmitSeriesForm() {
    if (!seriesForm) return;
    const trimmedName = seriesForm.name.trim();
    if (!trimmedName) return;
    const delivery =
      DELIVERY_PRESETS.find((p) => p.key === seriesForm.deliveryKey)?.spec ?? DELIVERY_PRESETS[0].spec;
    setSubmitting(true);
    try {
      if (seriesForm.mode === "create") {
        const createdId = await createSeries(trimmedName, seriesForm.stylePrompt.trim(), {
          logline: seriesForm.logline.trim(),
          defaultDelivery: delivery,
          openAfterCreate: false,
        });
        if (createdId) setSelectedId(createdId);
      } else if (seriesForm.id) {
        await updateSeriesInfo(seriesForm.id, {
          name: trimmedName,
          logline: seriesForm.logline.trim(),
          stylePrompt: seriesForm.stylePrompt.trim(),
          defaultDelivery: delivery,
        });
      }
      setSeriesForm(null);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateEpisode() {
    if (!activeSeries) return;
    setSubmitting(true);
    try {
      await createEpisode(episodeName.trim() || undefined, activeSeries.id, { openAfterCreate: true });
      setEpisodeName("");
      setEpisodeModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAgentSubmit() {
    const text = composerText.trim();
    if (!text || composerBusy) return;

    setPlanTab("manuscript");
    const ok = await sendDirectorMessage({
      message: text,
      stylePrompt: selectedStyleObj?.description,
      sourceScriptOverride: text,
    });
    if (ok) {
      setComposerText("");
    }
  }

  async function handleFollowUpSend(overrideText?: string) {
    const text = (overrideText ?? followUpText).trim();
    if (!text || composerBusy) return;
    if (!overrideText) setFollowUpText("");
    const ok = await sendDirectorMessage({
      message: text,
      stylePrompt: selectedStyleObj?.description,
    });
    if (!ok && !overrideText) {
      setFollowUpText(text);
    }
  }

  async function handleCommitGenerate() {
    if (!directorSession?.plan || composerBusy) return;
    const delivery =
      DELIVERY_PRESETS.find((p) => p.key === composerDelivery)?.spec ?? DELIVERY_PRESETS[2].spec;
    await commitDirectorPlanAndGenerate({
      targetSeriesId: composerTargetSeries === NEW_SERIES_VALUE ? null : composerTargetSeries,
      stylePrompt: selectedStyleObj?.description ?? "",
      delivery,
    });
  }

  async function handleMdImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!MARKDOWN_EXT_RE.test(file.name)) {
      notify("仅支持 .md / .markdown 文件", "error");
      return;
    }
    const content = (await file.text()).replace(/^\uFEFF/, "").trim();
    if (!content) {
      notify("文件内容为空", "error");
      return;
    }

    setPlanTab("manuscript");
    await sendDirectorMessage({
      message: content,
      displayText: `导入剧本「${file.name}」并拆解分镜`,
      stylePrompt: selectedStyleObj?.description,
      sourceScriptOverride: content,
    });
  }

  const matchedStyleInForm = seriesForm
    ? globalStyles.find((s) => s.description.trim() === seriesForm.stylePrompt.trim()) ?? null
    : null;

  const activePlan = directorSession?.plan ?? null;
  const isChatMode = Boolean(directorSession) && !directorSessionMinimized;
  const planTotalSec = activePlan ? activePlan.shots.reduce((sum, s) => sum + s.durationSec, 0) : 0;
  const planVideoCount = activePlan ? activePlan.shots.filter((s) => s.motionMode !== "ken_burns").length : 0;
  const planKbCount = activePlan ? activePlan.shots.filter((s) => s.motionMode === "ken_burns").length : 0;
  const planAssetCount = activePlan
    ? activePlan.characters.length + activePlan.scenes.length + activePlan.props.length
    : 0;
  const lastUserMessage = directorSession
    ? [...directorSession.messages].reverse().find((m) => m.role === "user")?.content ?? directorSession.sourceScript
    : "";
  const activeDeliveryLabel =
    DELIVERY_PRESETS.find((p) => p.key === composerDelivery)?.label ?? "1080p 横屏";

  const shotSketches = useMemo(
    () => (activePlan ? activePlan.shots.map((shot, idx) => renderShotSketchSvg(shot, idx)) : []),
    [activePlan],
  );

  function buildCurrentManuscriptHtml(): string | null {
    if (!activePlan || !directorSession) return null;
    return buildStoryboardHtmlDocument({
      plan: activePlan,
      deliveryLabel: activeDeliveryLabel,
      styleName: selectedStyleObj?.name,
      sourceScript: directorSession.sourceScript,
      model: directorSession.model,
    });
  }

  function handleExportHtmlManuscript() {
    const html = buildCurrentManuscriptHtml();
    if (!html || !activePlan) return;
    downloadStoryboardHtml(html, activePlan.title);
    notify(`已导出 HTML 分镜手稿「${activePlan.title || "分镜手稿"}.html」`);
  }

  function handlePreviewHtmlManuscript() {
    const html = buildCurrentManuscriptHtml();
    if (!html) return;
    const opened = openStoryboardHtmlPreview(html);
    if (!opened) {
      notify("浏览器拦截了新窗口，请允许弹窗或直接点击导出 HTML", "error");
    }
  }

  const renderTargetControls = (showMdButton: boolean) => (
    <div className="composer-bar-left">
      {showMdButton ? (
        <button
          type="button"
          className="composer-icon-btn"
          title="导入 .md 剧本"
          disabled={composerBusy}
          onClick={() => mdInputRef.current?.click()}
        >
          <FileUp className="size-3.5" />
          <span>.md</span>
        </button>
      ) : null}

      {globalStyles.length > 0 ? (
        <Select
          value={composerStyleId || DEFAULT_STYLE_VALUE}
          onValueChange={(val) => setComposerStyleId(val === DEFAULT_STYLE_VALUE ? "" : val)}
          disabled={directorCommitting}
        >
          <SelectTrigger
            aria-label="选择画风"
            size="sm"
            className="composer-select-trigger h-[30px] w-auto max-w-[160px] border-white/[0.08] bg-white/[0.03] px-2.5 text-xs text-muted-foreground shadow-none hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-foreground"
          >
            <SelectValue placeholder="默认画风" />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value={DEFAULT_STYLE_VALUE} className="text-xs">
              默认画风
            </SelectItem>
            {globalStyles.map((st) => (
              <SelectItem key={st.id} value={st.id} className="text-xs">
                {st.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      <Select value={composerDelivery} onValueChange={setComposerDelivery} disabled={directorCommitting}>
        <SelectTrigger
          aria-label="画幅规格"
          size="sm"
          className="composer-select-trigger h-[30px] w-auto border-white/[0.08] bg-white/[0.03] px-2.5 text-xs text-muted-foreground shadow-none hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-foreground"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          {DELIVERY_PRESETS.map((p) => (
            <SelectItem key={p.key} value={p.key} className="text-xs">
              {p.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={composerTargetSeries} onValueChange={setComposerTargetSeries} disabled={directorCommitting}>
        <SelectTrigger
          aria-label="目标剧目"
          size="sm"
          className="composer-select-trigger h-[30px] w-auto max-w-[160px] border-white/[0.08] bg-white/[0.03] px-2.5 text-xs text-muted-foreground shadow-none hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-foreground"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          <SelectItem value={NEW_SERIES_VALUE} className="text-xs">
            新建剧目
          </SelectItem>
          {seriesList.map((s) => (
            <SelectItem key={s.id} value={s.id} className="text-xs">
              加入 · {s.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  if (isChatMode && directorSession) {
    return (
      <div className="director-split-workspace">
        <input
          ref={mdInputRef}
          type="file"
          accept=".md,.markdown,text/markdown"
          className="hidden"
          onChange={(e) => void handleMdImport(e)}
        />

        {/* 左侧：传统对话区（上面输出，底部固定输入） */}
        <section className="director-chat-column">
          <div ref={chatScrollRef} className="director-chat-feed">
            <div className="director-chat-thread">
              {directorSession.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`chat-turn ${msg.role === "user" ? "is-user" : "is-assistant"} ${msg.isError ? "is-error" : ""}`}
                >
                  {msg.role === "assistant" ? (
                    <div className="chat-avatar" aria-hidden="true">
                      <Sparkles className="size-3.5" />
                    </div>
                  ) : null}

                  <div className="chat-bubble-wrap">
                    <div className="chat-meta">
                      <span>{msg.role === "user" ? "你" : "导演 Agent"}</span>
                      {msg.planSummary ? <span className="chat-summary-pill">{msg.planSummary}</span> : null}
                    </div>
                    <div className="chat-bubble">{msg.content}</div>
                    {msg.isError && !directorBusy ? (
                      <div className="chat-error-actions">
                        <button
                          type="button"
                          className="director-quick-chip"
                          onClick={() => void handleFollowUpSend(lastUserMessage)}
                        >
                          <RotateCcw className="size-3" />
                          <span>重试本次请求</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}

              {directorBusy ? (
                <div className="chat-turn is-assistant is-thinking">
                  <div className="chat-avatar" aria-hidden="true">
                    <Sparkles className="size-3.5" />
                  </div>
                  <div className="chat-bubble-wrap">
                    <div className="chat-meta">
                      <span>导演 Agent</span>
                    </div>
                    <div className="chat-bubble flex items-center gap-2">
                      <Loader2 className="size-3.5 shrink-0 animate-spin text-sky-300" />
                      <span>{activePlan ? "正在按你的意见调整分镜方案..." : "正在拆解剧本、提取角色场景并生成分镜预览..."}</span>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="director-chat-dock">
            {activePlan && !directorBusy ? (
              <div className="director-quick-chips">
                {QUICK_ADJUST_PROMPTS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    className="director-quick-chip"
                    disabled={composerBusy}
                    onClick={() => void handleFollowUpSend(chip.text)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="director-chat-inputbox">
              <textarea
                className="director-followup-input"
                rows={2}
                placeholder={
                  activePlan
                    ? "继续输入调整要求，例如：把第2镜改成近景特写、节奏加快、增加一个反转镜头..."
                    : "输入故事想法、补充说明或直接重试..."
                }
                value={followUpText}
                disabled={composerBusy}
                onChange={(e) => setFollowUpText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleFollowUpSend();
                  }
                }}
              />
              <div className="director-chat-inputbar">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="composer-icon-btn"
                    title="导入 .md 剧本"
                    disabled={composerBusy}
                    onClick={() => mdInputRef.current?.click()}
                  >
                    <FileUp className="size-3.5" />
                    <span>.md</span>
                  </button>
                  <span className="chat-input-hint">Enter 发送 · Shift+Enter 换行</span>
                </div>

                <button
                  type="button"
                  className="director-submit-btn shrink-0"
                  disabled={!followUpText.trim() || composerBusy}
                  onClick={() => void handleFollowUpSend()}
                  title="发送 (Enter)"
                >
                  {directorBusy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* 右侧：实时分镜与资产效果展示区 */}
        <section className="director-preview-column">
          <div className="director-preview-header">
            <div className="director-preview-toprow">
              <div className="director-session-title-wrap">
                <span className="director-session-badge">
                  <Clapperboard className="size-3" />
                  效果预览
                </span>
                {activePlan ? (
                  <input
                    type="text"
                    className="director-plan-title-input"
                    aria-label="剧目或分集标题"
                    value={activePlan.title}
                    disabled={directorCommitting}
                    onChange={(e) => updateDirectorPlanTitle(e.target.value)}
                    placeholder="输入剧名或分集标题"
                  />
                ) : (
                  <span className="director-plan-title-pending">
                    {directorBusy ? "正在生成分镜预览..." : "等待拆镜结果"}
                  </span>
                )}
                {directorSession.model ? (
                  <span className="director-model-chip">{directorSession.model}</span>
                ) : null}
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {activePlan && activePlan.shots.length > 0 ? (
                  <>
                    <button
                      type="button"
                      className="composer-icon-btn"
                      title="在新标签页打开完整 HTML 分镜手稿（支持打印 / 导出 PDF）"
                      onClick={handlePreviewHtmlManuscript}
                    >
                      <ExternalLink className="size-3.5" />
                      <span>预览手稿</span>
                    </button>
                    <button
                      type="button"
                      className="composer-icon-btn"
                      title="下载独立 HTML 分镜手稿文件"
                      onClick={handleExportHtmlManuscript}
                    >
                      <Download className="size-3.5" />
                      <span>导出 HTML</span>
                    </button>
                  </>
                ) : null}

                <button
                  type="button"
                  className="director-commit-btn shrink-0"
                  disabled={!activePlan || activePlan.shots.length === 0 || composerBusy}
                  onClick={() => void handleCommitGenerate()}
                >
                  {directorCommitting ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      <span>正在跳转并自动生成...</span>
                    </>
                  ) : (
                    <>
                      <Zap className="size-3.5" />
                      <span>生成分镜</span>
                      <ArrowRight className="size-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="director-preview-subbar">
              <div className="flex items-center gap-3 flex-wrap">
                {activePlan ? (
                  <>
                    <div className="composer-mode-pill" role="tablist">
                      <button
                        type="button"
                        className={`composer-mode-opt ${planTab === "manuscript" ? "active" : ""}`}
                        onClick={() => setPlanTab("manuscript")}
                      >
                        分镜手稿 ({activePlan.shots.length})
                      </button>
                      <button
                        type="button"
                        className={`composer-mode-opt ${planTab === "shots" ? "active" : ""}`}
                        onClick={() => setPlanTab("shots")}
                      >
                        卡片 ({activePlan.shots.length})
                      </button>
                      <button
                        type="button"
                        className={`composer-mode-opt ${planTab === "assets" ? "active" : ""}`}
                        onClick={() => setPlanTab("assets")}
                      >
                        角色与场景 ({planAssetCount})
                      </button>
                    </div>
                    <div className="director-plan-stats">
                      <span>总计 {planTotalSec}s</span>
                      <span>·</span>
                      <span>AI {planVideoCount}</span>
                      {planKbCount > 0 ? (
                        <>
                          <span>·</span>
                          <span>2.5D {planKbCount}</span>
                        </>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <span className="director-plan-stats">确认无误后点击右上角「生成分镜」，将自动跳转并启动生成</span>
                )}
              </div>

              {renderTargetControls(false)}
            </div>
          </div>

          <div className="director-preview-body">
            {!activePlan ? (
              directorBusy ? (
                <div className="preview-skeleton-grid">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="preview-skeleton-card">
                      <div className="skeleton-banner" />
                      <div className="skeleton-line w-3/4" />
                      <div className="skeleton-line w-full" />
                      <div className="skeleton-line w-2/3" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="director-plan-placeholder">
                  <Sparkles className="size-7 text-muted-foreground" />
                  <p>暂未生成分镜预览</p>
                  <span>请检查左侧对话提示或点击下方重新尝试拆镜</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="mt-2"
                    onClick={() => void handleFollowUpSend(lastUserMessage)}
                  >
                    <RotateCcw className="size-3" />
                    重新尝试拆镜
                  </Button>
                </div>
              )
            ) : planTab === "manuscript" ? (
              <div className="manuscript-sheet">
                <div className="manuscript-sheet-head">
                  <div>
                    <div className="manuscript-kicker">STORYBOARD MANUSCRIPT · 分镜手稿</div>
                    <h2 className="manuscript-title">{activePlan.title || "未命名分镜手稿"}</h2>
                  </div>
                  <div className="manuscript-meta-row">
                    <span>{activePlan.shots.length} 镜 · {planTotalSec}s</span>
                    <span>{activeDeliveryLabel}</span>
                    {selectedStyleObj ? <span>{selectedStyleObj.name}</span> : null}
                  </div>
                </div>

                <div className="manuscript-panels-grid">
                  {activePlan.shots.map((shot, idx) => {
                    const camLabel = shot.cameraMove ? CAMERA_LABEL_MAP.get(shot.cameraMove) ?? shot.cameraMove : "固定";
                    const isKb = shot.motionMode === "ken_burns";
                    return (
                      <article key={`${shot.title}-${idx}`} className="manuscript-panel">
                        <div className="manuscript-panel-head">
                          <div className="manuscript-panel-title">
                            <span className="manuscript-shot-no">SHOT {String(idx + 1).padStart(2, "0")}</span>
                            <h3>{shot.title}</h3>
                          </div>
                          <div className="manuscript-panel-badges">
                            <span className={`manuscript-badge ${isKb ? "is-kb" : "is-ai"}`}>
                              {isKb ? "2.5D" : "AI 视频"}
                            </span>
                            <span className="manuscript-badge">运镜 · {camLabel}</span>
                            <span className="manuscript-badge font-mono">{shot.durationSec}s</span>
                          </div>
                        </div>

                        <div
                          className="manuscript-sketch-canvas"
                          dangerouslySetInnerHTML={{ __html: shotSketches[idx] || "" }}
                        />

                        <div className="manuscript-panel-body">
                          <p className="manuscript-prompt">{shot.prompt}</p>

                          {shot.dialogue ? (
                            <div className="manuscript-dialogue">
                              <span className="manuscript-speaker">
                                {shot.dialogueSpeaker || shot.characters?.[0] || "旁白"}：
                              </span>
                              <span>「{shot.dialogue}」</span>
                            </div>
                          ) : null}

                          {(shot.characters?.length || shot.sceneName || shot.props?.length) ? (
                            <div className="manuscript-tags">
                              {shot.characters?.map((c) => (
                                <span key={`mc-${c}`} className="manuscript-tag">
                                  <User className="size-2.5" />
                                  {c}
                                </span>
                              ))}
                              {shot.sceneName ? (
                                <span className="manuscript-tag">
                                  <MapPin className="size-2.5" />
                                  {shot.sceneName}
                                </span>
                              ) : null}
                              {shot.props?.map((p) => (
                                <span key={`mp-${p}`} className="manuscript-tag">
                                  <Package className="size-2.5" />
                                  {p}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ) : planTab === "shots" ? (
              <div className="preview-shots-grid">
                {activePlan.shots.map((shot, idx) => {
                  const camLabel = shot.cameraMove ? CAMERA_LABEL_MAP.get(shot.cameraMove) ?? shot.cameraMove : null;
                  const isKb = shot.motionMode === "ken_burns";
                  return (
                    <article key={`${shot.title}-${idx}`} className="preview-shot-card">
                      <div className="preview-shot-sketch-wrap">
                        <div
                          className="preview-shot-sketch"
                          dangerouslySetInnerHTML={{ __html: shotSketches[idx] || "" }}
                        />
                        <div className="preview-sketch-overlay-top">
                          <span className="plan-shot-index">#{String(idx + 1).padStart(2, "0")}</span>
                          <div className="plan-shot-badges">
                            <span className={`plan-mode-pill ${isKb ? "is-kb" : "is-ai"}`}>
                              {isKb ? "2.5D" : "AI 视频"}
                            </span>
                            {camLabel ? <span className="plan-meta-pill">{camLabel}</span> : null}
                            <span className="plan-meta-pill font-mono">{shot.durationSec}s</span>
                          </div>
                        </div>
                      </div>

                      <div className="preview-shot-body">
                        <h3 className="preview-shot-title">{shot.title}</h3>
                        <p className="plan-shot-prompt">{shot.prompt}</p>

                        {shot.dialogue ? (
                          <div className="plan-shot-dialogue">
                            <span className="dialogue-speaker">
                              {shot.dialogueSpeaker || shot.characters?.[0] || "旁白"}
                            </span>
                            <span>「{shot.dialogue}」</span>
                          </div>
                        ) : null}

                        {(shot.characters?.length || shot.sceneName || shot.props?.length) ? (
                          <div className="plan-shot-tags">
                            {shot.characters?.map((c) => (
                              <span key={`c-${c}`} className="plan-tag">
                                <User className="size-2.5" />
                                {c}
                              </span>
                            ))}
                            {shot.sceneName ? (
                              <span className="plan-tag">
                                <MapPin className="size-2.5" />
                                {shot.sceneName}
                              </span>
                            ) : null}
                            {shot.props?.map((p) => (
                              <span key={`p-${p}`} className="plan-tag">
                                <Package className="size-2.5" />
                                {p}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="plan-assets-list">
                {activePlan.characters.length > 0 ? (
                  <div className="plan-asset-group">
                    <div className="plan-asset-group-title">
                      <User className="size-3.5" />
                      <span>角色 ({activePlan.characters.length})</span>
                    </div>
                    <div className="plan-assets-grid">
                      {activePlan.characters.map((ch) => (
                        <div key={ch.name} className="plan-asset-item">
                          <div className="plan-asset-item-head">
                            <span className="plan-asset-name">{ch.name}</span>
                            {ch.voiceSuggestion ? (
                              <span className="plan-meta-pill">{ch.voiceSuggestion}</span>
                            ) : null}
                          </div>
                          <p className="plan-asset-desc">{ch.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {activePlan.scenes.length > 0 ? (
                  <div className="plan-asset-group">
                    <div className="plan-asset-group-title">
                      <MapPin className="size-3.5" />
                      <span>场景 ({activePlan.scenes.length})</span>
                    </div>
                    <div className="plan-assets-grid">
                      {activePlan.scenes.map((sc) => (
                        <div key={sc.name} className="plan-asset-item">
                          <div className="plan-asset-item-head">
                            <span className="plan-asset-name">{sc.name}</span>
                            {sc.timeOfDay ? <span className="plan-meta-pill">{sc.timeOfDay}</span> : null}
                          </div>
                          <p className="plan-asset-desc">{sc.description}</p>
                          {(sc.lighting || sc.ambience) ? (
                            <div className="plan-asset-sub">
                              {[sc.lighting, sc.ambience].filter(Boolean).join(" · ")}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {activePlan.props.length > 0 ? (
                  <div className="plan-asset-group">
                    <div className="plan-asset-group-title">
                      <Package className="size-3.5" />
                      <span>道具 ({activePlan.props.length})</span>
                    </div>
                    <div className="plan-assets-grid">
                      {activePlan.props.map((pr) => (
                        <div key={pr.name} className="plan-asset-item">
                          <div className="plan-asset-item-head">
                            <span className="plan-asset-name">{pr.name}</span>
                          </div>
                          <p className="plan-asset-desc">{pr.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {planAssetCount === 0 ? (
                  <div className="director-plan-placeholder">
                    <p>本次方案未额外提取独立资产</p>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <>
      <section className="director-hero">
        <div className="hero-mode-switch" role="tablist" aria-label="创作模式切换">
          <button
            type="button"
            role="tab"
            aria-selected={heroMode === "director"}
            className={`hero-mode-btn ${heroMode === "director" ? "active" : ""}`}
            onClick={() => setHeroMode("director")}
          >
            <Sparkles className="size-3.5" />
            <span>导演策划</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={heroMode === "agent"}
            className={`hero-mode-btn ${heroMode === "agent" ? "active" : ""}`}
            onClick={() => setHeroMode("agent")}
          >
            <Bot className="size-3.5" />
            <span>制片助理 Agent</span>
          </button>
        </div>

        {heroMode === "agent" ? (
          <div className="director-console agent-hero-console">
            <AgentChatPanel variant="embedded" active={heroMode === "agent"} />
          </div>
        ) : (
          <>
            <div className="director-console">
              <input
                ref={mdInputRef}
                type="file"
                accept=".md,.markdown,text/markdown"
                className="hidden"
                onChange={(e) => void handleMdImport(e)}
              />

              <textarea
                className="composer-textarea"
                placeholder="输入故事想法、分场剧本，或导入 .md 文件，导演 Agent 会在此输出分镜方案并支持对话调整（Enter 发送）..."
                value={composerText}
                disabled={composerBusy}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleAgentSubmit();
                  }
                }}
              />

              <div className="composer-bar">
                {renderTargetControls(true)}

                <div className="composer-bar-right">
                  <span className="chat-input-hint">Enter 发送 · Shift+Enter 换行</span>

                  <button
                    type="button"
                    className="director-submit-btn"
                    title="开始拆镜对话 (Enter)"
                    disabled={!composerText.trim() || composerBusy}
                    onClick={() => void handleAgentSubmit()}
                  >
                    {composerBusy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="blueprint-row">
              {DRAMA_BLUEPRINTS.map((bp) => (
                <button
                  key={bp.label}
                  type="button"
                  className="blueprint-chip"
                  onClick={() => setComposerText(bp.text)}
                >
                  <span className="bp-tag">{bp.tag}</span>
                  <span>{bp.label}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="hub-showcase">
        <div className="showcase-bar">
          <div className="series-tabs-row">
            {filteredSeries.map((item) => {
              const isSelected = activeSeries?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`series-filter-tab ${isSelected ? "active" : ""}`}
                  onClick={() => setSelectedId(item.id)}
                >
                  <span>{item.name}</span>
                  <span className="series-tab-count">{item.episodes.length}</span>
                </button>
              );
            })}
          </div>

          <div className="showcase-bar-right">
            <div className="showcase-search">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-8 border-white/10 bg-[#14171d] pl-8 text-xs"
                placeholder="搜索剧目或分集"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>

            {activeSeries ? (
              <>
                <Button type="button" variant="outline" size="xs" onClick={() => openEditSeriesModal(activeSeries)}>
                  <Pencil />
                  编辑剧目
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  onClick={() => {
                    setEpisodeName(`第 ${activeSeries.episodes.length + 1} 集`);
                    setEpisodeModalOpen(true);
                  }}
                >
                  <Plus />
                  新建分集
                </Button>
              </>
            ) : (
              <Button type="button" variant="default" size="xs" onClick={openCreateSeriesModal}>
                <Plus />
                新建剧目
              </Button>
            )}
          </div>
        </div>

        {!activeSeries ? (
          <div className="hub-empty">
            <Film className="size-8 text-muted-foreground" />
            <p>暂无剧目</p>
          </div>
        ) : (
          <div className="episodes-grid">
            {activeSeries.episodes.map((ep, idx) => {
              const exported = ep.masterCount > 0;
              const coverTone = `tone-${(idx % 4) + 1}`;
              return (
                <article key={ep.id} className="episode-card" onClick={() => void openProject(ep.id)}>
                  <div className={`episode-thumb ${!ep.previewImagePath && !ep.previewVideoPath ? coverTone : ""}`}>
                    {ep.previewImagePath ? (
                      <img src={fileUrl(ep.previewImagePath)} alt={ep.name} loading="lazy" />
                    ) : ep.previewVideoPath ? (
                      <video src={fileUrl(ep.previewVideoPath)} muted preload="metadata" />
                    ) : (
                      <div className="episode-thumb-placeholder">
                        <Clapperboard className="size-7" />
                      </div>
                    )}
                    <span className="episode-ep-badge">EP {String(ep.episodeNumber).padStart(2, "0")}</span>
                    {exported ? <span className="episode-status-badge">已导出</span> : null}
                    <span className="episode-enter-hint">进入工作台 →</span>
                  </div>

                  <div className="episode-card-body">
                    <div className="episode-card-title" title={ep.name}>
                      {ep.name}
                    </div>
                    <div className="episode-card-footer">
                      <span>{ep.shotCount} 镜</span>
                      <span>{formatStamp(ep.updatedAt)}</span>
                    </div>
                  </div>
                </article>
              );
            })}

            <button
              type="button"
              className="episode-add-card"
              onClick={() => {
                setEpisodeName(`第 ${activeSeries.episodes.length + 1} 集`);
                setEpisodeModalOpen(true);
              }}
            >
              <Plus className="size-5" />
              <span>新建分集</span>
            </button>
          </div>
        )}
      </section>

      <Dialog open={seriesForm !== null} onOpenChange={(open) => !open && setSeriesForm(null)}>
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[460px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">
              {seriesForm?.mode === "edit" ? "编辑剧目" : "新建剧目"}
            </DialogTitle>
          </DialogHeader>
          {seriesForm ? (
            <div className="space-y-3.5 px-5 py-4">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">名称</Label>
                <Input
                  className="h-9 bg-background text-xs"
                  placeholder="剧目名称"
                  value={seriesForm.name}
                  autoFocus
                  onChange={(e) => setSeriesForm({ ...seriesForm, name: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">简介</Label>
                <Textarea
                  className="bg-background text-xs"
                  rows={2}
                  placeholder="选填"
                  value={seriesForm.logline}
                  onChange={(e) => setSeriesForm({ ...seriesForm, logline: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">导出规格</Label>
                <Select
                  value={seriesForm.deliveryKey}
                  onValueChange={(value) => setSeriesForm({ ...seriesForm, deliveryKey: value })}
                >
                  <SelectTrigger size="sm" className="h-9 w-full bg-background text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {DELIVERY_PRESETS.map((preset) => (
                      <SelectItem key={preset.key} value={preset.key} className="text-xs">
                        {preset.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs text-muted-foreground">画风提示词</Label>
                  {globalStyles.length > 0 ? (
                    <Select
                      value={matchedStyleInForm?.id ?? CUSTOM_STYLE_VALUE}
                      onValueChange={(val) => {
                        if (val === CUSTOM_STYLE_VALUE) return;
                        const found = globalStyles.find((s) => s.id === val);
                        if (found) setSeriesForm({ ...seriesForm, stylePrompt: found.description });
                      }}
                    >
                      <SelectTrigger size="sm" className="h-7 w-[180px] bg-background text-xs">
                        <SelectValue placeholder="选择预设" />
                      </SelectTrigger>
                      <SelectContent position="popper" align="end">
                        <SelectItem value={CUSTOM_STYLE_VALUE} className="text-xs text-muted-foreground">
                          自定义
                        </SelectItem>
                        {globalStyles.map((style) => (
                          <SelectItem key={style.id} value={style.id} className="text-xs">
                            {style.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                </div>
                <Textarea
                  className="bg-background text-xs"
                  rows={3}
                  placeholder="选填"
                  value={seriesForm.stylePrompt}
                  onChange={(e) => setSeriesForm({ ...seriesForm, stylePrompt: e.target.value })}
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" size="sm" onClick={() => setSeriesForm(null)}>
                  取消
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={!seriesForm.name.trim() || submitting}
                  onClick={() => void handleSubmitSeriesForm()}
                >
                  {seriesForm.mode === "edit" ? "保存" : "创建"}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={episodeModalOpen} onOpenChange={setEpisodeModalOpen}>
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[380px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">新建分集</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 px-5 py-4">
            <Input
              className="h-9 bg-background text-xs"
              placeholder="分集标题"
              value={episodeName}
              autoFocus
              onChange={(e) => setEpisodeName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreateEpisode();
              }}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEpisodeModalOpen(false)}>
                取消
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={submitting}
                onClick={() => void handleCreateEpisode()}
              >
                创建
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
