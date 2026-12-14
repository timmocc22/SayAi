import { Body, Controller, HttpException, Inject, Param, Post } from "@nestjs/common";
import { asString, isId, isTerminal } from "@sayai/contracts";
import { JobsRepository } from "../../database/repositories/jobs.repository.ts";
import { ProjectsRepository } from "../../database/repositories/projects.repository.ts";
import { EventBusService } from "../../events/event-bus.service.ts";
import { localTimeoutMs, providerTimeoutMs, SchedulerService } from "../../jobs/scheduler.service.ts";
import { ProviderRuntimeService } from "../../providers/provider-runtime.service.ts";

function fail(status: number, message: string): never {
  throw new HttpException({ error: message }, status);
}

@Controller("api")
export class GenerationController {
  constructor(
    @Inject(ProjectsRepository) private readonly projects: ProjectsRepository,
    @Inject(JobsRepository) private readonly jobs: JobsRepository,
    @Inject(ProviderRuntimeService) private readonly providerRuntime: ProviderRuntimeService,
    @Inject(SchedulerService) private readonly scheduler: SchedulerService,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {}

  @Post("projects/:id/generate-batch")
  generateBatch(
    @Param("id") id: string,
    @Body() body: { provider?: string; model?: string; shotIds?: string[]; onlyPending?: boolean },
  ) {
    const project = isId(id) ? this.projects.getProject(id) : null;
    if (!project) fail(404, "项目不存在");

    const shots = this.projects.listShots(project.id);
    const filterIds = Array.isArray(body?.shotIds)
      ? new Set(body.shotIds.filter((item): item is string => typeof item === "string" && isId(item)))
      : null;
    const targets = filterIds ? shots.filter((shot) => filterIds.has(shot.id)) : shots;

    const onlyPending = body?.onlyPending !== false;
    const activeShotIds = new Set(
      this.jobs
        .listJobsByProject(project.id)
        .filter((job) => !isTerminal(job.state) && Boolean(job.shotId))
        .map((job) => job.shotId as string),
    );
    const completedShotIds = new Set(
      this.jobs
        .listGenerationsByProject(project.id)
        .filter((gen) => Boolean(gen.videoPath))
        .map((gen) => gen.shotId),
    );

    const provider = asString(body?.provider, 60);
    const model = asString(body?.model, 120).trim() || null;

    const submitted: { shotId: string; jobId: string }[] = [];
    const skipped: { shotId: string; title: string; reason: string }[] = [];

    for (const shot of targets) {
      if (activeShotIds.has(shot.id)) {
        skipped.push({ shotId: shot.id, title: shot.title, reason: "已有任务在执行中" });
        continue;
      }
      if (onlyPending && completedShotIds.has(shot.id)) {
        skipped.push({ shotId: shot.id, title: shot.title, reason: "已生成成片" });
        continue;
      }

      if (shot.motionMode === "ken_burns") {
        if (!shot.keyframePath) {
          skipped.push({ shotId: shot.id, title: shot.title, reason: "缺少首帧定妆图" });
          continue;
        }
        const result = this.jobs.enqueueGeneration({
          projectId: shot.projectId,
          shotId: shot.id,
          provider: "local",
          model: "ken-burns-2.5d",
          kind: "ken_burns",
          timeoutMs: localTimeoutMs(),
        });
        this.events.emit({
          type: "job.updated",
          projectId: shot.projectId,
          jobId: result.job.id,
          state: result.job.state,
          at: Date.now(),
        });
        submitted.push({ shotId: shot.id, jobId: result.job.id });
        continue;
      }

      if (!this.providerRuntime.hasProvider(provider)) {
        const names = this.providerRuntime
          .listAdapters()
          .map((item) => item.id)
          .join(" / ");
        fail(400, `不支持的视频供应商，可选：${names}`);
      }

      const result = this.jobs.enqueueGeneration({
        projectId: shot.projectId,
        shotId: shot.id,
        provider,
        model,
        kind: "generate",
        timeoutMs: providerTimeoutMs(),
      });
      this.events.emit({
        type: "job.updated",
        projectId: shot.projectId,
        jobId: result.job.id,
        state: result.job.state,
        at: Date.now(),
      });
      submitted.push({ shotId: shot.id, jobId: result.job.id });
    }

    return { submitted: submitted.length, items: submitted, skipped };
  }

  @Post("shots/:id/generate")
  generate(@Param("id") id: string, @Body() body: { provider?: string; model?: string }) {
    return this.enqueue(id, "generate", body?.provider, body?.model);
  }

  @Post("shots/:id/continue")
  continueShot(@Param("id") id: string, @Body() body: { provider?: string; model?: string }) {
    return this.enqueue(id, "continue", body?.provider, body?.model);
  }

  @Post("shots/:id/render-static")
  renderStatic(@Param("id") id: string) {
    const existing = isId(id) ? this.projects.getShot(id) : null;
    if (!existing) fail(404, "分镜不存在");
    if (!existing.keyframePath) fail(400, "请先为该分镜上传首帧定妆图，再执行 2.5D 静态运镜渲染");
    const result = this.jobs.enqueueGeneration({
      projectId: existing.projectId,
      shotId: existing.id,
      provider: "local",
      model: "ken-burns-2.5d",
      kind: "ken_burns",
      timeoutMs: localTimeoutMs(),
    });
    this.events.emit({
      type: "job.updated",
      projectId: existing.projectId,
      jobId: result.job.id,
      state: result.job.state,
      at: Date.now(),
    });
    return result;
  }

  @Post("shots/:id/select")
  selectGeneration(@Param("id") id: string, @Body() body: { generationId?: string }) {
    const generationId = asString(body?.generationId, 80);
    if (!isId(id) || !isId(generationId) || !this.projects.setSelectedGeneration(id, generationId)) {
      fail(400, "无法选用该版本");
    }
    const shot = this.projects.getShot(id);
    if (shot) {
      this.events.emit({ type: "project.updated", projectId: shot.projectId, at: Date.now() });
    }
    return { ok: true };
  }

  @Post("generations/:id/deliver")
  deliver(@Param("id") id: string, @Body() body: { scale?: boolean; interpolate?: boolean }) {
    const generation = isId(id) ? this.jobs.getGeneration(id) : null;
    if (!generation) fail(404, "成片版本不存在");
    const job = this.jobs.enqueueLocal({
      projectId: generation.projectId,
      shotId: generation.shotId,
      generationId: generation.id,
      kind: "deliver",
      request: { scale: body?.scale !== false, interpolate: body?.interpolate !== false },
      timeoutMs: localTimeoutMs(),
    });
    this.events.emit({ type: "job.updated", projectId: generation.projectId, jobId: job.id, state: job.state, at: Date.now() });
    return { job };
  }

  @Post("jobs/:id/cancel")
  cancelJob(@Param("id") id: string) {
    if (!isId(id)) fail(400, "任务编号格式无效");
    const cancelled = this.jobs.cancelJob(id);
    if (!cancelled) fail(400, "任务不存在或已处于终态");
    this.events.emit({
      type: "job.updated",
      projectId: cancelled.projectId,
      jobId: cancelled.id,
      state: cancelled.state,
      at: Date.now(),
    });
    return { job: cancelled };
  }

  @Post("jobs/:id/retry")
  retryJob(@Param("id") id: string) {
    if (!isId(id)) fail(400, "任务编号格式无效");
    const existing = this.jobs.getJob(id);
    if (!existing) fail(404, "任务不存在");
    const timeout = existing.provider === "local" ? localTimeoutMs() : providerTimeoutMs();
    const retried = this.jobs.retryJob(id, timeout);
    if (!retried) fail(400, "仅失败、超时或已取消的任务可以重试");
    this.events.emit({
      type: "job.updated",
      projectId: retried.projectId,
      jobId: retried.id,
      state: retried.state,
      at: Date.now(),
    });
    return { job: retried };
  }

  @Post("callbacks/:provider")
  async callback(@Param("provider") provider: string, @Body() body: unknown) {
    const adapter = this.providerRuntime.getAdapter(provider);
    if (!adapter) fail(404, "未注册该供应商回调接口");
    if (adapter.handleCallbackChallenge) {
      const challenge = adapter.handleCallbackChallenge(body);
      if (challenge !== null) return challenge;
    }
    await this.scheduler.ingestCallback(provider, body);
    return { ok: true };
  }

  private enqueue(id: string, kind: string, providerValue: unknown, modelValue: unknown) {
    const existing = isId(id) ? this.projects.getShot(id) : null;
    if (!existing) fail(404, "分镜不存在");
    const provider = asString(providerValue, 60);
    if (!this.providerRuntime.hasProvider(provider)) {
      const names = this.providerRuntime
        .listAdapters()
        .map((item) => item.id)
        .join(" / ");
      fail(400, `不支持的视频供应商，可选：${names}`);
    }
    const model = asString(modelValue, 120).trim() || null;
    const result = this.jobs.enqueueGeneration({
      projectId: existing.projectId,
      shotId: existing.id,
      provider,
      model,
      kind,
      timeoutMs: providerTimeoutMs(),
    });
    this.events.emit({
      type: "job.updated",
      projectId: existing.projectId,
      jobId: result.job.id,
      state: result.job.state,
      at: Date.now(),
    });
    return result;
  }
}
