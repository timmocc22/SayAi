import type {
  Asset,
  AssetKind,
  AssetVariant,
  AudioTrack,
  CameraAmplitude,
  CameraMove,
  CameraPreset,
  CameraSpeed,
  DeliverySpec,
  Draft,
  DraftHistoryEntry,
  Generation,
  Job,
  Project,
  ProjectBundle,
  PromptPreset,
  PromptPresetCategory,
  ProviderId,
  ProviderSettingsInput,
  ProviderStatusView,
  ReusableClip,
  SceneMeta,
  Series,
  SeriesWithEpisodes,
  Shot,
  StudioEvent,
  SystemHealth,
  TimelineConfig,
  VoiceProfile,
} from "../types";
import { request } from "../utils";

export const studioApi = {
  getHealth: () => request<SystemHealth>("/api/health"),
  listSeries: () => request<{ series: SeriesWithEpisodes[] }>("/api/series"),
  createSeries: (body: { name: string; logline?: string; stylePrompt?: string; defaultDelivery?: DeliverySpec }) =>
    request<{ series: Series; episode: Project }>("/api/series", { body }),
  updateSeries: (
    id: string,
    body: { name?: string; logline?: string; stylePrompt?: string; defaultDelivery?: DeliverySpec },
  ) => request<{ series: Series }>(`/api/series/${id}`, { method: "PUT", body }),
  createEpisode: (seriesId: string, name?: string) =>
    request<{ project: Project }>(`/api/series/${seriesId}/episodes`, { body: { name } }),
  listProjects: () => request<{ projects: Project[] }>("/api/projects"),
  createProject: (name: string) => request<{ project: Project }>("/api/projects", { body: { name } }),
  deleteProject: (id: string) => request<{ ok: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),
  getBundle: (id: string) => request<ProjectBundle>(`/api/projects/${id}`),
  saveDraft: (id: string, draft: Draft) =>
    request<{ project: Project; savedAt: number | null; history: DraftHistoryEntry[] }>(`/api/projects/${id}/draft`, {
      method: "PUT",
      body: draft,
    }),
  saveTimeline: (id: string, timeline: TimelineConfig) =>
    request<{ project: Project }>(`/api/projects/${id}/timeline`, { method: "PUT", body: timeline }),
  restoreHistory: (id: string, historyId: string) =>
    request<ProjectBundle>(`/api/projects/${id}/history/${historyId}/restore`, { method: "POST", body: {} }),
  addShot: (projectId: string, body: { title?: string; prompt?: string; durationSec?: number } = {}) =>
    request<{ shot: Shot }>(`/api/projects/${projectId}/shots`, { body }),
  batchAddShots: (projectId: string, items: { title?: string; prompt?: string; durationSec?: number }[]) =>
    request<{ shots: Shot[] }>(`/api/projects/${projectId}/shots/batch`, { body: { items } }),
  deleteShot: (shotId: string) => request<{ ok: boolean; shot: Shot }>(`/api/shots/${shotId}`, { method: "DELETE" }),
  restoreShot: (shotId: string) => request<{ shot: Shot }>(`/api/shots/${shotId}/restore`, { method: "POST", body: {} }),
  uploadKeyframe: (shotId: string, dataUrl: string) =>
    request<{ shot: Shot }>(`/api/shots/${shotId}/keyframe`, { body: { dataUrl } }),
  clearKeyframe: (shotId: string) => request<{ shot: Shot }>(`/api/shots/${shotId}/keyframe`, { method: "DELETE" }),
  generateShot: (shotId: string, kind: "generate" | "continue", provider: ProviderId, model?: string) =>
    request<{ job: Job; generation: Generation }>(`/api/shots/${shotId}/${kind}`, { body: { provider, model } }),
  generateBatch: (
    projectId: string,
    body: { provider: ProviderId; model?: string; shotIds?: string[]; onlyPending?: boolean; chainContinue?: boolean },
  ) =>
    request<{
      submitted: number;
      items: { shotId: string; jobId: string; kind?: string }[];
      skipped: { shotId: string; title: string; reason: string }[];
      chainContinue?: boolean;
    }>(`/api/projects/${projectId}/generate-batch`, { body }),
  renderStaticShot: (shotId: string) =>
    request<{ job: Job; generation: Generation }>(`/api/shots/${shotId}/render-static`, { method: "POST", body: {} }),
  selectGeneration: (shotId: string, generationId: string) =>
    request<{ ok: boolean }>(`/api/shots/${shotId}/select`, { body: { generationId } }),
  deliverGeneration: (generationId: string, scale: boolean, interpolate: boolean) =>
    request<{ job: Job }>(`/api/generations/${generationId}/deliver`, { body: { scale, interpolate } }),
  cancelJob: (jobId: string) => request<{ job: Job }>(`/api/jobs/${jobId}/cancel`, { method: "POST", body: {} }),
  retryJob: (jobId: string) => request<{ job: Job }>(`/api/jobs/${jobId}/retry`, { method: "POST", body: {} }),
  listAssets: (seriesId?: string) =>
    request<{ assets: Asset[] }>(seriesId ? `/api/assets?seriesId=${encodeURIComponent(seriesId)}` : "/api/assets"),
  createAsset: (body: {
    seriesId?: string | null;
    kind: AssetKind;
    name: string;
    description: string;
    angles: { label: string; dataUrl: string }[];
    voice?: VoiceProfile | null;
    sceneMeta?: SceneMeta | null;
  }) => request<{ asset: Asset }>("/api/assets", { body }),
  updateAsset: (id: string, body: { name?: string; description?: string }) =>
    request<{ asset: Asset }>(`/api/assets/${id}`, { method: "PUT", body }),
  addAssetVariant: (
    assetId: string,
    body: { name: string; description: string; angles: { label: string; dataUrl: string }[] },
  ) => request<{ asset: Asset; variant: AssetVariant }>(`/api/assets/${assetId}/variants`, { body }),
  deleteAsset: (id: string) => request<{ ok: boolean }>(`/api/assets/${id}`, { method: "DELETE" }),
  listPresets: () => request<{ prompts: PromptPreset[]; cameras: CameraPreset[] }>("/api/presets"),
  createPromptPreset: (body: {
    name: string;
    category: PromptPresetCategory;
    content: string;
    description?: string;
  }) => request<{ prompt: PromptPreset }>("/api/presets/prompts", { body }),
  updatePromptPreset: (
    id: string,
    body: { name?: string; category?: PromptPresetCategory; content?: string; description?: string },
  ) => request<{ prompt: PromptPreset }>(`/api/presets/prompts/${id}`, { method: "PUT", body }),
  deletePromptPreset: (id: string) => request<{ ok: boolean }>(`/api/presets/prompts/${id}`, { method: "DELETE" }),
  createCameraPreset: (body: {
    name: string;
    move: CameraMove;
    speed: CameraSpeed;
    amplitude: CameraAmplitude;
    promptSuffix?: string;
    description?: string;
  }) => request<{ camera: CameraPreset }>("/api/presets/cameras", { body }),
  updateCameraPreset: (
    id: string,
    body: {
      name?: string;
      move?: CameraMove;
      speed?: CameraSpeed;
      amplitude?: CameraAmplitude;
      promptSuffix?: string;
      description?: string;
    },
  ) => request<{ camera: CameraPreset }>(`/api/presets/cameras/${id}`, { method: "PUT", body }),
  deleteCameraPreset: (id: string) => request<{ ok: boolean }>(`/api/presets/cameras/${id}`, { method: "DELETE" }),
  addAudio: (projectId: string, name: string, dataUrl: string) =>
    request<{ audio: AudioTrack }>(`/api/projects/${projectId}/audio`, { body: { name, dataUrl } }),
  deleteAudio: (id: string) => request<{ ok: boolean }>(`/api/audio/${id}`, { method: "DELETE" }),
  muxMaster: (projectId: string, body: { generationIds?: string[]; audioId?: string | null; timeline?: TimelineConfig }) =>
    request<{ job: Job }>(`/api/projects/${projectId}/master`, { body }),
  updateProviderSettings: (id: ProviderId, input: ProviderSettingsInput) =>
    request<{ provider: ProviderStatusView }>(`/api/settings/providers/${id}`, { method: "PUT", body: input }),
  saveGenerationToClip: (generationId: string, body: { title?: string; tags?: string[] } = {}) =>
    request<{ clip: ReusableClip }>(`/api/generations/${generationId}/save-clip`, { body }),
  reuseClipForShot: (shotId: string, clipId: string) =>
    request<{ generation: Generation }>(`/api/shots/${shotId}/reuse-clip`, { body: { clipId } }),
  deleteClip: (clipId: string) => request<{ ok: boolean }>(`/api/clips/${clipId}`, { method: "DELETE" }),
};

export function subscribeStudioEvents(onEvent: (event: StudioEvent) => void): () => void {
  const source = new EventSource("/api/events");
  source.onmessage = (event) => {
    try {
      const parsed = JSON.parse(event.data) as StudioEvent;
      onEvent(parsed);
    } catch {
      /* ignore malformed frames */
    }
  };
  return () => {
    source.close();
  };
}
