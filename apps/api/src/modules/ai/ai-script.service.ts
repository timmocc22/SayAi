import { HttpException, Inject, Injectable } from "@nestjs/common";
import { DEFAULT_WORKSPACE_ID, type CameraPath } from "@sayai/contracts";
import { breakdownScriptWithMiniMax, MINIMAX_VOICE_PRESETS } from "@sayai/providers";
import { AssetsRepository } from "../../database/repositories/assets.repository.ts";
import { ProjectsRepository } from "../../database/repositories/projects.repository.ts";
import { SeriesRepository } from "../../database/repositories/series.repository.ts";
import { EventBusService } from "../../events/event-bus.service.ts";
import { ProviderRuntimeService } from "../../providers/provider-runtime.service.ts";

const EMOTION_LABELS: Record<string, string> = {
  neutral: "自然平静",
  happy: "愉快",
  sad: "低落",
  angry: "愤怒",
  fearful: "紧张",
  surprised: "惊讶",
};

const MARKDOWN_EXT_RE = /\.(md|markdown)$/i;

@Injectable()
export class AiScriptService {
  constructor(
    @Inject(ProjectsRepository) private readonly projects: ProjectsRepository,
    @Inject(SeriesRepository) private readonly series: SeriesRepository,
    @Inject(AssetsRepository) private readonly assets: AssetsRepository,
    @Inject(ProviderRuntimeService) private readonly providerRuntime: ProviderRuntimeService,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {}

  async importMarkdownAndBreakdown(projectId: string, filename: string, content: string) {
    const cleanName = filename.trim();
    if (!cleanName || !MARKDOWN_EXT_RE.test(cleanName)) {
      throw new HttpException({ error: "仅支持导入 .md 或 .markdown 格式的剧本文件" }, 400);
    }
    const normalizedContent = content.replace(/^\uFEFF/, "").trim();
    if (!normalizedContent) {
      throw new HttpException({ error: "导入的 Markdown 剧本内容为空" }, 400);
    }
    const project = this.projects.getProject(projectId);
    if (!project) throw new HttpException({ error: "分集不存在" }, 404);

    // 先保存导入的剧本原文，确保即使后续拆解接口异常也能在当前分集保留原稿
    this.projects.updateProjectScripts(projectId, { directorScript: normalizedContent });
    this.events.emit({ type: "project.updated", projectId, at: Date.now() });

    return this.breakdownProjectScript(projectId, normalizedContent, { replaceVoiceover: true });
  }

  async breakdownProjectScript(
    projectId: string,
    scriptOverride?: string,
    options?: { replaceVoiceover?: boolean },
  ) {
    const project = this.projects.getProject(projectId);
    if (!project) throw new HttpException({ error: "分集不存在" }, 404);
    const series = this.series.getOrDefault(project.seriesId);
    const script = (scriptOverride || project.directorScript || project.voiceoverScript || project.freePrompt).trim();
    if (!script) throw new HttpException({ error: "请先填写分集剧本或导入 Markdown 剧本" }, 400);

    const runtime = this.providerRuntime.resolveRuntime("minimax");
    const result = await breakdownScriptWithMiniMax(runtime, {
      script,
      stylePrompt: series.stylePrompt,
    });
    if (!result.ok) throw new HttpException({ error: result.message }, 400);

    const existingAssets = this.assets.list(DEFAULT_WORKSPACE_ID, series.id);
    const createdAssetsCount = { characters: 0, scenes: 0, props: 0 };

    for (const char of result.characters) {
      if (existingAssets.some((a) => a.kind === "character" && a.name === char.name)) continue;
      const preset = MINIMAX_VOICE_PRESETS.find((v) => v.id === char.voiceId) || MINIMAX_VOICE_PRESETS[4];
      const voiceLabel = char.voiceSuggestion ? `${preset.label}（${char.voiceSuggestion}）` : preset.label;
      this.assets.create({
        id: crypto.randomUUID(),
        workspaceId: DEFAULT_WORKSPACE_ID,
        seriesId: series.id,
        kind: "character",
        name: char.name,
        description: char.description,
        angles: [],
        voice: {
          provider: "minimax",
          voiceId: preset.id,
          label: voiceLabel,
          speed: char.voiceSpeed ?? 1,
        },
      });
      createdAssetsCount.characters += 1;
    }

    for (const scene of result.scenes) {
      if (existingAssets.some((a) => a.kind === "scene" && a.name === scene.name)) continue;
      this.assets.create({
        id: crypto.randomUUID(),
        workspaceId: DEFAULT_WORKSPACE_ID,
        seriesId: series.id,
        kind: "scene",
        name: scene.name,
        description: scene.description,
        angles: [],
        sceneMeta: {
          timeOfDay: scene.timeOfDay || "",
          lighting: scene.lighting || "",
          ambience: scene.ambience || "",
        },
      });
      createdAssetsCount.scenes += 1;
    }

    for (const prop of result.props) {
      if (existingAssets.some((a) => a.kind === "prop" && a.name === prop.name)) continue;
      this.assets.create({
        id: crypto.randomUUID(),
        workspaceId: DEFAULT_WORKSPACE_ID,
        seriesId: series.id,
        kind: "prop",
        name: prop.name,
        description: prop.description,
        angles: [],
      });
      createdAssetsCount.props += 1;
    }

    const allSeriesAssets = this.assets.list(DEFAULT_WORKSPACE_ID, series.id);
    const dialogueLines: string[] = [];

    const createdShots = result.shots.map((item, idx) => {
      const matchedAssetIds: string[] = [];
      for (const charName of item.characters || []) {
        const found = allSeriesAssets.find((a) => a.kind === "character" && a.name === charName);
        if (found) matchedAssetIds.push(found.id);
      }
      if (item.sceneName) {
        const foundScene = allSeriesAssets.find((a) => a.kind === "scene" && a.name === item.sceneName);
        if (foundScene) matchedAssetIds.push(foundScene.id);
      }
      for (const propName of item.props || []) {
        const foundProp = allSeriesAssets.find((a) => a.kind === "prop" && a.name === propName);
        if (foundProp) matchedAssetIds.push(foundProp.id);
      }

      const camera: CameraPath | null = item.cameraMove
        ? {
            move: item.cameraMove,
            speed: item.cameraSpeed || "medium",
            amplitude: item.cameraAmplitude || "medium",
          }
        : null;

      let note = "";
      if (item.dialogue) {
        const speaker = item.dialogueSpeaker || item.characters?.[0] || "旁白";
        const speakerAsset = allSeriesAssets.find((a) => a.kind === "character" && a.name === speaker);
        const emotionLabel = EMOTION_LABELS[item.dialogueEmotion || "neutral"] || "自然平静";
        const voiceHint = speakerAsset?.voice ? `${speakerAsset.voice.label} · ${emotionLabel}` : emotionLabel;
        note = `配音：${speaker}（${voiceHint}）：「${item.dialogue}」`;
        dialogueLines.push(`镜${idx + 1} ${speaker}（${voiceHint}）：${item.dialogue}`);
      }

      const fullPrompt = item.dialogue ? `${item.prompt}\n台词：${item.dialogue}` : item.prompt;
      return this.projects.addShot(
        project.id,
        item.title,
        fullPrompt,
        item.durationSec,
        [...new Set(matchedAssetIds)],
        { note, camera, motionMode: item.motionMode },
      );
    });

    if (dialogueLines.length > 0) {
      const nextVoiceover =
        options?.replaceVoiceover || !project.voiceoverScript.trim()
          ? dialogueLines.join("\n")
          : `${project.voiceoverScript.trim()}\n${dialogueLines.join("\n")}`;
      this.projects.updateProjectScripts(project.id, { voiceoverScript: nextVoiceover });
    }

    this.events.emit({ type: "assets.updated", workspaceId: DEFAULT_WORKSPACE_ID, seriesId: series.id, at: Date.now() });
    this.events.emit({ type: "project.updated", projectId: project.id, at: Date.now() });
    return {
      model: result.model,
      createdShotsCount: createdShots.length,
      createdCharactersCount: createdAssetsCount.characters,
      createdScenesCount: createdAssetsCount.scenes,
      createdPropsCount: createdAssetsCount.props,
      extractedDialoguesCount: dialogueLines.length,
    };
  }
}
