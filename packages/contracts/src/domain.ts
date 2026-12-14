export type ProviderId = string;

export type BuiltinProviderId = "seedance" | "minimax" | "happywan";

export type ProviderModality = "video" | "image" | "audio" | "text";

export type CameraMove =
  | "static"
  | "push"
  | "pull"
  | "pan_left"
  | "pan_right"
  | "tilt_up"
  | "tilt_down"
  | "truck_left"
  | "truck_right"
  | "orbit";

export type CameraSpeed = "slow" | "medium" | "fast";
export type CameraAmplitude = "small" | "medium" | "large";

export type CameraPath = {
  move: CameraMove;
  speed: CameraSpeed;
  amplitude: CameraAmplitude;
};

export type Degradation = {
  code: string;
  field: string;
  message: string;
};

export type SceneDef = {
  id: string;
  name: string;
  description: string;
  timeOfDay: string;
  lighting: string;
};

export type DeliverySpec = {
  width: number;
  height: number;
  fps: number;
};

export type JobState =
  | "queued"
  | "running"
  | "polling"
  | "awaiting_callback"
  | "retry"
  | "timeout"
  | "cancelled"
  | "failed"
  | "succeeded";

export type JobKind = "generate" | "continue" | "deliver" | "mux" | "ken_burns";

export type AssetKind = "character" | "scene" | "prop" | "style";

export type ShotMotionMode = "video" | "ken_burns";

export type Angle = {
  label: string;
  path: string;
};

export type AssetVariant = {
  id: string;
  name: string;
  description: string;
  angles: Angle[];
};

export type VoiceProfile = {
  provider: string;
  voiceId: string;
  label: string;
  speed?: number;
};

export type SceneMeta = {
  timeOfDay: string;
  lighting: string;
  ambience: string;
};

export type ShotAssetRef = {
  assetId: string;
  variantId?: string | null;
};

export type TimelineVideoClip = {
  id: string;
  shotId: string;
  generationId: string | null;
  trimStartSec: number;
  trimEndSec: number | null;
  volume: number;
  muted: boolean;
  transition: "cut" | "fade";
};

export type TimelineAudioClip = {
  id: string;
  audioId: string;
  track: "voiceover" | "bgm";
  startSec: number;
  volume: number;
  muted: boolean;
};

export type TimelineConfig = {
  clips: TimelineVideoClip[];
  audioClips: TimelineAudioClip[];
};

export type Workspace = {
  id: string;
  name: string;
  slug: string;
  createdAt: number;
  updatedAt: number;
};

export type Series = {
  id: string;
  workspaceId: string;
  name: string;
  logline: string;
  stylePrompt: string;
  defaultDelivery: DeliverySpec;
  createdAt: number;
  updatedAt: number;
};

export type EpisodeSummary = Project & {
  shotCount: number;
  masterCount: number;
  latestMasterPath: string | null;
  previewImagePath: string | null;
  previewVideoPath: string | null;
};

export type SeriesWithEpisodes = Series & {
  episodes: EpisodeSummary[];
};

export type PromptPresetCategory = "scene" | "lighting" | "action" | "quality" | "negative" | "general";

export type PromptPreset = {
  id: string;
  workspaceId: string;
  name: string;
  category: PromptPresetCategory;
  content: string;
  description: string;
  createdAt: number;
  updatedAt: number;
};

export type CameraPreset = {
  id: string;
  workspaceId: string;
  name: string;
  move: CameraMove;
  speed: CameraSpeed;
  amplitude: CameraAmplitude;
  promptSuffix: string;
  description: string;
  createdAt: number;
  updatedAt: number;
};

