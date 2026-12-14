import { useState } from "react";
import { Download, ListChecks, Plus, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useStudio } from "../../store";
import type { WorkspaceTab } from "../../types";
import "./index.less";

const VIEW_TABS: { id: WorkspaceTab; label: string }[] = [
  { id: "prep", label: "剧本与资产" },
  { id: "storyboard", label: "分镜" },
  { id: "timeline", label: "时间线" },
];

export function TopBar() {
  const route = useStudio((s) => s.route);
  const health = useStudio((s) => s.health);
  const seriesList = useStudio((s) => s.seriesList);
  const bundle = useStudio((s) => s.bundle);
  const activeView = useStudio((s) => s.activeView);
  const saveLabel = useStudio((s) => s.saveLabel);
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

  if (route !== "workspace") return null;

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
        <div className="project-switcher">
          <Select
            value={currentSeries?.id || ""}
            onValueChange={(value) => {
              const target = seriesList.find((s) => s.id === value);
              if (target?.episodes[0]) void openProject(target.episodes[0].id);
            }}
          >
            <SelectTrigger
              aria-label="切换剧目"
              size="sm"
              className="h-7 w-auto max-w-[168px] border-white/[0.08] bg-white/[0.04] px-2.5 text-xs text-foreground shadow-none hover:border-white/[0.16] hover:bg-white/[0.08]"
            >
              <SelectValue placeholder="选择剧目" />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              {seriesList.map((s) => (
                <SelectItem key={s.id} value={s.id} className="text-xs">
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <span className="crumb-sep">/</span>

          <Select
            value={bundle?.project.id || ""}
            onValueChange={(value) => void openProject(value)}
          >
            <SelectTrigger
              aria-label="切换分集"
              size="sm"
              className="h-7 w-auto max-w-[180px] border-white/[0.08] bg-white/[0.04] px-2.5 text-xs text-foreground shadow-none hover:border-white/[0.16] hover:bg-white/[0.08]"
            >
              <SelectValue placeholder="选择分集" />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              {episodes.map((ep) => (
                <SelectItem key={ep.id} value={ep.id} className="text-xs">
                  EP{ep.episodeNumber} · {ep.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="create-anchor">
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              title="新建或历史"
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
                  新建分集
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
                  新建剧目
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
                  草稿历史 ({bundle?.history.length ?? 0})
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <nav className="workspace-segmented" aria-label="工作区">
        {VIEW_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={activeView === tab.id ? "seg-btn active" : "seg-btn"}
            onClick={() => setActiveView(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div className="topbar-right">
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
          导出
        </Button>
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
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[380px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">
              {creatingMode === "series" ? "新建剧目" : "新建分集"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 px-5 py-4">
            <Input
              className="h-9 bg-background text-xs"
              placeholder={creatingMode === "series" ? "剧目名称" : "分集标题"}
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
                创建
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </header>
  );
}
