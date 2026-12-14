import { Body, Controller, Get, HttpException, Inject, Param, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { asProviderSettingsInput, CAMERA_MOVES, type SystemHealth } from "@sayai/contracts";
import { ffmpegInfo, findRealesrgan } from "@sayai/media";
import { getConfig, isLoopbackBase } from "../../config.ts";
import { DatabaseService } from "../../database/database.service.ts";
import { EventBusService } from "../../events/event-bus.service.ts";
import { ProviderRuntimeService } from "../../providers/provider-runtime.service.ts";

function fail(status: number, message: string): never {
  throw new HttpException({ error: message }, status);
}

@Controller("api")
export class SettingsController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(ProviderRuntimeService) private readonly providerRuntime: ProviderRuntimeService,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {}

  @Get("health")
  async getHealth(): Promise<SystemHealth> {
    const cfg = getConfig();
    const [ffmpeg, realesrgan] = await Promise.all([ffmpegInfo(), findRealesrgan()]);
    return {
      workspace: this.database.getDefaultWorkspace(),
      ffmpeg: {
        available: ffmpeg.available,
        version: ffmpeg.version,
        detail: ffmpeg.available ? ffmpeg.version : "未找到 ffmpeg。尾帧抽取、母版合成、缩放和插帧都不会执行。",
      },
      realesrgan: {
        available: Boolean(realesrgan),
        binary: realesrgan || "realesrgan-ncnn-vulkan",
        detail: realesrgan
          ? `已检测到 ${realesrgan}`
          : "未安装 realesrgan-ncnn-vulkan。放大将自动使用 ffmpeg 并在任务中记录。",
      },
      providers: this.providerRuntime.listStatusViews(),
      dataDir: cfg.dataDir,
      publicBase: cfg.publicBase,
      callbackReachable: !isLoopbackBase(cfg.publicBase),
      cameraMoves: CAMERA_MOVES.map((item) => ({ id: item.id, label: item.label })),
    };
  }

  @Get("settings/providers")
  listProviders() {
    return { providers: this.providerRuntime.listStatusViews() };
  }

  @Put("settings/providers/:id")
  updateProvider(@Param("id") id: string, @Body() body: unknown) {
    if (!this.providerRuntime.hasProvider(id)) fail(404, "未注册该供应商");
    const updated = this.providerRuntime.updateSettings(id, asProviderSettingsInput(body));
    return { provider: updated };
  }

  @Get("events")
  streamEvents(@Req() req: Request, @Res() res: Response) {
    res.status(200);
    res.setHeader("content-type", "text/event-stream; charset=utf-8");
    res.setHeader("cache-control", "no-cache, no-transform");
    res.setHeader("connection", "keep-alive");
    res.flushHeaders?.();

    const send = (payload: unknown) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    send({ type: "connected", at: Date.now() });

    const unsubscribe = this.events.subscribe((event) => {
      send(event);
    });

    const heartbeat = setInterval(() => {
      res.write(": ping\n\n");
    }, 20_000);

    req.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    });
  }
}
