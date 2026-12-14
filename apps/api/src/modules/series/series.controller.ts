import { Body, Controller, Get, HttpException, Inject, Param, Post, Put } from "@nestjs/common";
import { asDelivery, asString, isId } from "@sayai/contracts";
import { ProjectsRepository } from "../../database/repositories/projects.repository.ts";
import { SeriesRepository } from "../../database/repositories/series.repository.ts";
import { EventBusService } from "../../events/event-bus.service.ts";

function fail(status: number, message: string): never {
  throw new HttpException({ error: message }, status);
}

@Controller("api/series")
export class SeriesController {
  constructor(
    @Inject(SeriesRepository) private readonly series: SeriesRepository,
    @Inject(ProjectsRepository) private readonly projects: ProjectsRepository,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {}

  @Get()
  listSeries() {
    const items = this.series.list();
    return {
      series: items.map((item) => ({
        ...item,
        episodes: this.projects.listEpisodeSummariesBySeries(item.id),
      })),
    };
  }

  @Post()
  createSeries(
    @Body()
    body: {
      name?: string;
      logline?: string;
      stylePrompt?: string;
      defaultDelivery?: unknown;
    },
  ) {
    const name = asString(body?.name, 80).trim() || "未命名剧目";
    const created = this.series.create({
      name,
      logline: asString(body?.logline, 2000),
      stylePrompt: asString(body?.stylePrompt, 2000),
      defaultDelivery: body?.defaultDelivery ? asDelivery(body.defaultDelivery) : undefined,
    });
    const firstEpisode = this.projects.createProject("第 1 集", {
      seriesId: created.id,
      delivery: created.defaultDelivery,
      freePrompt: created.stylePrompt,
    });
    this.projects.addShot(firstEpisode.id, "分镜 1");
    this.events.emit({ type: "series.updated", seriesId: created.id, at: Date.now() });
    return { series: created, episode: firstEpisode };
  }

  @Put(":id")
  updateSeries(
    @Param("id") id: string,
    @Body()
    body: {
      name?: string;
      logline?: string;
      stylePrompt?: string;
      defaultDelivery?: unknown;
    },
  ) {
    if (!isId(id)) fail(400, "剧目编号格式无效");
    const updated = this.series.update(id, {
      name: typeof body?.name === "string" ? asString(body.name, 80).trim() || undefined : undefined,
      logline: typeof body?.logline === "string" ? asString(body.logline, 2000) : undefined,
      stylePrompt: typeof body?.stylePrompt === "string" ? asString(body.stylePrompt, 2000) : undefined,
      defaultDelivery: body?.defaultDelivery ? asDelivery(body.defaultDelivery) : undefined,
    });
    if (!updated) fail(404, "剧目不存在");
    this.events.emit({ type: "series.updated", seriesId: id, at: Date.now() });
    return { series: updated };
  }

  @Post(":id/episodes")
  createEpisode(@Param("id") id: string, @Body() body: { name?: string }) {
    const target = isId(id) ? this.series.get(id) : null;
    if (!target) fail(404, "剧目不存在");
    const existingCount = this.projects.listEpisodesBySeries(id).length;
    const episodeName = asString(body?.name, 80).trim() || `第 ${existingCount + 1} 集`;
    const episode = this.projects.createProject(episodeName, {
      seriesId: target.id,
      delivery: target.defaultDelivery,
      freePrompt: target.stylePrompt,
    });
    this.projects.addShot(episode.id, "分镜 1");
    this.events.emit({ type: "series.updated", seriesId: target.id, at: Date.now() });
    return { project: episode };
  }
}
