import { Body, Controller, Delete, Get, HttpException, Inject, Param, Post } from "@nestjs/common";
import { asString, isId } from "@sayai/contracts";
import { ClipsRepository } from "../../database/repositories/clips.repository.ts";
import { JobsRepository } from "../../database/repositories/jobs.repository.ts";
import { ProjectsRepository } from "../../database/repositories/projects.repository.ts";
import { EventBusService } from "../../events/event-bus.service.ts";

function fail(status: number, message: string): never {
  throw new HttpException({ error: message }, status);
}

@Controller("api")
export class ClipsController {
  constructor(
    @Inject(ClipsRepository) private readonly clips: ClipsRepository,
    @Inject(ProjectsRepository) private readonly projects: ProjectsRepository,
    @Inject(JobsRepository) private readonly jobs: JobsRepository,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {}

  @Get("series/:id/clips")
  listSeriesClips(@Param("id") id: string) {
    if (!isId(id)) fail(400, "剧目编号格式无效");
    return { clips: this.clips.listBySeries(id) };
  }

  @Post("generations/:id/save-clip")
  saveGenerationToLibrary(
    @Param("id") id: string,
    @Body() body: { title?: string; tags?: unknown[] },
  ) {
    const gen = isId(id) ? this.jobs.getGeneration(id) : null;
    if (!gen) fail(404, "成片版本不存在");
    const videoPath = gen.deliveryPath || gen.upscaledPath || gen.interpolatedPath || gen.videoPath;
    if (!videoPath) fail(400, "该版本尚无本地视频文件，无法收藏");

    const project = this.projects.getProject(gen.projectId);
    if (!project) fail(404, "所属分集不存在");
    const shot = this.projects.getShot(gen.shotId);
    const title = asString(body?.title, 80).trim() || (shot ? `${shot.title} · V${gen.versionIndex}` : `片段 V${gen.versionIndex}`);
    const tags = Array.isArray(body?.tags)
      ? body.tags.map((t) => asString(t, 24).trim()).filter(Boolean).slice(0, 8)
      : [];

    const clip = this.clips.create({
      workspaceId: project.workspaceId,
      seriesId: project.seriesId,
      title,
      tags,
      videoPath,
      thumbPath: gen.lastFramePath || shot?.keyframePath || null,
      durationSec: shot?.durationSec || 5,
      provider: gen.provider,
      sourceGenerationId: gen.id,
    });
    this.events.emit({ type: "clips.updated", seriesId: project.seriesId, at: Date.now() });
    this.events.emit({ type: "project.updated", projectId: project.id, at: Date.now() });
    return { clip };
  }

  @Post("shots/:id/reuse-clip")
  reuseClipForShot(@Param("id") id: string, @Body() body: { clipId?: string }) {
    const shot = isId(id) ? this.projects.getShot(id) : null;
    if (!shot) fail(404, "分镜不存在");
    const clipId = asString(body?.clipId, 80);
    const clip = isId(clipId) ? this.clips.get(clipId) : null;
    if (!clip) fail(404, "片段库中未找到该视频片段");

    const generation = this.clips.attachClipToShot({
      projectId: shot.projectId,
      shotId: shot.id,
      clip,
    });
    this.events.emit({ type: "project.updated", projectId: shot.projectId, at: Date.now() });
    return { generation };
  }

  @Delete("clips/:id")
  deleteClip(@Param("id") id: string) {
    if (!isId(id)) fail(400, "片段编号格式无效");
    const removed = this.clips.delete(id);
    if (!removed) fail(404, "片段不存在");
    this.events.emit({ type: "clips.updated", seriesId: removed.seriesId, at: Date.now() });
    return { ok: true };
  }
}
