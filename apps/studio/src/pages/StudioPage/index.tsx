import {
  AgentDrawer,
  HistoryModal,
  InspectorPanel,
  JobsDrawer,
  LoginModal,
  MonitorStage,
  PrepWorkspace,
  SeriesHub,
  SettingsModal,
  SideRail,
  StoryboardView,
  TimelineView,
  TopBar,
} from "../../components";
import { useStudioBoot } from "../../hooks";
import { useStudio } from "../../store";
import "./index.less";

export function StudioPage() {
  useStudioBoot();

  const route = useStudio((s) => s.route);
  const activeView = useStudio((s) => s.activeView);
  const toast = useStudio((s) => s.toast);
  const dismissToast = useStudio((s) => s.dismissToast);

  return (
    <div className="studio-shell">
      <SideRail />

      <div className="studio-main">
        <TopBar />

        {route === "hub" ? (
          <SeriesHub />
        ) : activeView === "prep" ? (
          <PrepWorkspace />
        ) : activeView === "storyboard" ? (
          <div className="storyboard-layout">
            <main className="stage-column">
              <MonitorStage />
              <section className="storyboard-dock">
                <StoryboardView />
              </section>
            </main>
            <InspectorPanel />
          </div>
        ) : (
          <div className="timeline-layout">
            <div className="timeline-monitor">
              <MonitorStage />
            </div>
            <section className="timeline-dock">
              <TimelineView />
            </section>
          </div>
        )}
      </div>

      <SettingsModal />
      <LoginModal />
      <JobsDrawer />
      <AgentDrawer />
      <HistoryModal />

      {toast ? (
        <div className={`studio-toast ${toast.type}`} role="status">
          <span>{toast.text}</span>
          {toast.action ? (
            <button
              type="button"
              className="studio-toast-action"
              onClick={() => {
                const handler = toast.action?.onClick;
                dismissToast();
                handler?.();
              }}
            >
              {toast.action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
