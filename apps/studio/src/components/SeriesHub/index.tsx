import { ArrowLeft, LogIn, MessageSquare, RotateCcw, Settings } from "lucide-react";
import { useStudio } from "../../store";
import { CameraLibraryTab } from "./CameraLibraryTab";
import { PromptLibraryTab } from "./PromptLibraryTab";
import { SeriesManagerTab } from "./SeriesManagerTab";
import { StyleLibraryTab } from "./StyleLibraryTab";
import "./index.less";

export function SeriesHub() {
  const hubTab = useStudio((s) => s.hubTab);
  const bundle = useStudio((s) => s.bundle);
  const health = useStudio((s) => s.health);
  const directorSession = useStudio((s) => s.directorSession);
  const directorSessionMinimized = useStudio((s) => s.directorSessionMinimized);
  const directorBusy = useStudio((s) => s.directorBusy);
  const directorCommitting = useStudio((s) => s.directorCommitting);
  const openProject = useStudio((s) => s.openProject);
  const setSettingsOpen = useStudio((s) => s.setSettingsOpen);
  const setLoginOpen = useStudio((s) => s.setLoginOpen);
  const setDirectorSessionMinimized = useStudio((s) => s.setDirectorSessionMinimized);
  const resetDirectorSession = useStudio((s) => s.resetDirectorSession);

  const configuredCount = (health?.providers ?? []).filter((p) => p.configured).length;
  const isChatMode = hubTab === "series" && Boolean(directorSession) && !directorSessionMinimized;
  const isStageMode = hubTab === "series" && !isChatMode;

  const utilityPills = (
    <>
      {directorSession && directorSessionMinimized && hubTab === "series" ? (
        <button
          type="button"
          className="hub-util-pill hub-util-accent"
          onClick={() => setDirectorSessionMinimized(false)}
        >
          <MessageSquare className="size-3.5" />
          <span>继续拆镜对话</span>
        </button>
      ) : null}

      {bundle ? (
        <button
          type="button"
          className="hub-util-pill"
          title={`继续编辑 ${bundle.series.name} · EP${bundle.project.episodeNumber}`}
          onClick={() => void openProject(bundle.project.id)}
        >
          继续 · EP{bundle.project.episodeNumber}
        </button>
      ) : null}

      <button type="button" className="hub-util-pill" onClick={() => setSettingsOpen(true)}>
        <Settings className="size-3.5" />
        <span>设置</span>
        <span className={configuredCount > 0 ? "dot dot-ok" : "dot dot-warn"} />
      </button>

      <button type="button" className="hub-util-pill hub-util-login" onClick={() => setLoginOpen(true)}>
        <LogIn className="size-3.5" />
        <span>登录</span>
      </button>
    </>
  );

  return (
    <main className={`series-hub ${isChatMode ? "is-chat-mode" : ""}`}>
      <div className="hub-hero-backdrop" aria-hidden="true" />

      {isChatMode ? (
        <header className="hub-chat-topbar">
          <div className="hub-chat-topbar-left">
            <button
              type="button"
              className="hub-util-pill"
              onClick={() => setDirectorSessionMinimized(true)}
            >
              <ArrowLeft className="size-3.5" />
              <span>返回创作</span>
            </button>
            <button
              type="button"
              className="hub-util-pill"
              disabled={directorBusy || directorCommitting}
              onClick={resetDirectorSession}
            >
              <RotateCcw className="size-3.5" />
              <span>新对话</span>
            </button>
          </div>
          <div className="hub-chat-topbar-right">{utilityPills}</div>
        </header>
      ) : (
        <div className="hub-utility-bar">{utilityPills}</div>
      )}

      <div className={`hub-scroll ${isChatMode ? "is-chat-scroll" : isStageMode ? "is-stage-scroll" : ""}`}>
        <div className={`hub-container ${isChatMode ? "is-chat-container" : isStageMode ? "is-stage-container" : ""}`}>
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
      </div>
    </main>
  );
}
