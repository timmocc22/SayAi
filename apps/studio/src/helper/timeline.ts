import type { Draft, ProjectBundle, Shot, TimelineVideoClip } from "../types";

export function buildDraftFromBundle(bundle: ProjectBundle): Draft {
  return {
    name: bundle.project.name,
    freePrompt: bundle.project.freePrompt,
    directorScript: bundle.project.directorScript,
    voiceoverScript: bundle.project.voiceoverScript,
    scenes: bundle.project.scenes,
    camera: bundle.project.camera,
    delivery: bundle.project.delivery,
    timeline: bundle.project.timeline,
    shots: bundle.shots.map((shot, index) => ({
      id: shot.id,
      title: shot.title,
      prompt: shot.prompt,
      note: shot.note,
      durationSec: shot.durationSec,
      camera: shot.camera,
      sceneId: shot.sceneId,
      assetIds: shot.assetIds,
      assetRefs: shot.assetRefs,
      motionMode: shot.motionMode,
      orderIndex: index,
    })),
  };
}

export function resolveTimelineClips(bundle: ProjectBundle): TimelineVideoClip[] {
  const { timeline } = bundle.project;
  if (timeline.clips.length > 0) return timeline.clips;
  return bundle.shots.map((shot) => ({
    id: `auto-${shot.id}`,
    shotId: shot.id,
    generationId: shot.selectedGenerationId,
    trimStartSec: 0,
    trimEndSec: null,
    volume: 1,
    muted: false,
    transition: "cut",
  }));
}

export function computeClipDurationSec(clip: TimelineVideoClip, shot?: Shot): number {
  const baseDur = shot?.durationSec ?? 5;
  if (clip.trimEndSec && clip.trimEndSec > clip.trimStartSec) {
    return clip.trimEndSec - clip.trimStartSec;
  }
  return Math.max(1, baseDur - clip.trimStartSec);
}
