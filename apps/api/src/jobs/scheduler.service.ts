import fs from "node:fs";
import path from "node:path";
import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import {
  evenDim,
  isTerminal,
  type Generation,
  type Job,
  type Project,
  type ProviderId,
  type Shot,
  type TimelineConfig,
} from "@sayai/contracts";
import {
  extractTailFrame,
  ffmpegInfo,
  probeVideo,
  renderDelivery,
  renderKenBurnsClip,
  renderTimelineMaster,
  type TimelineRenderAudioInput,
  type TimelineRenderVideoInput,
} from "@sayai/media";
import {
  compileShotPlan,
  decideContinuation,
  sceneLine,
  type PlanContinuation,
  type RefImage,
  type RemoteView,
  type ShotPlan,
} from "@sayai/providers";
import { getConfig, isLoopbackBase } from "../config.ts";
import { AssetsRepository } from "../database/repositories/assets.repository.ts";
import { JobsRepository } from "../database/repositories/jobs.repository.ts";
import { ProjectsRepository } from "../database/repositories/projects.repository.ts";
import { SeriesRepository } from "../database/repositories/series.repository.ts";
import { EventBusService } from "../events/event-bus.service.ts";
import { ProviderRuntimeService } from "../providers/provider-runtime.service.ts";
import { LocalStorageAdapter } from "../storage/storage.adapter.ts";

const PROVIDER_TIMEOUT_MS = 30 * 60 * 1000;
const LOCAL_TIMEOUT_MS = 20 * 60 * 1000;
const POLL_MS = 10_000;
const MAX_REMOTE_CONCURRENCY = 4;
const MAX_LOCAL_CONCURRENCY = 2;

export function providerTimeoutMs(): number {
  return PROVIDER_TIMEOUT_MS;
}

export function localTimeoutMs(): number {
  return LOCAL_TIMEOUT_MS;
}

function backoffMs(attempt: number): number {
  return Math.min(60_000, 2000 * 2 ** Math.max(0, attempt - 1));
}

function logJob(id: string, message: string) {
  console.log(`[sayai] ${id.slice(0, 8)} ${message}`);
}