export type Project = {
  id: string;
  workspaceId: string;
  seriesId: string;
  episodeNumber: number;
  name: string;
  freePrompt: string;
  directorScript: string;
  voiceoverScript: string;
  scenes: SceneDef[];
  camera: CameraPath | null;
  delivery: DeliverySpec;
  timeline: TimelineConfig;
  draftSavedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

export type Shot = {
  id: string;
  projectId: string;
  orderIndex: number;
  title: string;
  prompt: string;
  note: string;
  durationSec: number;
  camera: CameraPath | null;
  sceneId: string | null;
  assetIds: string[];
  assetRefs: ShotAssetRef[];
  motionMode: ShotMotionMode;
  keyframePath: string | null;
  selectedGenerationId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type Asset = {
  id: string;
  workspaceId: string;
  seriesId: string | null;
  kind: AssetKind;
  name: string;
  description: string;
  angles: Angle[];
  variants: AssetVariant[];
  voice: VoiceProfile | null;
  sceneMeta: SceneMeta | null;
  createdAt: number;
  updatedAt: number;
};

export type Generation = {
  id: string;
  projectId: string;
  shotId: string;
  provider: ProviderId;
  model: string | null;
  versionIndex: number;
  videoPath: string | null;
  lastFramePath: string | null;
  remoteVideoUrl: string | null;
  upscaledPath: string | null;
  interpolatedPath: string | null;
  deliveryPath: string | null;
  promptSent: string;
  degradations: Degradation[];
  request: unknown;
  status: string;
  createdAt: number;
};

export type Job = {
  id: string;
  workspaceId: string;
  projectId: string | null;
  shotId: string | null;
  generationId: string | null;
  provider: string;
  kind: JobKind | string;
  state: JobState;
  attempt: number;
  maxAttempts: number;
  nextRunAt: number;
  timeoutAt: number;
  pollAfter: number;
  providerTaskId: string | null;
  fallbackPolled: boolean;
  request: Record<string, unknown> | null;
  degradations: Degradation[];
  error: string | null;
  outputPath: string | null;
  createdAt: number;
  updatedAt: number;
};

export type AudioTrack = {
  id: string;
  projectId: string;
  name: string;
  path: string;
  createdAt: number;
};

export type Master = {
  id: string;
  projectId: string;
  path: string;
  generationIds: string[];
  audioId: string | null;
  createdAt: number;
};

export type ReusableClip = {
  id: string;
  workspaceId: string;
  seriesId: string;
  title: string;
  tags: string[];
  videoPath: string;
  thumbPath: string | null;
  durationSec: number;
  provider: string;
  sourceGenerationId: string | null;
  createdAt: number;
};

export type DraftShot = {
  id: string;
  title: string;
  prompt: string;
  note: string;
  durationSec: number;
  camera: CameraPath | null;
  sceneId: string | null;
  assetIds: string[];
  assetRefs?: ShotAssetRef[];
  motionMode?: ShotMotionMode;
  orderIndex: number;
};

export type Draft = {
  name: string;
  freePrompt: string;
  directorScript: string;
  voiceoverScript: string;
  scenes: SceneDef[];
  camera: CameraPath | null;
  delivery: DeliverySpec;
  timeline?: TimelineConfig;
  shots: DraftShot[];
};

export type DraftHistoryEntry = {
  id: string;
  savedAt: number;
  summary: string;
};

export type ProjectBundle = {
  series: Series;
  episodes: Project[];
  project: Project;
  shots: Shot[];
  generations: Generation[];
  jobs: Job[];
  audio: AudioTrack[];
  masters: Master[];
  assets: Asset[];
  clips: ReusableClip[];
  history: DraftHistoryEntry[];
};

export type ProviderCapabilities = {
  modalities: ProviderModality[];
  models: { id: string; label: string; durationRange: [number, number] }[];
  defaultModel: string;
  resolutions: string[];
  ratios: string[];
  maxReferenceImages: number;
  supportsNativeExtend: boolean;
  supportsFirstFrame: boolean;
  supportsReferenceAndFirstFrameTogether: boolean;
  supportsAudioGeneration: boolean;
  supportsWebhook: boolean;
  supportsCameraFixedParam: boolean;
  cameraPromptTokens: boolean;
  requiresWorkspaceOrigin: boolean;
};

export type ProviderStatusView = {
  id: ProviderId;
  label: string;
  description: string;
  configured: boolean;
  enabled: boolean;
  source: "ui" | "env" | "none";
  detail: string;
  mode: "webhook" | "poll";
  effective: "webhook" | "poll";
  model: string;
  baseUrl: string;
  workspaceId: string;
  region: string;
  hasApiKey: boolean;
  maskedKey: string;
  capabilities: ProviderCapabilities;
};

export type ProviderSettingsInput = {
  apiKey?: string | null;
  clearApiKey?: boolean;
  baseUrl?: string | null;
  model?: string | null;
  workspaceId?: string | null;
  region?: string | null;
  enabled?: boolean;
};

export type SystemHealth = {
  workspace: Workspace;
  ffmpeg: {
    available: boolean;
    version: string;
    detail: string;
  };
  realesrgan: {
    available: boolean;
    binary: string;
    detail: string;
  };
  providers: ProviderStatusView[];
  dataDir: string;
  publicBase: string | null;
  callbackReachable: boolean;
  cameraMoves: { id: CameraMove; label: string }[];
};

export type StudioEvent =
  | { type: "connected"; at: number }
  | { type: "job.updated"; projectId: string | null; jobId: string; state: JobState; at: number }
  | { type: "project.updated"; projectId: string; at: number }
  | { type: "series.updated"; seriesId: string; at: number }
  | { type: "assets.updated"; workspaceId: string; seriesId?: string | null; at: number }
  | { type: "clips.updated"; seriesId: string; at: number }
  | { type: "presets.updated"; workspaceId: string; at: number }
  | { type: "settings.updated"; at: number };

export const CAMERA_MOVES: { id: CameraMove; label: string; sentence: string; minimax?: string }[] = [
  { id: "static", label: "固定", sentence: "镜头固定，不要推拉摇移", minimax: "[static]" },
  { id: "push", label: "推进", sentence: "镜头向前推进", minimax: "[zoom]" },
  { id: "pull", label: "拉远", sentence: "镜头向后拉远", minimax: "[zoom]" },
  { id: "pan_left", label: "左摇", sentence: "镜头向左摇", minimax: "[pan]" },
  { id: "pan_right", label: "右摇", sentence: "镜头向右摇", minimax: "[pan]" },
  { id: "tilt_up", label: "上仰", sentence: "镜头向上仰" },
  { id: "tilt_down", label: "下俯", sentence: "镜头向下俯" },
  { id: "truck_left", label: "左移", sentence: "镜头向左横移", minimax: "[pan]" },
  { id: "truck_right", label: "右移", sentence: "镜头向右横移", minimax: "[pan]" },
  { id: "orbit", label: "环绕", sentence: "镜头环绕主体" },
];

export const DEFAULT_WORKSPACE_ID = "ws_local_default";
export const DEFAULT_SERIES_ID = "ser_local_default";

export const DEFAULT_DELIVERY: DeliverySpec = { width: 1920, height: 1080, fps: 30 };

export const EMPTY_TIMELINE: TimelineConfig = { clips: [], audioClips: [] };

export function isTerminal(state: string): boolean {
  return state === "succeeded" || state === "failed" || state === "timeout" || state === "cancelled";
}

export function evenDim(value: number, fallback: number): number {
  const n = Number.isFinite(value) ? Math.round(value) : fallback;
  const clamped = Math.min(7680, Math.max(2, n));
  return clamped % 2 === 0 ? clamped : clamped - 1;
}
