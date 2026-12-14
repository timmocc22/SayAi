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

import type { CameraAmplitude, CameraMove, CameraSpeed, ShotMotionMode } from "@sayai/contracts";

export type DirectorPlanCharacter = {
  name: string;
  description: string;
  voiceId?: string;
  voiceSuggestion?: string;
  voiceSpeed?: number;
};

export type DirectorPlanScene = {
  name: string;
  description: string;
  timeOfDay?: string;
  lighting?: string;
  ambience?: string;
};

export type DirectorPlanProp = {
  name: string;
  description: string;
};

export type DirectorPlanShot = {
  title: string;
  prompt: string;
  durationSec: number;
  motionMode?: ShotMotionMode;
  cameraMove?: CameraMove;
  cameraSpeed?: CameraSpeed;
  cameraAmplitude?: CameraAmplitude;
  characters?: string[];
  sceneName?: string;
  props?: string[];
  dialogue?: string;
  dialogueSpeaker?: string;
  dialogueEmotion?: string;
  sketchSvg?: string;
};

export type DirectorPlan = {
  title: string;
  characters: DirectorPlanCharacter[];
  scenes: DirectorPlanScene[];
  props: DirectorPlanProp[];
  shots: DirectorPlanShot[];
};

export type DirectorChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type DirectorSessionMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  model?: string;
  planSummary?: string;
  isError?: boolean;
};

export type DirectorSession = {
  sourceScript: string;
  messages: DirectorSessionMessage[];
  plan: DirectorPlan | null;
  model: string | null;
};