@Injectable()
export class SchedulerService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private readonly activeRemote = new Set<string>();
  private readonly activeLocal = new Set<string>();

  constructor(
    @Inject(ProjectsRepository) private readonly projects: ProjectsRepository,
    @Inject(SeriesRepository) private readonly series: SeriesRepository,
    @Inject(AssetsRepository) private readonly assets: AssetsRepository,
    @Inject(JobsRepository) private readonly jobs: JobsRepository,
    @Inject(ProviderRuntimeService) private readonly providerRuntime: ProviderRuntimeService,
    @Inject(LocalStorageAdapter) private readonly storage: LocalStorageAdapter,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {}

  onModuleInit(): void {
    this.stopped = false;
    this.jobs.resetInterrupted();
    this.timer = setInterval(() => {
      this.dispatch();
    }, 400);
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private notify(job: Job | null): void {
    if (!job) return;
    this.events.emit({
      type: "job.updated",
      projectId: job.projectId,
      jobId: job.id,
      state: job.state,
      at: Date.now(),
    });
    if (job.projectId) {
      this.events.emit({ type: "project.updated", projectId: job.projectId, at: Date.now() });
    }
  }

  private dispatch(): void {
    if (this.stopped) return;
    const now = Date.now();
    const due = this.jobs.listDueJobs(40);

    for (const job of due) {
      if (this.stopped || isTerminal(job.state)) continue;
      if (this.activeRemote.has(job.id) || this.activeLocal.has(job.id)) continue;

      const isLocal = job.provider === "local";
      const pool = isLocal ? this.activeLocal : this.activeRemote;
      const limit = isLocal ? MAX_LOCAL_CONCURRENCY : MAX_REMOTE_CONCURRENCY;
      if (pool.size >= limit) continue;

      if (now >= job.timeoutAt && job.state !== "queued" && job.state !== "retry") {
        this.launch(pool, job.id, () => this.timeoutJob(job));
        continue;
      }

      if ((job.state === "queued" || job.state === "retry") && job.nextRunAt <= now) {
        const claimed = this.jobs.claimRun(job.id);
        if (claimed) {
          this.notify(claimed);
          this.launch(pool, claimed.id, () => this.runJob(claimed));
        }
        continue;
      }

      if (job.state === "polling" && job.providerTaskId && job.pollAfter <= now) {
        if (this.jobs.claimPoll(job.id, POLL_MS)) {
          this.launch(pool, job.id, () => this.pollJob(job, false));
        }
      }
    }
  }

  private launch(pool: Set<string>, id: string, task: () => Promise<void>): void {
    pool.add(id);
    void task()
      .catch((error) => {
        console.error("[sayai] 任务执行异常", id.slice(0, 8), error instanceof Error ? error.message : error);
      })
      .finally(() => {
        pool.delete(id);
      });
  }

  async ingestCallback(provider: ProviderId, body: unknown): Promise<void> {
    const adapter = this.providerRuntime.getAdapter(provider);
    if (!adapter) return;
    const taskId = adapter.extractTaskId(body);
    if (!taskId) return;
    const job = this.jobs.findJobByProviderTask(provider, taskId);
    if (!job) return;
    const view = adapter.parsePayload(body);
    await this.applyView(job, view, false);
  }

  private async timeoutJob(job: Job): Promise<void> {
    if (!job.fallbackPolled && job.providerTaskId) {
      this.jobs.markFallback(job.id);
      const fresh = this.jobs.getJob(job.id);
      if (fresh?.providerTaskId) await this.pollJob(fresh, true);
      return;
    }
    this.jobs.complete(job.id, job.generationId, "timeout", "本地等待超时，已停止查询。供应商任务可能仍在运行。");
    this.notify(this.jobs.getJob(job.id));
    logJob(job.id, "超时");
  }

  private async runJob(job: Job): Promise<void> {
    if (job.providerTaskId) {
      this.jobs.markProviderTask(job.id, job.providerTaskId, "polling");
      this.notify(this.jobs.getJob(job.id));
      await this.pollJob(job, false);
      return;
    }
    if (job.kind === "generate" || job.kind === "continue") {
      await this.runProvider(job);
    } else if (job.kind === "ken_burns") {
      await this.runKenBurns(job);
    } else if (job.kind === "deliver") {
      await this.runDeliver(job);
    } else if (job.kind === "mux") {
      await this.runMux(job);
    } else {
      this.jobs.complete(job.id, job.generationId, "failed", `未知任务类型：${job.kind}`);
      this.notify(this.jobs.getJob(job.id));
    }
  }

  private bestVideoAbs(generation: Generation): string | null {
    for (const rel of [generation.deliveryPath, generation.upscaledPath, generation.interpolatedPath, generation.videoPath]) {
      const abs = this.storage.absFrom(rel);
      if (abs && fs.existsSync(abs)) return abs;
    }
    return null;
  }

  private callbackFor(provider: ProviderId): string | null {
    const cfg = getConfig();
    if (this.providerRuntime.effectiveTransport(provider) !== "webhook" || !cfg.publicBase) return null;
    return `${cfg.publicBase}/api/callbacks/${provider}`;
  }

  private async runProvider(job: Job): Promise<void> {
    const provider = job.provider as ProviderId;
    const adapter = this.providerRuntime.getAdapter(provider);
    if (!adapter) {
      this.jobs.complete(job.id, job.generationId, "failed", `未注册的供应商：${provider}`);
      this.notify(this.jobs.getJob(job.id));
      return;
    }
    const shot = job.shotId ? this.projects.getShot(job.shotId) : null;
    const project = job.projectId ? this.projects.getProject(job.projectId) : null;
    if (!shot || !project) {
      this.jobs.complete(job.id, job.generationId, "failed", "分镜或项目已不存在");
      this.notify(this.jobs.getJob(job.id));
      return;
    }

    const modelOverride = typeof job.request?.model === "string" ? job.request.model : null;
    const runtime = this.providerRuntime.resolveRuntime(provider, modelOverride);

    const built = await this.buildPlan(job, provider, runtime.model, project, shot);
    if (!built.plan) {
      this.jobs.complete(job.id, job.generationId, "failed", built.error || "无法安排此次生成");
      this.notify(this.jobs.getJob(job.id));
      logJob(job.id, built.error || "无法安排");
      return;
    }

    const storedReq = this.storedRequest(built.plan, runtime.model);
    this.jobs.savePlan(job.id, job.generationId, storedReq, built.plan.degradations, built.plan.prompt, runtime.model);

    if (built.plan.blocking) {
      this.jobs.complete(job.id, job.generationId, "failed", built.plan.blocking);
      this.notify(this.jobs.getJob(job.id));
      return;
    }

    const ready = this.providerRuntime.readiness(provider);
    if (!ready.configured) {
      const message =
        ready.detail === "未配置"
          ? `${runtime.keyEnvName} 未配置，没有向供应商发送请求`
          : `${ready.detail}，没有向供应商发送请求`;
      this.jobs.complete(job.id, job.generationId, "failed", message);
      this.notify(this.jobs.getJob(job.id));
      logJob(job.id, message);
      return;
    }

    const callbackUrl = this.callbackFor(provider);
    const created = await adapter.createTask(runtime, built.plan, callbackUrl);
    if (!created.ok) {
      if (created.transient && job.attempt < job.maxAttempts) {
        this.jobs.scheduleRetry(job.id, Date.now() + backoffMs(job.attempt), created.message);
        this.notify(this.jobs.getJob(job.id));
        logJob(job.id, `稍后重试：${created.message}`);
        return;
      }
      this.jobs.complete(job.id, job.generationId, "failed", created.message);
      this.notify(this.jobs.getJob(job.id));
      logJob(job.id, `失败：${created.message}`);
      return;
    }

    const transport = this.providerRuntime.effectiveTransport(provider);
    this.jobs.markProviderTask(job.id, created.taskId, transport === "webhook" ? "awaiting_callback" : "polling");
    this.notify(this.jobs.getJob(job.id));
    logJob(job.id, `${transport === "webhook" ? "等待回调" : "开始轮询"} ${created.taskId}`);
  }

  private async buildPlan(
    job: Job,
    provider: ProviderId,
    model: string,
    project: Project,
    shot: Shot,
  ): Promise<{ plan: ShotPlan | null; error?: string }> {
    let continuation: PlanContinuation | null = null;
    if (job.kind === "continue") {
      const shots = this.projects.listShots(project.id);
      const index = shots.findIndex((item) => item.id === shot.id);
      if (index <= 0) return { plan: null, error: "没有上一段，不能续作" };
      const previous = this.jobs.latestVideoForShot(shots[index - 1].id);
      const local = previous ? this.bestVideoAbs(previous) : null;
      let remote = previous?.remoteVideoUrl ?? null;
      const cfg = getConfig();
      if (!remote && local && cfg.publicBase && !isLoopbackBase(cfg.publicBase)) {
        remote = this.storage.publicUrl(cfg.publicBase, local);
      }
      const ffmpeg = (await ffmpegInfo()).available;
      const decision = decideContinuation(
        {
          provider,
          remoteVideoUrl: remote,
          hasLocalVideo: Boolean(local),
          ffmpeg,
        },
        this.providerRuntime.registry,
      );
      if (decision.mode === "blocked") return { plan: null, error: decision.reason };
      if (decision.mode === "tail_frame") {
        if (!local) return { plan: null, error: decision.reason };
        const frameAbs = path.join(this.storage.rootDir, "projects", project.id, "frames", `${job.id}.png`);
        try {
          await extractTailFrame(local, frameAbs);
        } catch (error) {
          return { plan: null, error: error instanceof Error ? error.message : "抽取尾帧失败" };
        }
        continuation = { mode: "tail_frame", tailFramePath: frameAbs, reason: decision.reason };
      } else {
        continuation = { mode: "native", remoteVideoUrl: decision.remoteVideoUrl, reason: decision.reason };
      }
    }

    const gathered = this.gatherShotContext(project, shot);
    const keyframeAbs = shot.keyframePath ? this.storage.absFrom(shot.keyframePath) : null;
    const validKeyframe = keyframeAbs && fs.existsSync(keyframeAbs) ? keyframeAbs : null;
    const plan = compileShotPlan(
      {
        provider,
        model,
        freePrompt: project.freePrompt,
        shotPrompt: shot.prompt,
        directorScript: project.directorScript,
        shotNote: shot.note,
        voiceoverScript: project.voiceoverScript,
        sceneText: gathered.sceneText,
        styleText: gathered.styleText,
        camera: shot.camera || project.camera,
        durationSec: shot.durationSec,
        delivery: project.delivery,
        refs: gathered.refs,
        keyframePath: validKeyframe,
        continuation,
        hasVoiceAudio: this.projects.listAudio(project.id).length > 0,
        transport: this.providerRuntime.effectiveTransport(provider),
      },
      this.providerRuntime.registry,
    );
    return { plan };
  }

  private gatherShotContext(project: Project, shot: Shot) {
    const series = this.series.getOrDefault(project.seriesId);
    const assets = this.assets.list(project.workspaceId, series.id);
    const refs: RefImage[] = [];
    const styles: string[] = [];
    const props: string[] = [];
    const sceneBits: string[] = [];

    if (series.stylePrompt.trim()) {
      styles.push(series.stylePrompt.trim());
    }

    const shotRefs = shot.assetRefs.length
      ? shot.assetRefs
      : shot.assetIds.map((assetId) => ({ assetId, variantId: null }));

    const pushAngles = (angles: { label: string; path: string }[], prefix: string, desc: string) => {
      for (const angle of angles) {
        const abs = this.storage.absFrom(angle.path);
        let bytes = -1;
        if (abs) {
          try {
            bytes = fs.statSync(abs).size;
          } catch {
            bytes = -1;
          }
        }
        refs.push({
          path: abs || angle.path,
          label: `${prefix}·${angle.label}`,
          description: desc,
          bytes,
        });
      }
    };

    for (const ref of shotRefs) {
      const asset = assets.find((item) => item.id === ref.assetId);
      if (!asset) continue;
      const variant = ref.variantId ? asset.variants.find((v) => v.id === ref.variantId) ?? null : null;
      const combinedDesc = [asset.description, variant ? `装束/状态（${variant.name}）：${variant.description}` : ""]
        .filter(Boolean)
        .join("；");
      const blurb = [asset.name, combinedDesc].filter(Boolean).join("：");

      if (asset.kind === "style" && blurb) styles.push(blurb);
      if (asset.kind === "prop" && blurb) props.push(blurb);
      if (asset.kind === "scene") {
        const metaParts = asset.sceneMeta
          ? [asset.sceneMeta.timeOfDay, asset.sceneMeta.lighting, asset.sceneMeta.ambience ? `环境音：${asset.sceneMeta.ambience}` : ""]
              .filter(Boolean)
              .join("，")
          : "";
        const sceneStr = [asset.name, metaParts, asset.description].filter(Boolean).join("，");
        if (sceneStr) sceneBits.push(sceneStr);
      }

      if (variant && variant.angles.length > 0) {
        pushAngles(variant.angles, `${asset.name}(${variant.name})`, combinedDesc);
      }
      pushAngles(asset.angles, asset.name, combinedDesc);
    }

    const defined = project.scenes.find((scene) => scene.id === shot.sceneId) ?? null;
    const parts = [sceneLine(defined), sceneBits.join("；"), props.length ? `道具：${props.join("；")}` : ""].filter(
      Boolean,
    );
    return {
      refs,
      sceneText: parts.length ? parts.join("。") : null,
      styleText: styles.length ? styles.join("；") : null,
    };
  }

  private async runKenBurns(job: Job): Promise<void> {
    const shot = job.shotId ? this.projects.getShot(job.shotId) : null;
    const project = job.projectId ? this.projects.getProject(job.projectId) : null;
    if (!shot || !project || !job.generationId) {
      this.jobs.complete(job.id, job.generationId, "failed", "分镜或项目已不存在");
      this.notify(this.jobs.getJob(job.id));
      return;
    }
    const keyframeAbs = this.storage.absFrom(shot.keyframePath);
    if (!keyframeAbs || !fs.existsSync(keyframeAbs)) {
      this.jobs.complete(job.id, job.generationId, "failed", "缺少首帧定妆图，无法渲染 2.5D 静态运镜");
      this.notify(this.jobs.getJob(job.id));
      return;
    }

    const move = shot.camera?.move || project.camera?.move || "push";
    const videoRel = `projects/${project.id}/clips/${job.generationId}.mp4`;
    const videoAbs = path.join(this.storage.rootDir, videoRel);

    this.jobs.savePlan(
      job.id,
      job.generationId,
      { mode: "ken_burns", move, duration: shot.durationSec, keyframePath: shot.keyframePath },
      [],
      `2.5D 本地静态运镜（${move}，${shot.durationSec}s）`,
      "ken-burns-2.5d",
    );

    try {
      await renderKenBurnsClip({
        imagePath: keyframeAbs,
        output: videoAbs,
        width: evenDim(project.delivery.width, 1920),
        height: evenDim(project.delivery.height, 1080),
        fps: project.delivery.fps || 30,
        durationSec: shot.durationSec || 5,
        move,
      });
      this.jobs.completeGenerationVideo({
        jobId: job.id,
        generationId: job.generationId,
        shotId: shot.id,
        videoPath: videoRel,
        lastFramePath: shot.keyframePath,
        remoteVideoUrl: null,
      });
      this.notify(this.jobs.getJob(job.id));
      logJob(job.id, `2.5D 静态运镜完成 ${videoRel}`);
    } catch (error) {
      this.jobs.complete(job.id, job.generationId, "failed", error instanceof Error ? error.message : "2.5D 运镜渲染失败");
      this.notify(this.jobs.getJob(job.id));
    }
  }

  private storedRequest(plan: ShotPlan, model: string) {
    return {
      model,
      prompt: plan.prompt,
      duration: plan.duration,
      ratio: plan.ratio,
      resolution: plan.resolution,
      generateAudio: plan.generateAudio,
      cameraFixed: plan.cameraFixed,
      continuationMode: plan.continuationMode,
      continuationReason: plan.continuationReason,
      remoteVideoUrl: plan.remoteVideoUrl,
      referenceTaskType: plan.referenceTaskType,
      images: plan.images.map((image) => ({
        role: image.role,
        label: image.label,
        path: path.isAbsolute(image.path) ? this.storage.relFrom(image.path) : image.path,
      })),
    };
  }

  private async pollJob(job: Job, finalAttempt: boolean): Promise<void> {
    if (!job.providerTaskId) return;
    const adapter = this.providerRuntime.getAdapter(job.provider);
    if (!adapter) return;
    const runtime = this.providerRuntime.resolveRuntime(job.provider);
    const view = await adapter.pollTask(runtime, job.providerTaskId);
    await this.applyView(job, view, finalAttempt);
  }

  private async applyView(job: Job, view: RemoteView, finalAttempt: boolean): Promise<void> {
    const current = this.jobs.getJob(job.id);
    if (!current || isTerminal(current.state)) return;
    if (view.kind === "succeeded") {
      await this.succeedFromUrl(current, view.videoUrl, view.lastFrameUrl || null);
      return;
    }
    if (view.kind === "failed") {
      this.jobs.complete(current.id, current.generationId, "failed", view.message);
      this.notify(this.jobs.getJob(current.id));
      logJob(current.id, view.message);
      return;
    }
    if (finalAttempt) {
      this.jobs.complete(
        current.id,
        current.generationId,
        "timeout",
        "本地等待超时，已停止查询。供应商任务可能仍在运行。",
      );
      this.notify(this.jobs.getJob(current.id));
      return;
    }
    if (view.kind === "transient") {
      if (current.attempt < current.maxAttempts) {
        this.jobs.scheduleRetry(current.id, Date.now() + backoffMs(current.attempt), view.message);
      } else {
        this.jobs.complete(current.id, current.generationId, "failed", view.message);
      }
      this.notify(this.jobs.getJob(current.id));
    }
  }

  private async downloadFile(url: string, targetAbs: string): Promise<void> {
    const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!res.ok) throw new Error(`下载成片失败（HTTP ${res.status}）`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 128) throw new Error("下载到的视频文件为空或已损坏");
    fs.mkdirSync(path.dirname(targetAbs), { recursive: true });
    fs.writeFileSync(targetAbs, buf);
  }

  private async succeedFromUrl(job: Job, videoUrl: string, lastFrameUrl: string | null): Promise<void> {
    if (!job.projectId || !job.shotId || !job.generationId) {
      this.jobs.complete(job.id, job.generationId, "failed", "任务缺少项目或分镜关联");
      this.notify(this.jobs.getJob(job.id));
      return;
    }
    const videoRel = `projects/${job.projectId}/clips/${job.generationId}.mp4`;
    const videoAbs = path.join(this.storage.rootDir, videoRel);
    try {
      await this.downloadFile(videoUrl, videoAbs);
    } catch (error) {
      this.jobs.complete(job.id, job.generationId, "failed", error instanceof Error ? error.message : "下载成片失败");
      this.notify(this.jobs.getJob(job.id));
      return;
    }

    let lastFrameRel: string | null = null;
    if (lastFrameUrl) {
      const frameRel = `projects/${job.projectId}/frames/${job.generationId}-last.png`;
      try {
        await this.downloadFile(lastFrameUrl, path.join(this.storage.rootDir, frameRel));
        lastFrameRel = frameRel;
      } catch {
        lastFrameRel = null;
      }
    }
    if (!lastFrameRel && (await ffmpegInfo()).available) {
      const frameRel = `projects/${job.projectId}/frames/${job.generationId}-last.png`;
      try {
        await extractTailFrame(videoAbs, path.join(this.storage.rootDir, frameRel));
        lastFrameRel = frameRel;
      } catch {
        lastFrameRel = null;
      }
    }

    this.jobs.completeGenerationVideo({
      jobId: job.id,
      generationId: job.generationId,
      shotId: job.shotId,
      videoPath: videoRel,
      lastFramePath: lastFrameRel,
      remoteVideoUrl: videoUrl,
    });
    this.notify(this.jobs.getJob(job.id));
    logJob(job.id, `完成 ${videoRel}`);
  }

  private async runDeliver(job: Job): Promise<void> {
    const generation = job.generationId ? this.jobs.getGeneration(job.generationId) : null;
    const project = job.projectId ? this.projects.getProject(job.projectId) : null;
    if (!generation || !project) {
      this.jobs.complete(job.id, job.generationId, "failed", "成片或项目已不存在");
      this.notify(this.jobs.getJob(job.id));
      return;
    }
    const inputAbs = this.storage.absFrom(generation.videoPath);
    if (!inputAbs || !fs.existsSync(inputAbs)) {
      this.jobs.complete(job.id, job.generationId, "failed", "没有本地源视频，无法交付处理");
      this.notify(this.jobs.getJob(job.id));
      return;
    }
    const outRel = `projects/${project.id}/deliveries/${generation.id}-${Date.now()}.mp4`;
    const outAbs = path.join(this.storage.rootDir, outRel);
    try {
      const result = await renderDelivery({
        input: inputAbs,
        output: outAbs,
        width: evenDim(project.delivery.width, 1920),
        height: evenDim(project.delivery.height, 1080),
        fps: project.delivery.fps || 30,
        scale: job.request?.scale !== false,
        interpolate: job.request?.interpolate !== false,
      });
      this.jobs.setDeliveryOutput(generation.id, outRel, result.degradations);
      this.jobs.complete(job.id, null, "succeeded", null, outRel, result.degradations);
      this.notify(this.jobs.getJob(job.id));
      logJob(job.id, `交付完成 ${outRel}`);
    } catch (error) {
      this.jobs.complete(job.id, null, "failed", error instanceof Error ? error.message : "交付处理失败");
      this.notify(this.jobs.getJob(job.id));
    }
  }

  private async runMux(job: Job): Promise<void> {
    const project = job.projectId ? this.projects.getProject(job.projectId) : null;
    if (!project) {
      this.jobs.complete(job.id, null, "failed", "项目已不存在");
      this.notify(this.jobs.getJob(job.id));
      return;
    }

    const timelineReq = job.request?.timeline as TimelineConfig | undefined;
    const videoInputs: TimelineRenderVideoInput[] = [];
    const audioInputs: TimelineRenderAudioInput[] = [];
    const usedGenerationIds: string[] = [];
    let primaryAudioId: string | null = null;

    if (timelineReq && Array.isArray(timelineReq.clips) && timelineReq.clips.length > 0) {
      for (const clip of timelineReq.clips) {
        const genId = clip.generationId || this.projects.getShot(clip.shotId)?.selectedGenerationId;
        if (!genId) continue;
        const gen = this.jobs.getGeneration(genId);
        const abs = gen ? this.bestVideoAbs(gen) : null;
        if (!abs) continue;
        usedGenerationIds.push(gen!.id);
        videoInputs.push({
          path: abs,
          trimStartSec: clip.trimStartSec,
          trimEndSec: clip.trimEndSec,
        });
      }
      for (const audioClip of timelineReq.audioClips || []) {
        const track = this.projects.getAudio(audioClip.audioId);
        const abs = track ? this.storage.absFrom(track.path) : null;
        if (!abs || !fs.existsSync(abs)) continue;
        if (!primaryAudioId) primaryAudioId = track!.id;
        audioInputs.push({
          path: abs,
          startSec: audioClip.startSec,
          volume: audioClip.volume,
          muted: audioClip.muted,
        });
      }
    } else {
      const generationIds: string[] = Array.isArray(job.request?.generationIds) ? (job.request.generationIds as string[]) : [];
      for (const genId of generationIds) {
        const gen = this.jobs.getGeneration(genId);
        const abs = gen ? this.bestVideoAbs(gen) : null;
        if (abs && gen) {
          usedGenerationIds.push(gen.id);
          videoInputs.push({ path: abs });
        }
      }
      const audioId = typeof job.request?.audioId === "string" ? job.request.audioId : null;
      if (audioId) {
        const track = this.projects.getAudio(audioId);
        const abs = track ? this.storage.absFrom(track.path) : null;
        if (abs && fs.existsSync(abs)) {
          primaryAudioId = track!.id;
          audioInputs.push({ path: abs });
        }
      }
    }

    if (!videoInputs.length) {
      this.jobs.complete(job.id, null, "failed", "选中的分镜还没有本地成片，无法合成母版");
      this.notify(this.jobs.getJob(job.id));
      return;
    }

    const degradations = [];
    try {
      const fpsList = await Promise.all(videoInputs.map((v) => probeVideo(v.path).then((p) => p.fps).catch(() => 0)));
      const targetFps = project.delivery.fps || 30;
      if (fpsList.some((fps) => fps > 0 && Math.abs(fps - targetFps) > 0.5)) {
        degradations.push({
          code: "mux_fps_align",
          field: "fps",
          message: `各段帧率与交付规格 ${targetFps} fps 不一致，合成时使用 fps 滤镜对齐（非运动插帧）`,
        });
      }
    } catch {
      /* ignore probe errors */
    }

    const outRel = `projects/${project.id}/masters/master-${Date.now()}.mp4`;
    const outAbs = path.join(this.storage.rootDir, outRel);
    try {
      await renderTimelineMaster({
        videos: videoInputs,
        audios: audioInputs,
        output: outAbs,
        width: evenDim(project.delivery.width, 1920),
        height: evenDim(project.delivery.height, 1080),
        fps: project.delivery.fps || 30,
      });
      this.projects.addMaster(project.id, outRel, usedGenerationIds, primaryAudioId);
      this.jobs.complete(job.id, null, "succeeded", null, outRel, degradations);
      this.notify(this.jobs.getJob(job.id));
      logJob(job.id, `母版合成完成 ${outRel}`);
    } catch (error) {
      this.jobs.complete(job.id, null, "failed", error instanceof Error ? error.message : "母版合成失败");
      this.notify(this.jobs.getJob(job.id));
    }
  }
}
