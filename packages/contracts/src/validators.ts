import {
  CAMERA_MOVES,
  DEFAULT_DELIVERY,
  EMPTY_TIMELINE,
  evenDim,
  type AssetKind,
  type CameraPath,
  type DeliverySpec,
  type Draft,
  type ProviderSettingsInput,
  type SceneDef,
  type SceneMeta,
  type ShotAssetRef,
  type ShotMotionMode,
  type TimelineAudioClip,
  type TimelineConfig,
  type TimelineVideoClip,
  type VoiceProfile,
} from "./domain.ts";

const ASSET_KINDS = new Set<AssetKind>(["character", "scene", "prop", "style"]);

export function isId(value: string): boolean {
  return /^[A-Za-z0-9_-]{8,80}$/.test(value);
}

export function isAssetKind(value: unknown): value is AssetKind {
  return typeof value === "string" && ASSET_KINDS.has(value as AssetKind);
}

export function asString(value: unknown, max = 20000): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

export function asCamera(value: unknown): CameraPath | null {
  if (!value || typeof value !== "object") return null;
  const move = (value as { move?: string }).move;
  if (!CAMERA_MOVES.some((item) => item.id === move)) return null;
  const speed = (value as { speed?: string }).speed;
  const amplitude = (value as { amplitude?: string }).amplitude;
  return {
    move: move as CameraPath["move"],
    speed: speed === "slow" || speed === "fast" ? speed : "medium",
    amplitude: amplitude === "small" || amplitude === "large" ? amplitude : "medium",
  };
}

export function asDelivery(value: unknown): DeliverySpec {
  const raw = value && typeof value === "object" ? (value as { width?: number; height?: number; fps?: number }) : {};
  const fps = Number(raw.fps);
  return {
    width: evenDim(Number(raw.width), DEFAULT_DELIVERY.width),
    height: evenDim(Number(raw.height), DEFAULT_DELIVERY.height),
    fps: Number.isFinite(fps) ? Math.min(120, Math.max(1, Math.round(fps))) : DEFAULT_DELIVERY.fps,
  };
}

export function asVoiceProfile(value: unknown): VoiceProfile | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const voiceId = asString(row.voiceId, 120).trim();
  const label = asString(row.label, 80).trim();
  if (!voiceId && !label) return null;
  const speed = Number(row.speed);
  return {
    provider: asString(row.provider, 60).trim() || "default",
    voiceId: voiceId || label,
    label: label || voiceId,
    speed: Number.isFinite(speed) ? Math.min(2, Math.max(0.5, speed)) : 1,
  };
}

export function asSceneMeta(value: unknown): SceneMeta | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const timeOfDay = asString(row.timeOfDay, 80).trim();
  const lighting = asString(row.lighting, 200).trim();
  const ambience = asString(row.ambience, 200).trim();
  if (!timeOfDay && !lighting && !ambience) return null;
  return { timeOfDay, lighting, ambience };
}

export function asShotAssetRefs(value: unknown, fallbackAssetIds: string[] = []): ShotAssetRef[] {
  if (Array.isArray(value)) {
    const refs: ShotAssetRef[] = [];
    for (const item of value.slice(0, 40)) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const assetId = asString(row.assetId, 80);
      if (!isId(assetId)) continue;
      const variantIdRaw = asString(row.variantId, 80);
      refs.push({ assetId, variantId: isId(variantIdRaw) ? variantIdRaw : null });
    }
    if (refs.length) return refs;
  }
  return fallbackAssetIds.filter(isId).map((assetId) => ({ assetId, variantId: null }));
}

export function asScenes(value: unknown, makeId: () => string = () => crypto.randomUUID()): SceneDef[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 80).map((item) => {
    const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const id = asString(row.id, 80);
    return {
      id: isId(id) ? id : makeId(),
      name: asString(row.name, 80),
      description: asString(row.description, 4000),
      timeOfDay: asString(row.timeOfDay, 80),
      lighting: asString(row.lighting, 200),
    };
  });
}

