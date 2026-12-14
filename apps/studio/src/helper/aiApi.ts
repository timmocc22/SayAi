import type { Asset, AudioTrack, DirectorChatMessage, DirectorPlan, Shot } from "../types";
import { request } from "../utils";

export type VoicePreset = {
  id: string;
  label: string;
  style: string;
};

export type ScriptBreakdownResponse = {
  model: string;
  createdShotsCount: number;
  createdCharactersCount: number;
  createdScenesCount: number;
  createdPropsCount: number;
  extractedDialoguesCount: number;
};

export type DirectorChatResponse = {
  reply: string;
  plan: DirectorPlan;
  model: string;
};

export const aiApi = {
  generateShotKeyframe: (shotId: string, prompt?: string) =>
    request<{ shot: Shot; model: string }>(`/api/ai/shots/${shotId}/keyframe`, { body: { prompt } }),
  batchGenerateKeyframes: (projectId: string, body: { onlyMissing?: boolean; shotIds?: string[] } = {}) =>
    request<{
      generated: number;
      failed: number;
      skipped: number;
      errors: { shotId: string; title: string; error: string }[];
    }>(`/api/ai/projects/${projectId}/keyframes/batch`, { body }),
  generateAssetAngle: (assetId: string, label?: string) =>
    request<{ asset: Asset; model: string }>(`/api/ai/assets/${assetId}/generate-angle`, { body: { label } }),
  listVoices: () => request<{ voices: VoicePreset[] }>("/api/ai/voices"),
  synthesizeSpeech: (
    projectId: string,
    body: {
      name?: string;
      text: string;
      voiceId: string;
      speed?: number;
      emotion?: string;
      appendToTimeline?: boolean;
    },
  ) => request<{ audio: AudioTrack; model: string }>(`/api/ai/projects/${projectId}/tts`, { body }),
  directorChat: (body: {
    message: string;
    stylePrompt?: string;
    sourceScript?: string;
    history?: DirectorChatMessage[];
    currentPlan?: DirectorPlan | null;
  }) => request<DirectorChatResponse>("/api/ai/director/chat", { body }),
  applyDirectorPlan: (
    projectId: string,
    body: {
      directorScript?: string;
      plan: DirectorPlan;
      model?: string;
      replaceExistingEmptyShots?: boolean;
    },
  ) => request<ScriptBreakdownResponse>(`/api/ai/projects/${projectId}/apply-plan`, { body }),
  breakdownScript: (projectId: string, script?: string) =>
    request<ScriptBreakdownResponse>(`/api/ai/projects/${projectId}/breakdown`, { body: { script } }),
  importMarkdownScript: (projectId: string, body: { filename: string; content: string }) =>
    request<ScriptBreakdownResponse>(`/api/ai/projects/${projectId}/import-markdown`, { body }),
};
