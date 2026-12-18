import { useMemo, useState } from "react";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  FileText,
  Film,
  Layers,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Scissors,
  Search,
  Settings,
  Sparkles,
  UserRound,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "../../store";
import type { DeliverySpec, HubTab, SeriesWithEpisodes, WorkspaceTab } from "../../types";
import { BrandMark } from "../BrandMark";
import "./index.less";

const DELIVERY_PRESETS: { key: string; label: string; spec: DeliverySpec }[] = [
  { key: "854x480", label: "480p 横屏", spec: { width: 854, height: 480, fps: 30 } },
  { key: "480x854", label: "480p 竖屏", spec: { width: 480, height: 854, fps: 30 } },
  { key: "1920x1080", label: "1080p 横屏", spec: { width: 1920, height: 1080, fps: 30 } },
  { key: "1080x1920", label: "1080p 竖屏", spec: { width: 1080, height: 1920, fps: 30 } },
  { key: "1280x720", label: "720p 横屏", spec: { width: 1280, height: 720, fps: 30 } },
  { key: "720x1280", label: "720p 竖屏", spec: { width: 720, height: 1280, fps: 30 } },
  { key: "1080x1080", label: "1:1 方形", spec: { width: 1080, height: 1080, fps: 30 } },
];

const CUSTOM_STYLE_VALUE = "__custom__";

type SeriesFormState = {
  mode: "create" | "edit";
  id?: string;
  name: string;
  logline: string;
  stylePrompt: string;
  deliveryKey: string;
};