export function asTimeline(value: unknown, makeId: () => string = () => crypto.randomUUID()): TimelineConfig {
  if (!value || typeof value !== "object") return { clips: [], audioClips: [] };
  const raw = value as { clips?: unknown[]; audioClips?: unknown[] };
  const clips: TimelineVideoClip[] = Array.isArray(raw.clips)
    ? raw.clips.slice(0, 200).flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as Record<string, unknown>;
        const shotId = asString(row.shotId, 80);
        if (!isId(shotId)) return [];
        const generationIdRaw = asString(row.generationId, 80);
        const trimStart = Number(row.trimStartSec);
        const trimEnd = row.trimEndSec === null || row.trimEndSec === undefined ? null : Number(row.trimEndSec);
        const volume = Number(row.volume);
        const idRaw = asString(row.id, 80);
        return [
          {
            id: isId(idRaw) ? idRaw : makeId(),
            shotId,
            generationId: isId(generationIdRaw) ? generationIdRaw : null,
            trimStartSec: Number.isFinite(trimStart) ? Math.max(0, Math.min(3600, trimStart)) : 0,
            trimEndSec: trimEnd !== null && Number.isFinite(trimEnd) && trimEnd > 0 ? Math.min(3600, trimEnd) : null,
            volume: Number.isFinite(volume) ? Math.max(0, Math.min(2, volume)) : 1,
            muted: Boolean(row.muted),
            transition: row.transition === "fade" ? "fade" : "cut",
          },
        ];
      })
    : [];

  const audioClips: TimelineAudioClip[] = Array.isArray(raw.audioClips)
    ? raw.audioClips.slice(0, 50).flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as Record<string, unknown>;
        const audioId = asString(row.audioId, 80);
        if (!isId(audioId)) return [];
        const startSec = Number(row.startSec);
        const volume = Number(row.volume);
        const idRaw = asString(row.id, 80);
        return [
          {
            id: isId(idRaw) ? idRaw : makeId(),
            audioId,
            track: row.track === "bgm" ? "bgm" : "voiceover",
            startSec: Number.isFinite(startSec) ? Math.max(0, Math.min(3600, startSec)) : 0,
            volume: Number.isFinite(volume) ? Math.max(0, Math.min(2, volume)) : 1,
            muted: Boolean(row.muted),
          },
        ];
      })
    : [];

  return { clips, audioClips };
}

export function asDraft(body: unknown): Draft {
  const row = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const shots = Array.isArray(row.shots) ? row.shots : [];
  return {
    name: asString(row.name, 80) || "未命名分集",
    freePrompt: asString(row.freePrompt, 8000),
    directorScript: asString(row.directorScript, 20000),
    voiceoverScript: asString(row.voiceoverScript, 20000),
    scenes: asScenes(row.scenes),
    camera: asCamera(row.camera),
    delivery: asDelivery(row.delivery),
    timeline: row.timeline ? asTimeline(row.timeline) : EMPTY_TIMELINE,
    shots: shots.slice(0, 200).flatMap((item, index) => {
      if (!item || typeof item !== "object") return [];
      const shotRow = item as Record<string, unknown>;
      const id = asString(shotRow.id, 80);
      if (!isId(id)) return [];
      const duration = Number(shotRow.durationSec);
      const sceneIdRaw = asString(shotRow.sceneId, 80);
      const assetIds = Array.isArray(shotRow.assetIds)
        ? shotRow.assetIds.map((assetId) => asString(assetId, 80)).filter(isId)
        : [];
      const assetRefs = asShotAssetRefs(shotRow.assetRefs, assetIds);
      const mergedAssetIds = [...new Set([...assetIds, ...assetRefs.map((ref) => ref.assetId)])];
      const motionMode: ShotMotionMode = shotRow.motionMode === "ken_burns" ? "ken_burns" : "video";
      return [
        {
          id,
          title: asString(shotRow.title, 80) || `分镜 ${index + 1}`,
          prompt: asString(shotRow.prompt, 8000),
          note: asString(shotRow.note, 4000),
          durationSec: Number.isFinite(duration) ? Math.min(60, Math.max(1, duration)) : 5,
          camera: asCamera(shotRow.camera),
          sceneId: isId(sceneIdRaw) ? sceneIdRaw : null,
          assetIds: mergedAssetIds,
          assetRefs,
          motionMode,
          orderIndex: index,
        },
      ];
    }),
  };
}

export function asProviderSettingsInput(body: unknown): ProviderSettingsInput {
  const row = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const out: ProviderSettingsInput = {};
  if (typeof row.apiKey === "string") out.apiKey = row.apiKey.trim().slice(0, 500);
  if (row.clearApiKey === true) out.clearApiKey = true;
  if (typeof row.baseUrl === "string") out.baseUrl = row.baseUrl.trim().replace(/\/+$/, "").slice(0, 500);
  if (typeof row.model === "string") out.model = row.model.trim().slice(0, 120);
  if (typeof row.workspaceId === "string") out.workspaceId = row.workspaceId.trim().slice(0, 120);
  if (typeof row.region === "string") out.region = row.region.trim().slice(0, 80);
  if (typeof row.enabled === "boolean") out.enabled = row.enabled;
  return out;
}
