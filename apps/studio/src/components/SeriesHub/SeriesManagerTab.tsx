import { useMemo, useState } from "react";
import { Clapperboard, Film, Pencil, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "../../store";
import type { DeliverySpec, SeriesWithEpisodes } from "../../types";
import { fileUrl, formatStamp } from "../../utils";

const DELIVERY_PRESETS: { key: string; label: string; spec: DeliverySpec }[] = [
  { key: "854x480", label: "480p 横屏极速试拍 (854×480 · 30fps)", spec: { width: 854, height: 480, fps: 30 } },
  { key: "480x854", label: "480p 竖屏极速试拍 (480×854 · 30fps)", spec: { width: 480, height: 854, fps: 30 } },
  { key: "1920x1080", label: "1080p 横屏 (1920×1080 · 30fps)", spec: { width: 1920, height: 1080, fps: 30 } },
  { key: "1080x1920", label: "1080p 竖屏 (1080×1920 · 30fps)", spec: { width: 1080, height: 1920, fps: 30 } },
  { key: "1280x720", label: "720p 横屏快拍 (1280×720 · 30fps)", spec: { width: 1280, height: 720, fps: 30 } },
  { key: "720x1280", label: "720p 竖屏快拍 (720×1280 · 30fps)", spec: { width: 720, height: 1280, fps: 30 } },
  { key: "1080x1080", label: "1:1 方形 (1080×1080 · 30fps)", spec: { width: 1080, height: 1080, fps: 30 } },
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

function formatDeliveryLabel(spec: DeliverySpec): string {
  return `${spec.width}×${spec.height} · ${spec.fps}fps`;
}

export function SeriesManagerTab() {
  const seriesList = useStudio((s) => s.seriesList);
  const globalStyles = useStudio((s) => s.globalStyles);
  const openProject = useStudio((s) => s.openProject);
  const createSeries = useStudio((s) => s.createSeries);
  const updateSeriesInfo = useStudio((s) => s.updateSeriesInfo);
  const createEpisode = useStudio((s) => s.createEpisode);

  const [keyword, setKeyword] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [seriesForm, setSeriesForm] = useState<SeriesFormState | null>(null);
  const [episodeModalOpen, setEpisodeModalOpen] = useState(false);
  const [episodeName, setEpisodeName] = useState("");
  const [submitting, setSubmitting] = useState(false);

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

  const matchedStyleInForm = seriesForm
    ? globalStyles.find((s) => s.description.trim() === seriesForm.stylePrompt.trim()) ?? null
    : null;

  return (
    <div className="series-split">
      <aside className="series-sidebar">
        <div className="sidebar-toolbar">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-8 bg-background pl-8 text-xs"
              placeholder="搜索剧目或分集名称"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          <Button type="button" variant="default" size="sm" onClick={openCreateSeriesModal}>
            <Plus />
            新建剧目
          </Button>
        </div>

        <div className="series-list-scroll">
          {filteredSeries.length === 0 ? (
            <div className="hub-empty">
              <p>暂无匹配的剧目</p>
              <span>点击上方「新建剧目」开始创建连载作品。</span>
            </div>
          ) : (
            filteredSeries.map((item) => {
              const isSelected = activeSeries?.id === item.id;
              const exportedCount = item.episodes.filter((ep) => ep.masterCount > 0).length;
              return (
                <div
                  key={item.id}
                  className={`series-card ${isSelected ? "active" : ""}`}
                  onClick={() => setSelectedId(item.id)}
                >
                  <div className="series-card-top">
                    <span className="series-card-name">{item.name}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="编辑剧目信息"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditSeriesModal(item);
                      }}
                    >
                      <Pencil />
                    </Button>
                  </div>
                  <div className="series-card-logline">{item.logline || "尚未填写剧目简介"}</div>
                  <div className="series-card-meta">
                    <div className="series-meta-badges">
                      <span className="meta-pill">{item.episodes.length} 集</span>
                      {exportedCount > 0 ? <span className="meta-pill ok">已导出 {exportedCount} 集</span> : null}
                    </div>
                    <span>{formatStamp(item.updatedAt)}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      <section className="series-detail">
        {!activeSeries ? (
          <div className="hub-empty">
            <Film className="size-8 text-muted-foreground" />
            <p>还没有任何剧目</p>
            <span>新建剧目后即可统一管理分集、共享资产与画风设定。</span>
            <Button type="button" variant="default" size="sm" onClick={openCreateSeriesModal}>
              <Plus />
              新建第一部剧目
            </Button>
          </div>
        ) : (
          <>
            <div className="series-detail-banner">
              <div className="series-detail-info">
                <div className="flex flex-wrap items-center gap-2">
                  <h2>{activeSeries.name}</h2>
                  <span className="meta-pill accent">{formatDeliveryLabel(activeSeries.defaultDelivery)}</span>
                  <span className="meta-pill">共 {activeSeries.episodes.length} 集</span>
                </div>
                <p className="series-detail-logline">
                  {activeSeries.logline || "暂无剧目简介，可在右上角点击「编辑剧目」补充故事梗概与全局风格。"}
                </p>
                {activeSeries.stylePrompt ? (
                  <div className="series-detail-style">
                    <strong className="mr-1.5 text-foreground">默认画风：</strong>
                    {activeSeries.stylePrompt}
                  </div>
                ) : null}
              </div>

              <div className="series-detail-actions">
                <Button type="button" variant="outline" size="sm" onClick={() => openEditSeriesModal(activeSeries)}>
                  <Pencil />
                  编辑剧目
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={() => {
                    setEpisodeName(`第 ${activeSeries.episodes.length + 1} 集`);
                    setEpisodeModalOpen(true);
                  }}
                >
                  <Plus />
                  新建分集
                </Button>
              </div>
            </div>

            <div className="episodes-section-head">
              <h3>分集列表 ({activeSeries.episodes.length})</h3>
              <span className="text-xs text-muted-foreground">点击任意分集卡片即可进入创作工作台</span>
            </div>

            {activeSeries.episodes.length === 0 ? (
              <div className="hub-empty">
                <p>当前剧目下还没有分集</p>
                <span>点击上方「新建分集」创建第 1 集工作区。</span>
              </div>
            ) : (
              <div className="episodes-grid">
                {activeSeries.episodes.map((ep) => {
                  const exported = ep.masterCount > 0;
                  return (
                    <article
                      key={ep.id}
                      className="episode-card"
                      onClick={() => void openProject(ep.id)}
                    >
                      <div className="episode-thumb">
                        {ep.previewImagePath ? (
                          <img src={fileUrl(ep.previewImagePath)} alt={ep.name} loading="lazy" />
                        ) : ep.previewVideoPath ? (
                          <video src={fileUrl(ep.previewVideoPath)} muted preload="metadata" />
                        ) : (
                          <div className="episode-thumb-placeholder">
                            <Clapperboard className="size-6" />
                            <span>暂无画面预览</span>
                          </div>
                        )}
                        <span className="episode-ep-badge">EP{ep.episodeNumber}</span>
                        <span className={`episode-status-badge ${exported ? "exported" : ""}`}>
                          {exported ? `已导出 ${ep.masterCount} 版` : "未导出"}
                        </span>
                      </div>

                      <div className="episode-card-body">
                        <div className="episode-card-title" title={ep.name}>
                          {ep.name}
                        </div>
                        <div className="episode-card-footer">
                          <span>{ep.shotCount} 个分镜</span>
                          <span>更新于 {formatStamp(ep.updatedAt)}</span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>

      <Dialog open={seriesForm !== null} onOpenChange={(open) => !open && setSeriesForm(null)}>
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-[520px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">
              {seriesForm?.mode === "edit" ? "编辑剧目信息" : "新建连载剧目"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {seriesForm?.mode === "edit"
                ? "修改剧目名称、简介、默认画风与导出规格，设置将跨分集生效。"
                : "创建新的连载剧目并自动初始化第 1 集工作区。"}
            </DialogDescription>
          </DialogHeader>
          {seriesForm ? (
            <div className="space-y-3.5 px-5 py-4">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">剧目名称</Label>
                <Input
                  className="h-9 bg-background text-xs"
                  placeholder="输入剧目名称（如：雨夜七号站台）"
                  value={seriesForm.name}
                  autoFocus
                  onChange={(e) => setSeriesForm({ ...seriesForm, name: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">剧目简介</Label>
                <Textarea
                  className="bg-background text-xs"
                  rows={2}
                  placeholder="简要概括核心设定、主角冲突与故事走向"
                  value={seriesForm.logline}
                  onChange={(e) => setSeriesForm({ ...seriesForm, logline: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">默认导出规格</Label>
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
                  <Label className="text-xs text-muted-foreground">剧目风格提示词</Label>
                  {globalStyles.length > 0 ? (
                    <Select
                      value={matchedStyleInForm?.id ?? CUSTOM_STYLE_VALUE}
                      onValueChange={(val) => {
                        if (val === CUSTOM_STYLE_VALUE) return;
                        const found = globalStyles.find((s) => s.id === val);
                        if (found) setSeriesForm({ ...seriesForm, stylePrompt: found.description });
                      }}
                    >
                      <SelectTrigger size="sm" className="h-7 w-[210px] bg-background text-xs">
                        <SelectValue placeholder="从风格库选用" />
                      </SelectTrigger>
                      <SelectContent position="popper" align="end">
                        <SelectItem value={CUSTOM_STYLE_VALUE} className="text-xs text-muted-foreground">
                          自定义风格提示词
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
                  rows={4}
                  placeholder="可直接从上方风格库选用，或手动输入本剧专属画风约束"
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
                  {seriesForm.mode === "edit" ? "保存修改" : "确认创建"}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={episodeModalOpen} onOpenChange={setEpisodeModalOpen}>
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-[400px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">新建分集</DialogTitle>
            <DialogDescription className="text-xs">
              在「{activeSeries?.name}」下新增一集，自动继承剧目画风、默认规格与共享资产。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5 px-5 py-4">
            <Input
              className="h-9 bg-background text-xs"
              placeholder="输入分集标题（如：第 2 集）"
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
                创建并进入工作台
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
