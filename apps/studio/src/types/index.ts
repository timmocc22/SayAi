export type {
  Angle,
  Asset,
  AssetKind,
  AssetVariant,
  AudioTrack,
  CameraAmplitude,
  CameraMove,
  CameraPath,
  CameraPreset,
  CameraSpeed,
  Degradation,
  DeliverySpec,
  Draft,
  DraftHistoryEntry,
  EpisodeSummary,
  Generation,
  Job,
  JobKind,
  JobState,
  Master,
  Project,
  ProjectBundle,
  PromptPreset,
  PromptPresetCategory,
  ProviderCapabilities,
  ProviderId,
  ProviderSettingsInput,
  ProviderStatusView,
  ReusableClip,
  SceneDef,
  SceneMeta,
  Series,
  SeriesWithEpisodes,
  Shot,
  ShotAssetRef,
  ShotMotionMode,
  StudioEvent,
  SystemHealth,
  TimelineAudioClip,
  TimelineConfig,
  TimelineVideoClip,
  VoiceProfile,
  Workspace,
} from "@sayai/contracts";

export type AppRoute = "hub" | "workspace";
export type HubTab = "series" | "styles" | "prompts" | "cameras";
export type WorkspaceTab = "prep" | "storyboard" | "timeline";
export type LeftTab = "script" | "assets";
export type BottomTab = "storyboard" | "timeline";

export type ToastAction = {
  label: string;
  onClick: () => void;
};

export type ToastMessage = {
  id: number;
  type: "info" | "error";
  text: string;
  action?: ToastAction;
};

export type DeletedShotRecord = {
  projectId: string;
  shotId: string;
  title: string;
};
