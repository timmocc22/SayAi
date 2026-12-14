import { Body, Controller, Delete, Get, HttpException, Inject, Param, Post, Put } from "@nestjs/common";
import { asDraft, asString, asTimeline, isId, type ProjectBundle } from "@sayai/contracts";
import { AssetsRepository } from "../../database/repositories/assets.repository.ts";
import { ClipsRepository } from "../../database/repositories/clips.repository.ts";
import { JobsRepository } from "../../database/repositories/jobs.repository.ts";
import { ProjectsRepository } from "../../database/repositories/projects.repository.ts";
import { SeriesRepository } from "../../database/repositories/series.repository.ts";
import { EventBusService } from "../../events/event-bus.service.ts";
import { decodeDataUrl, extForMime } from "../../files.ts";
import { localTimeoutMs } from "../../jobs/scheduler.service.ts";
import { LocalStorageAdapter } from "../../storage/storage.adapter.ts";

function fail(status: number, message: string): never {
  throw new HttpException({ error: message }, status);
}

@Controller("api")
export class ProjectsController {
  constructor(
    @Inject(ProjectsRepository) private readonly projects: ProjectsRepository,
    @Inject(SeriesRepository) private readonly series: SeriesRepository,
    @Inject(AssetsRepository) private readonly assets: AssetsRepository,
    @Inject(ClipsRepository) private readonly clips: ClipsRepository,
    @Inject(JobsRepository) private readonly jobs: JobsRepository,
    @Inject(LocalStorageAdapter) private readonly storage: LocalStorageAdapter,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {}

  private buildBundle(projectId: string): ProjectBundle | null {
    const project = this.projects.getProject(projectId);
    if (!project) return null;
    const series = this.series.getOrDefault(project.seriesId);
    const episodes = this.projects.listEpisodesBySeries(series.id);
    return {
      series,
      episodes,
      project,
      shots: this.projects.listShots(projectId),
      generations: this.jobs.listGenerationsByProject(projectId),
      jobs: this.jobs.listJobsByProject(projectId),
      audio: this.projects.listAudio(projectId),
      masters: this.projects.listMasters(projectId),
      assets: this.assets.list(project.workspaceId, series.id),
      clips: this.clips.listBySeries(series.id),
      history: this.projects.listHistory(projectId),
    };
  }

  @Get("projects")
  listProjects() {
    return { projects: this.projects.listProjects() };
  }

  @Post("projects")
  createProject(@Body() body: { name?: string }) {
    const project = this.projects.createProject(asString(body?.name, 80) || "未命名项目");
    this.events.emit({ type: "project.updated", projectId: project.id, at: Date.now() });
    return { project };
  }

  @Delete("projects/:id")
  deleteProject(@Param("id") id: string) {
    if (!isId(id)) fail(400, "项目编号格式无效");
    if (!this.projects.deleteProject(id)) fail(404, "项目不存在");
    return { ok: true };
  }

  @Get("projects/:id")
  getBundle(@Param("id") id: string) {
    if (!isId(id)) fail(400, "项目编号格式无效");
    const bundle = this.buildBundle(id);
    if (!bundle) fail(404, "项目不存在");
    return bundle;
  }

  @Put("projects/:id/draft")
  saveDraft(@Param("id") id: string, @Body() body: unknown) {
    if (!isId(id)) fail(400, "项目编号格式无效");
    const saved = this.projects.saveDraft(id, asDraft(body));
    if (!saved) fail(404, "项目不存在");
    this.events.emit({ type: "project.updated", projectId: id, at: Date.now() });
    return { project: saved, savedAt: saved.draftSavedAt, history: this.projects.listHistory(id) };
  }

  @Put("projects/:id/timeline")
  saveTimeline(@Param("id") id: string, @Body() body: unknown) {
    if (!isId(id)) fail(400, "项目编号格式无效");
    const saved = this.projects.saveTimeline(id, asTimeline(body));
    if (!saved) fail(404, "项目不存在");
    this.events.emit({ type: "project.updated", projectId: id, at: Date.now() });
    return { project: saved };
  }

  @Post("projects/:id/history/:historyId/restore")
  restoreHistory(@Param("id") id: string, @Param("historyId") historyId: string) {
    if (!isId(id) || !isId(historyId)) fail(400, "编号格式无效");
    const draft = this.projects.restoreHistory(id, historyId);
    if (!draft) fail(404, "未找到该历史版本");
    const saved = this.projects.saveDraft(id, draft);
    if (!saved) fail(404, "项目不存在");
    this.events.emit({ type: "project.updated", projectId: id, at: Date.now() });
    return this.buildBundle(id);
  }

  @Post("projects/:id/shots")
  addShot(@Param("id") id: string, @Body() body: { title?: string; prompt?: string; durationSec?: number }) {
    if (!isId(id) || !this.projects.getProject(id)) fail(404, "项目不存在");
    const count = this.projects.listShots(id).length + 1;
    const duration = Number(body?.durationSec);
    const shot = this.projects.addShot(
      id,
      asString(body?.title, 80) || `分镜 ${count}`,
      asString(body?.prompt, 8000),
      Number.isFinite(duration) ? Math.min(60, Math.max(1, duration)) : 5,
    );
    this.events.emit({ type: "project.updated", projectId: id, at: Date.now() });
    return { shot };
  }

  @Post("projects/:id/shots/batch")
  batchAddShots(@Param("id") id: string, @Body() body: { items?: { title?: string; prompt?: string; durationSec?: number }[] }) {
    if (!isId(id) || !this.projects.getProject(id)) fail(404, "项目不存在");
    const items = Array.isArray(body?.items) ? body.items.slice(0, 50) : [];
    if (!items.length) fail(400, "请提供至少一个分镜条目");
    const baseCount = this.projects.listShots(id).length;
    const created = items.map((item, idx) => {
      const duration = Number(item?.durationSec);
      return this.projects.addShot(
        id,
        asString(item?.title, 80) || `分镜 ${baseCount + idx + 1}`,
        asString(item?.prompt, 8000),
        Number.isFinite(duration) ? Math.min(60, Math.max(1, duration)) : 5,
      );
    });
    this.events.emit({ type: "project.updated", projectId: id, at: Date.now() });
    return { shots: created };
  }

  @Delete("shots/:id")
  deleteShot(@Param("id") id: string) {
    if (!isId(id)) fail(400, "分镜编号格式无效");
    const shot = this.projects.getShot(id);
    if (!shot || !this.projects.deleteShot(id)) fail(404, "分镜不存在");
    this.events.emit({ type: "project.updated", projectId: shot.projectId, at: Date.now() });
    return { ok: true, shot };
  }

  @Post("shots/:id/restore")
  restoreShot(@Param("id") id: string) {
    if (!isId(id)) fail(400, "分镜编号格式无效");
    const shot = this.projects.restoreShot(id);
    if (!shot) fail(404, "未找到可恢复的分镜");
    this.events.emit({ type: "project.updated", projectId: shot.projectId, at: Date.now() });
    return { shot };
  }

  @Post("shots/:id/keyframe")
  uploadShotKeyframe(@Param("id") id: string, @Body() body: { dataUrl?: string }) {
    const shot = isId(id) ? this.projects.getShot(id) : null;
    if (!shot) fail(404, "分镜不存在");
    if (typeof body?.dataUrl !== "string") fail(400, "未提供首帧图片数据");
    const decoded = decodeDataUrl(body.dataUrl);
    if (!decoded || !decoded.mime.startsWith("image/")) fail(400, "首帧必须是有效的图片文件");
    if (decoded.data.length > 15 * 1024 * 1024) fail(413, "首帧图片超过 15MB 上限");

    const filename = `kf-${shot.id}-${Date.now()}${extForMime(decoded.mime)}`;
    const relPath = `projects/${shot.projectId}/keyframes/${filename}`;
    this.storage.writeBuffer(relPath, decoded.data);
    if (shot.keyframePath) this.storage.remove(shot.keyframePath);
    const updated = this.projects.setShotKeyframe(shot.id, relPath);
    this.events.emit({ type: "project.updated", projectId: shot.projectId, at: Date.now() });
    return { shot: updated };
  }

  @Delete("shots/:id/keyframe")
  clearShotKeyframe(@Param("id") id: string) {
    const shot = isId(id) ? this.projects.getShot(id) : null;
    if (!shot) fail(404, "分镜不存在");
    if (shot.keyframePath) this.storage.remove(shot.keyframePath);
    const updated = this.projects.setShotKeyframe(shot.id, null);
    this.events.emit({ type: "project.updated", projectId: shot.projectId, at: Date.now() });
    return { shot: updated };
  }

  @Post("projects/:id/audio")
  addAudio(@Param("id") id: string, @Body() body: { name?: string; dataUrl?: string }) {
    if (!isId(id) || !this.projects.getProject(id)) fail(404, "项目不存在");
    if (typeof body?.dataUrl !== "string") fail(400, "未提供音频数据");
    const decoded = decodeDataUrl(body.dataUrl);
    if (!decoded) fail(400, "音频不是有效的 Data URL");
    const audioLike =
      decoded.mime.startsWith("audio/") || decoded.mime === "video/mp4" || decoded.mime === "application/octet-stream";
    if (!audioLike) fail(400, "文件类型不是音频");
    if (decoded.data.length > 40 * 1024 * 1024) fail(413, "音频大小超过 40MB 上限");

    const audioId = crypto.randomUUID();
    const filename = `${audioId}${extForMime(decoded.mime)}`;
    const relPath = `projects/${id}/audio/${filename}`;
    this.storage.writeBuffer(relPath, decoded.data);
    const audio = this.projects.addAudio(id, asString(body?.name, 80) || "口播音频", relPath);
    this.events.emit({ type: "project.updated", projectId: id, at: Date.now() });
    return { audio };
  }

  @Delete("audio/:id")
  deleteAudio(@Param("id") id: string) {
    if (!isId(id)) fail(400, "音频编号格式无效");
    const removed = this.projects.deleteAudio(id);
    if (!removed) fail(404, "音频轨道不存在");
    this.storage.remove(removed.path);
    this.events.emit({ type: "project.updated", projectId: removed.projectId, at: Date.now() });
    return { ok: true };
  }

  @Post("projects/:id/master")
  muxMaster(
    @Param("id") id: string,
    @Body() body: { generationIds?: unknown[]; audioId?: string; timeline?: unknown },
  ) {
    const project = isId(id) ? this.projects.getProject(id) : null;
    if (!project) fail(404, "项目不存在");

    const timeline = body?.timeline ? asTimeline(body.timeline) : null;
    const generationIds = Array.isArray(body?.generationIds)
      ? body.generationIds.map((item) => asString(item, 80)).filter(isId)
      : [];

    if ((!timeline || !timeline.clips.length) && !generationIds.length) {
      fail(400, "请先选择要合成的分镜成片");
    }

    const audioId = isId(asString(body?.audioId, 80)) ? asString(body?.audioId, 80) : null;
    const job = this.jobs.enqueueLocal({
      workspaceId: project.workspaceId,
      projectId: id,
      shotId: null,
      generationId: null,
      kind: "mux",
      request: timeline && timeline.clips.length ? { timeline } : { generationIds, audioId },
      timeoutMs: localTimeoutMs(),
    });
    this.events.emit({ type: "job.updated", projectId: id, jobId: job.id, state: job.state, at: Date.now() });
    return { job };
  }
}