export function SideRail() {
  const route = useStudio((s) => s.route);
  const hubTab = useStudio((s) => s.hubTab);
  const activeView = useStudio((s) => s.activeView);
  const seriesList = useStudio((s) => s.seriesList);
  const bundle = useStudio((s) => s.bundle);
  const health = useStudio((s) => s.health);
  const globalStyles = useStudio((s) => s.globalStyles);
  const promptPresets = useStudio((s) => s.promptPresets);
  const cameraPresets = useStudio((s) => s.cameraPresets);
  const enterHub = useStudio((s) => s.enterHub);
  const setActiveView = useStudio((s) => s.setActiveView);
  const openProject = useStudio((s) => s.openProject);
  const createSeries = useStudio((s) => s.createSeries);
  const updateSeriesInfo = useStudio((s) => s.updateSeriesInfo);
  const createEpisode = useStudio((s) => s.createEpisode);
  const setSettingsOpen = useStudio((s) => s.setSettingsOpen);
  const setLoginOpen = useStudio((s) => s.setLoginOpen);
  const setAgentOpen = useStudio((s) => s.setAgentOpen);

  const [collapsed, setCollapsed] = useState(false);
  const [seriesKeyword, setSeriesKeyword] = useState("");
  const [expandedSeries, setExpandedSeries] = useState<Record<string, boolean>>({});
  const [seriesForm, setSeriesForm] = useState<SeriesFormState | null>(null);
  const [episodeTargetSeries, setEpisodeTargetSeries] = useState<SeriesWithEpisodes | null>(null);
  const [episodeName, setEpisodeName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const configuredCount = (health?.providers ?? []).filter((p) => p.configured).length;

  const hubItems: { id: HubTab; label: string; count?: number; icon: typeof Sparkles }[] = [
    { id: "series", label: "创作", icon: Sparkles },
    { id: "styles", label: "风格库", count: globalStyles.length, icon: Palette },
    { id: "prompts", label: "提示词", count: promptPresets.length, icon: FileText },
    { id: "cameras", label: "运镜库", count: cameraPresets.length, icon: Video },
  ];

  const workspaceItems: { id: WorkspaceTab; label: string; icon: typeof Layers }[] = [
    { id: "prep", label: "剧本与资产", icon: Layers },
    { id: "storyboard", label: "分镜制作", icon: Clapperboard },
    { id: "timeline", label: "时间线", icon: Scissors },
  ];

  const trimmedKeyword = seriesKeyword.trim().toLowerCase();

  const filteredSeries = useMemo(() => {
    if (!trimmedKeyword) return seriesList;
    return seriesList.filter(
      (item) =>
        item.name.toLowerCase().includes(trimmedKeyword) ||
        item.logline.toLowerCase().includes(trimmedKeyword) ||
        item.episodes.some((ep) => ep.name.toLowerCase().includes(trimmedKeyword)),
    );
  }, [seriesList, trimmedKeyword]);

  const defaultExpandedId = bundle?.series.id ?? seriesList[0]?.id ?? null;

  function isSeriesExpanded(id: string): boolean {
    if (trimmedKeyword) return true;
    if (id in expandedSeries) return expandedSeries[id];
    return id === defaultExpandedId;
  }

  function toggleSeriesExpand(id: string) {
    setExpandedSeries((prev) => ({
      ...prev,
      [id]: !isSeriesExpanded(id),
    }));
  }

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

  function openCreateEpisodeModal(target: SeriesWithEpisodes) {
    setEpisodeTargetSeries(target);
    setEpisodeName(`第 ${target.episodes.length + 1} 集`);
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
        if (createdId) {
          setExpandedSeries((prev) => ({ ...prev, [createdId]: true }));
        }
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
    if (!episodeTargetSeries) return;
    setSubmitting(true);
    try {
      await createEpisode(episodeName.trim() || undefined, episodeTargetSeries.id, { openAfterCreate: true });
      setExpandedSeries((prev) => ({ ...prev, [episodeTargetSeries.id]: true }));
      setEpisodeName("");
      setEpisodeTargetSeries(null);
    } finally {
      setSubmitting(false);
    }
  }

  const matchedStyleInForm = seriesForm
    ? globalStyles.find((s) => s.description.trim() === seriesForm.stylePrompt.trim()) ?? null
    : null;

  return (
    <aside className={`side-rail ${collapsed ? "is-collapsed" : ""}`}>
      <div className="rail-head">
        <button
          type="button"
          className="rail-brand"
          title="SayAi"
          onClick={() => void enterHub("series")}
        >
          <BrandMark />
          {!collapsed ? <span className="rail-brand-text">SayAi</span> : null}
        </button>

        <button
          type="button"
          className="rail-collapse-btn"
          title={collapsed ? "展开侧边栏" : "收起侧边栏"}
          onClick={() => setCollapsed((v) => !v)}
        >
          {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
        </button>
      </div>

      <div className="rail-scroll">
        <nav className="rail-group" aria-label="主导航">
          {hubItems.map((item) => {
            const Icon = item.icon;
            const active = route === "hub" && hubTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`rail-nav-btn ${active ? "active" : ""}`}
                title={collapsed ? item.label : undefined}
                onClick={() => void enterHub(item.id)}
              >
                <Icon className="rail-nav-icon" />
                {!collapsed ? (
                  <>
                    <span className="rail-nav-label">{item.label}</span>
                    {typeof item.count === "number" ? (
                      <span className="rail-nav-count">{item.count}</span>
                    ) : null}
                  </>
                ) : null}
              </button>
            );
          })}
        </nav>

        {bundle ? (
          <>
            <div className="rail-divider" />
            <div className="rail-group">
              {!collapsed ? <div className="rail-section-title">工作台</div> : null}
              {workspaceItems.map((item) => {
                const Icon = item.icon;
                const active = route === "workspace" && activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`rail-nav-btn ${active ? "active" : ""}`}
                    title={collapsed ? item.label : undefined}
                    onClick={() => {
                      if (route !== "workspace") {
                        void openProject(bundle.project.id).then(() => setActiveView(item.id));
                      } else {
                        setActiveView(item.id);
                      }
                    }}
                  >
                    <Icon className="rail-nav-icon" />
                    {!collapsed ? <span className="rail-nav-label">{item.label}</span> : null}
                  </button>
                );
              })}
            </div>
          </>
        ) : null}

        {!collapsed ? (
          <>
            <div className="rail-divider" />
            <div className="rail-series-section">
              <div className="rail-section-head">
                <span className="rail-section-title">剧目</span>
                <button
                  type="button"
                  className="rail-mini-add"
                  title="新建剧目"
                  onClick={openCreateSeriesModal}
                >
                  <Plus className="size-3.5" />
                </button>
              </div>

              {seriesList.length > 0 ? (
                <div className="rail-series-search">
                  <Search className="rail-search-icon" />
                  <input
                    type="text"
                    className="rail-search-input"
                    placeholder="搜索剧目或分集"
                    value={seriesKeyword}
                    onChange={(e) => setSeriesKeyword(e.target.value)}
                  />
                </div>
              ) : null}

              <div className="rail-series-list">
                {filteredSeries.length === 0 ? (
                  <span className="rail-empty">
                    {seriesList.length === 0 ? "暂无剧目" : "未找到匹配的剧目或分集"}
                  </span>
                ) : (
                  filteredSeries.map((item) => {
                    const isCurrentSeries = route === "workspace" && bundle?.series.id === item.id;
                    const expanded = isSeriesExpanded(item.id);
                    const seriesMatchesKeyword =
                      !trimmedKeyword ||
                      item.name.toLowerCase().includes(trimmedKeyword) ||
                      item.logline.toLowerCase().includes(trimmedKeyword);
                    const visibleEpisodes = seriesMatchesKeyword
                      ? item.episodes
                      : item.episodes.filter((ep) => ep.name.toLowerCase().includes(trimmedKeyword));

                    return (
                      <div key={item.id} className="rail-series-group">
                        <div className={`rail-series-row ${isCurrentSeries ? "active" : ""}`}>
                          <button
                            type="button"
                            className="rail-series-toggle"
                            title={item.name}
                            onClick={() => toggleSeriesExpand(item.id)}
                          >
                            {expanded ? (
                              <ChevronDown className="size-3.5 shrink-0 opacity-65" />
                            ) : (
                              <ChevronRight className="size-3.5 shrink-0 opacity-65" />
                            )}
                            <Film className="size-3.5 shrink-0 opacity-60" />
                            <span className="truncate">{item.name}</span>
                            <span className="rail-series-ep">{item.episodes.length}</span>
                          </button>

                          <div className="rail-series-actions">
                            <button
                              type="button"
                              className="rail-series-act-btn"
                              title="编辑剧目"
                              onClick={() => openEditSeriesModal(item)}
                            >
                              <Pencil className="size-3" />
                            </button>
                            <button
                              type="button"
                              className="rail-series-act-btn"
                              title="新建分集"
                              onClick={() => openCreateEpisodeModal(item)}
                            >
                              <Plus className="size-3" />
                            </button>
                          </div>
                        </div>

                        {expanded ? (
                          <div className="rail-episodes-list">
                            {visibleEpisodes.length === 0 ? (
                              <span className="rail-episodes-empty">暂无分集</span>
                            ) : (
                              visibleEpisodes.map((ep) => {
                                const isCurrentEp = route === "workspace" && bundle?.project.id === ep.id;
                                return (
                                  <button
                                    key={ep.id}
                                    type="button"
                                    className={`rail-episode-item ${isCurrentEp ? "active" : ""}`}
                                    title={`${ep.name}（${ep.shotCount} 镜）`}
                                    onClick={() => void openProject(ep.id)}
                                  >
                                    <span className="rail-episode-num">
                                      EP{String(ep.episodeNumber).padStart(2, "0")}
                                    </span>
                                    <span className="rail-episode-name">{ep.name}</span>
                                    <span className="rail-episode-shots">{ep.shotCount}镜</span>
                                  </button>
                                );
                              })
                            )}
                            <button
                              type="button"
                              className="rail-episode-add"
                              onClick={() => openCreateEpisodeModal(item)}
                            >
                              <Plus className="size-3" />
                              <span>新建分集</span>
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        ) : null}
      </div>

      <div className="rail-foot">
        <button
          type="button"
          className="rail-nav-btn"
          title={collapsed ? "制片助理" : undefined}
          onClick={() => setAgentOpen(true)}
        >
          <Bot className="rail-nav-icon" />
          {!collapsed ? <span className="rail-nav-label">制片助理</span> : null}
        </button>

        <button
          type="button"
          className="rail-nav-btn"
          title={collapsed ? "设置" : undefined}
          onClick={() => setSettingsOpen(true)}
        >
          <Settings className="rail-nav-icon" />
          {!collapsed ? (
            <>
              <span className="rail-nav-label">设置</span>
              <span className={configuredCount > 0 ? "dot dot-ok" : "dot dot-warn"} />
            </>
          ) : null}
        </button>

        <button
          type="button"
          className="rail-nav-btn"
          title={collapsed ? "登录" : undefined}
          onClick={() => setLoginOpen(true)}
        >
          <UserRound className="rail-nav-icon" />
          {!collapsed ? <span className="rail-nav-label">登录账号</span> : null}
        </button>
      </div>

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
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleSubmitSeriesForm();
                  }}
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

      <Dialog
        open={episodeTargetSeries !== null}
        onOpenChange={(open) => {
          if (!open) setEpisodeTargetSeries(null);
        }}
      >
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[380px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">
              新建分集{episodeTargetSeries ? ` · ${episodeTargetSeries.name}` : ""}
            </DialogTitle>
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
              <Button type="button" variant="outline" size="sm" onClick={() => setEpisodeTargetSeries(null)}>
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
    </aside>
  );
}
