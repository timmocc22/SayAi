import { HttpException, Inject, Injectable } from "@nestjs/common";
import { MINIMAX_VOICE_PRESETS, synthesizeMiniMaxSpeech } from "@sayai/providers";
import { ProjectsRepository } from "../../database/repositories/projects.repository.ts";
import { EventBusService } from "../../events/event-bus.service.ts";
import { ProviderRuntimeService } from "../../providers/provider-runtime.service.ts";
import { LocalStorageAdapter } from "../../storage/storage.adapter.ts";

@Injectable()
export class AiTtsService {
  constructor(
    @Inject(ProjectsRepository) private readonly projects: ProjectsRepository,
    @Inject(ProviderRuntimeService) private readonly providerRuntime: ProviderRuntimeService,
    @Inject(LocalStorageAdapter) private readonly storage: LocalStorageAdapter,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {}

  listVoicePresets() {
    return MINIMAX_VOICE_PRESETS;
  }

  async synthesizeForProject(
    projectId: string,
    input: { name?: string; text: string; voiceId: string; speed?: number; emotion?: string; appendToTimeline?: boolean },
  ) {
    const project = this.projects.getProject(projectId);
    if (!project) throw new HttpException({ error: "分集不存在" }, 404);

    const runtime = this.providerRuntime.resolveRuntime("minimax");
    const result = await synthesizeMiniMaxSpeech(runtime, {
      text: input.text,
      voiceId: input.voiceId,
      speed: input.speed,
      emotion: input.emotion,
    });
    if (!result.ok) throw new HttpException({ error: result.message }, 400);

    const relPath = `projects/${project.id}/audio/tts-${Date.now()}.mp3`;
    this.storage.writeBuffer(relPath, result.data);
    const trackName = input.name?.trim() || `AI 配音 · ${input.text.trim().slice(0, 14)}`;
    const audio = this.projects.addAudio(project.id, trackName, relPath);

    if (input.appendToTimeline !== false) {
      const nextTimeline = {
        ...project.timeline,
        audioClips: [
          ...project.timeline.audioClips,
          {
            id: crypto.randomUUID(),
            audioId: audio.id,
            track: "voiceover" as const,
            startSec: 0,
            volume: 1,
            muted: false,
          },
        ],
      };
      this.projects.saveTimeline(project.id, nextTimeline);
    }

    this.events.emit({ type: "project.updated", projectId: project.id, at: Date.now() });
    return { audio, model: result.model };
  }
}
