import { FileText, Film, Palette, Video } from "lucide-react";
import { useStudio } from "../../store";
import type { HubTab } from "../../types";
import { CameraLibraryTab } from "./CameraLibraryTab";
import { PromptLibraryTab } from "./PromptLibraryTab";
import { SeriesManagerTab } from "./SeriesManagerTab";
import { StyleLibraryTab } from "./StyleLibraryTab";
import "./index.less";

export function SeriesHub() {
  const hubTab = useStudio((s) => s.hubTab);
  const setHubTab = useStudio((s) => s.setHubTab);
  const seriesList = useStudio((s) => s.seriesList);
  const globalStyles = useStudio((s) => s.globalStyles);
  const promptPresets = useStudio((s) => s.promptPresets);
  const cameraPresets = useStudio((s) => s.cameraPresets);

  const tabs: { id: HubTab; label: string; count: number; icon: typeof Film }[] = [
    { id: "series", label: "我的剧集", count: seriesList.length, icon: Film },
    { id: "styles", label: "风格库", count: globalStyles.length, icon: Palette },
    { id: "prompts", label: "提示词库", count: promptPresets.length, icon: FileText },
    { id: "cameras", label: "运镜库", count: cameraPresets.length, icon: Video },
  ];

  return (
    <main className="series-hub">
      <div className="hub-header">
        <div className="hub-title-group">
          <h1>我的剧集与创作资源</h1>
          <p>集中管理连载剧目、分集进度，以及可跨剧目复用的风格、提示词与运镜预设。</p>
        </div>

        <nav className="hub-tabs" aria-label="资源管理分区">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                className={`hub-tab-btn ${hubTab === tab.id ? "active" : ""}`}
                onClick={() => setHubTab(tab.id)}
              >
                <Icon className="size-3.5" />
                <span>{tab.label}</span>
                <span className="hub-tab-count">{tab.count}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="hub-body">
        {hubTab === "series" ? (
          <SeriesManagerTab />
        ) : hubTab === "styles" ? (
          <StyleLibraryTab />
        ) : hubTab === "prompts" ? (
          <PromptLibraryTab />
        ) : (
          <CameraLibraryTab />
        )}
      </div>
    </main>
  );
}
