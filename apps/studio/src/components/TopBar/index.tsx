import { useState } from "react";
import { ArrowLeft, Download, LayoutGrid, ListChecks, Plus, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useStudio } from "../../store";
import type { WorkspaceTab } from "../../types";
import { BrandMark } from "../BrandMark";
import "./index.less";

const VIEW_TABS: { id: WorkspaceTab; label: string }[] = [
  { id: "prep", label: "剧本与资产" },
  { id: "storyboard", label: "分镜制作" },
  { id: "timeline", label: "时间线剪辑" },
];

export function TopBar() {
  const route = useStudio((s) => s.route);
  const health = useStudio((s) => s.health);
  const seriesList = useStudio((s) => s.seriesList);
  const bundle = useStudio((s) => s.bundle);
  const activeView = useStudio((s) => s.activeView);
  const saveLabel = useStudio((s) => s.saveLabel);
  const enterHub = useStudio((s) => s.enterHub);
  const openProject = useStudio((s) => s.openProject);
  const createSeries = useStudio((s) => s.createSeries);
  const createEpisode = useStudio((s) => s.createEpisode);
  const setActiveView = useStudio((s) => s.setActiveView);
  const setSettingsOpen = useStudio((s) => s.setSettingsOpen);
  const setJobsOpen = useStudio((s) => s.setJobsOpen);
  const setHistoryOpen = useStudio((s) => s.setHistoryOpen);
  const renderMaster = useStudio((s) => s.renderMaster);

  const [menuOpen, setMenuOpen] = useState(false);
  const [creatingMode, setCreatingMode] = useState<"series" | "episode" | null>(null);
  const [newName, setNewName] = useState("");

  const activeJobs = (bundle?.jobs ?? []).filter((job) =>
    ["queued", "running", "polling", "awaiting_callback", "retry"].includes(job.state),
  ).length;
  const configuredCount = (health?.providers ?? []).filter((p) => p.configured).length;
  const currentSeries = bundle?.series ?? null;
  const episodes = bundle?.episodes ?? [];

  async function submitCreate() {
    const trimmed = newName.trim();
    if (!trimmed) return;
    if (creatingMode === "series") await createSeries(trimmed);
    else if (creatingMode === "episode") await createEpisode(trimmed);
    setNewName("");
    setCreatingMode(null);
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="brand-lockup brand-lockup-btn"
          title="返回我的剧集首页"
          onClick={() => void enterHub("series")}
        >
          <BrandMark />
          <span className="brand-name">SayAi</span>
        </button>

        {route === "workspace" ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => void enterHub("series")}
            >
              <ArrowLeft className="size-3.5" />
              我的剧集
            </Button>

            <div className="project-switcher">
              <select
                aria-label="切换剧目"
                className="select-minimal"
                value={currentSeries?.id || ""}
                onChange={(event) => {
                  const target = seriesList.find((s) => s.id === event.target.value);
                  if (target?.episodes[0]) void openProject(target.episodes[0].id);
                }}
              >
                {seriesList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              <span className="crumb-sep">/</span>

              <select
                aria-label="切换分集"
                className="select-minimal"
                value={bundle?.project.id || ""}
                onChange={(event) => void openProject(event.target.value)}
              >
                {episodes.map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    EP{ep.episodeNumber} · {ep.name}
                  </option>
                ))}
              </select>

              <div className="create-anchor">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  title="新建剧目或分集"
                  onClick={() => setMenuOpen((v) => !v)}
                >
                  <Plus />
                </Button>
                {menuOpen ? (
                  <div className="popover-menu" onMouseLeave={() => setMenuOpen(false)}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="justify-start"
                      onClick={() => {
                        setMenuOpen(false);
                        setCreatingMode("episode");
                      }}
                    >
                      新建分集（当前剧目）
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="justify-start"
                      onClick={() => {
                        setMenuOpen(false);
                        setCreatingMode("series");
                      }}
                    >
                      新建连载剧目
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="justify-start"
                      onClick={() => {
                        setMenuOpen(false);
                        setHistoryOpen(true);
                      }}
                    >
                      查看草稿历史 ({bundle?.history.length ?? 0})
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          </>
        ) : (
          <span className="hub-topbar-crumb">
            <LayoutGrid className="size-3.5" />
            剧集与资源管理大厅
          </span>
        )}
      </div>

      {route === "workspace" ? (
        <nav className="workspace-segmented" aria-label="工作区阶段">
          {VIEW_TABS.map((tab) => (
            <Button
              key={tab.id}
              type="button"
              size="xs"
              variant={activeView === tab.id ? "secondary" : "ghost"}
              className={activeView === tab.id ? "seg-btn active" : "seg-btn"}
              onClick={() => setActiveView(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
        </nav>
      ) : (
        <div />
      )}

      <div className="topbar-right">
        {route === "workspace" ? (
          <>
            {saveLabel ? <span className="save-hint">{saveLabel}</span> : null}

            <Button type="button" variant="outline" size="sm" onClick={() => setJobsOpen(true)}>
              <ListChecks />
              任务
              {activeJobs > 0 ? <span className="badge-accent">{activeJobs}</span> : null}
            </Button>

            <Button type="button" variant="outline" size="sm" onClick={() => setSettingsOpen(true)}>
              <Settings />
              设置
              <span className={configuredCount > 0 ? "dot dot-ok" : "dot dot-warn"} />
            </Button>

            <Button type="button" variant="default" size="sm" onClick={() => void renderMaster()}>
              <Download />
              导出母版
            </Button>
          </>
        ) : (
          <>
            {bundle ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void openProject(bundle.project.id)}
              >
                继续编辑：{bundle.series.name} · EP{bundle.project.episodeNumber}
              </Button>
            ) : null}

            <Button type="button" variant="outline" size="sm" onClick={() => setSettingsOpen(true)}>
              <Settings />
              设置
              <span className={configuredCount > 0 ? "dot dot-ok" : "dot dot-warn"} />
            </Button>
          </>
        )}
      </div>

      <Dialog
        open={creatingMode !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setCreatingMode(null);
            setNewName("");
          }
        }}
      >
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-[400px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">
              {creatingMode === "series" ? "新建连载剧目" : "新建分集"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {creatingMode === "series"
                ? "创建新的连载剧目并自动初始化第 1 集工作区。"
                : "在当前剧目下新增一集，共享角色、场景与道具资产。"}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5 px-5 py-4">
            <Input
              className="h-9 bg-background text-xs"
              placeholder={creatingMode === "series" ? "输入剧目名称（如：雨夜七号站台）" : "输入分集标题（如：第 2 集）"}
              value={newName}
              autoFocus
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submitCreate();
              }}
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setCreatingMode(null);
                  setNewName("");
                }}
              >
                取消
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={!newName.trim()}
                onClick={() => void submitCreate()}
              >
                确认创建
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </header>
  );
}
