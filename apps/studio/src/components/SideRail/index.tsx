import { useState } from "react";
import {
  Bot,
  Clapperboard,
  FileText,
  Film,
  Layers,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Scissors,
  Settings,
  Sparkles,
  UserRound,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useStudio } from "../../store";
import type { HubTab, WorkspaceTab } from "../../types";
import { BrandMark } from "../BrandMark";
import "./index.less";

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
  const setSettingsOpen = useStudio((s) => s.setSettingsOpen);
  const setLoginOpen = useStudio((s) => s.setLoginOpen);
  const setAgentOpen = useStudio((s) => s.setAgentOpen);

  const [collapsed, setCollapsed] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [seriesName, setSeriesName] = useState("");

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

  async function handleCreateSeries() {
    const trimmed = seriesName.trim();
    if (!trimmed) return;
    await createSeries(trimmed);
    setSeriesName("");
    setCreateOpen(false);
  }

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
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
              <div className="rail-series-list">
                {seriesList.length === 0 ? (
                  <span className="rail-empty">暂无剧目</span>
                ) : (
                  seriesList.map((item) => {
                    const isCurrent = route === "workspace" && bundle?.series.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`rail-series-item ${isCurrent ? "active" : ""}`}
                        onClick={() => {
                          if (item.episodes[0]) void openProject(item.episodes[0].id);
                          else void enterHub("series");
                        }}
                      >
                        <Film className="size-3.5 shrink-0 opacity-60" />
                        <span className="truncate">{item.name}</span>
                        <span className="rail-series-ep">{item.episodes.length}</span>
                      </button>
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

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="flex max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[380px]">
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="text-[15px]">新建剧目</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 px-5 py-4">
            <Input
              className="h-9 bg-background text-xs"
              placeholder="剧目名称"
              value={seriesName}
              autoFocus
              onChange={(e) => setSeriesName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreateSeries();
              }}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
                取消
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={!seriesName.trim()}
                onClick={() => void handleCreateSeries()}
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
