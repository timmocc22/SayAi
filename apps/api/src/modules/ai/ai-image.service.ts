import fs from "node:fs";
import { HttpException, Inject, Injectable } from "@nestjs/common";
import { dataUriFromFile, generateMiniMaxImage, nearestRatio } from "@sayai/providers";
import { AssetsRepository } from "../../database/repositories/assets.repository.ts";
import { ProjectsRepository } from "../../database/repositories/projects.repository.ts";
import { SeriesRepository } from "../../database/repositories/series.repository.ts";
import { EventBusService } from "../../events/event-bus.service.ts";
import { extForMime } from "../../files.ts";
import { ProviderRuntimeService } from "../../providers/provider-runtime.service.ts";
import { LocalStorageAdapter } from "../../storage/storage.adapter.ts";

@Injectable()
export class AiImageService {
  constructor(
    @Inject(ProjectsRepository) private readonly projects: ProjectsRepository,
    @Inject(SeriesRepository) private readonly series: SeriesRepository,
    @Inject(AssetsRepository) private readonly assets: AssetsRepository,
    @Inject(ProviderRuntimeService) private readonly providerRuntime: ProviderRuntimeService,
    @Inject(LocalStorageAdapter) private readonly storage: LocalStorageAdapter,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {}

  async generateProjectKeyframesBatch(
    projectId: string,
    options?: { onlyMissing?: boolean; shotIds?: string[] },
  ) {
    const project = this.projects.getProject(projectId);
    if (!project) throw new HttpException({ error: "分集不存在" }, 404);

    const allShots = this.projects.listShots(project.id);
    const filterSet = options?.shotIds?.length ? new Set(options.shotIds) : null;
    const targets = filterSet ? allShots.filter((s) => filterSet.has(s.id)) : allShots;
    const onlyMissing = options?.onlyMissing !== false;

    const queue = targets.filter((shot) => !(onlyMissing && shot.keyframePath));
    const skippedCount = targets.length - queue.length;
    if (queue.length === 0) {
      return { generated: 0, failed: 0, skipped: skippedCount, errors: [] as { shotId: string; title: string; error: string }[] };
    }

    // 控制并发度为 3，兼顾生图速度与供应商限流安全
    const concurrency = Math.min(3, queue.length);
    let cursor = 0;
    let generated = 0;
    const errors: { shotId: string; title: string; error: string }[] = [];

    const worker = async () => {
      while (cursor < queue.length) {
        const current = queue[cursor];
        cursor += 1;
        if (!current) break;
        try {
          await this.generateShotKeyframe(current.id);
          generated += 1;
        } catch (error) {
          const message =
            error instanceof HttpException
              ? typeof error.getResponse() === "object" && error.getResponse() !== null && "error" in (error.getResponse() as Record<string, unknown>)
                ? String((error.getResponse() as Record<string, unknown>).error)
                : error.message
              : error instanceof Error
                ? error.message
                : "首帧生成失败";
          errors.push({ shotId: current.id, title: current.title, error: message });
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    return { generated, failed: errors.length, skipped: skippedCount, errors };
  }

  async generateShotKeyframe(shotId: string, customPrompt?: string) {
    const shot = this.projects.getShot(shotId);
    if (!shot) throw new HttpException({ error: "分镜不存在" }, 404);
    const project = this.projects.getProject(shot.projectId);
    if (!project) throw new HttpException({ error: "分集不存在" }, 404);

    const series = this.series.getOrDefault(project.seriesId);
    const seriesAssets = this.assets.list(project.workspaceId, series.id);
    const bound = seriesAssets.filter((a) => shot.assetIds.includes(a.id));

    let subjectRefDataUrl: string | null = null;
    const charAsset = bound.find((a) => a.kind === "character" && a.angles.length > 0);
    if (charAsset) {
      const abs = this.storage.absFrom(charAsset.angles[0].path);
      if (abs && fs.existsSync(abs)) subjectRefDataUrl = dataUriFromFile(abs);
    }

    const prompt = [
      series.stylePrompt,
      project.freePrompt,
      ...bound.map((a) => `${a.name}（${a.description}）`),
      customPrompt?.trim() || shot.prompt || shot.title,
    ]
      .filter(Boolean)
      .join("，");

    const runtime = this.providerRuntime.resolveRuntime("minimax");
    const ratio = nearestRatio(project.delivery.width, project.delivery.height);
    const result = await generateMiniMaxImage(runtime, {
      prompt: prompt || "电影感分镜定妆画面",
      aspectRatio: ratio,
      subjectReferenceDataUrl: subjectRefDataUrl,
    });
    if (!result.ok) throw new HttpException({ error: result.message }, 400);

    const relPath = `projects/${project.id}/keyframes/ai-${shot.id}-${Date.now()}${extForMime(result.mime)}`;
    this.storage.writeBuffer(relPath, result.data);
    if (shot.keyframePath) this.storage.remove(shot.keyframePath);
    const updated = this.projects.setShotKeyframe(shot.id, relPath);
    this.events.emit({ type: "project.updated", projectId: project.id, at: Date.now() });
    return { shot: updated, model: result.model };
  }

  async generateAssetReference(assetId: string, angleLabel = "AI 定妆图") {
    const asset = this.assets.get(assetId);
    if (!asset) throw new HttpException({ error: "资产不存在" }, 404);
    const series = asset.seriesId ? this.series.get(asset.seriesId) : null;

    const roleDirective =
      asset.kind === "character"
        ? "单人半身角色定妆特写，居中构图，精致五官与清晰服饰细节，干净氛围光影背景，画面完整无拼贴"
        : asset.kind === "scene"
          ? "宏大场景空镜概念画，广角构图，强纵深与氛围光影，画面中无人物"
          : asset.kind === "prop"
            ? "精细特写道具概念图，突出外形结构、光影质感与史诗气场"
            : "单幅风格概念插画，清晰展现核心画风、笔触与光影色调";

    const prompt = [
      series?.stylePrompt || "",
      roleDirective,
      `${asset.name}：${asset.description}`,
      asset.sceneMeta ? [asset.sceneMeta.timeOfDay, asset.sceneMeta.lighting].filter(Boolean).join("，") : "",
    ]
      .filter(Boolean)
      .join("，");

    const runtime = this.providerRuntime.resolveRuntime("minimax");
    const result = await generateMiniMaxImage(runtime, {
      prompt: prompt || asset.name,
      aspectRatio: asset.kind === "scene" || asset.kind === "style" ? "16:9" : "3:4",
    });
    if (!result.ok) throw new HttpException({ error: result.message }, 400);

    const relPath = `assets/${asset.id}/ai-${Date.now()}${extForMime(result.mime)}`;
    this.storage.writeBuffer(relPath, result.data);
    const updated = this.assets.addAngle(asset.id, { label: angleLabel, path: relPath });
    this.events.emit({
      type: "assets.updated",
      workspaceId: asset.workspaceId,
      seriesId: asset.seriesId,
      at: Date.now(),
    });
    return { asset: updated, model: result.model };
  }
}
