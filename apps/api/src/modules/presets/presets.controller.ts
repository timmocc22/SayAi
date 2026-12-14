import { Body, Controller, Delete, Get, HttpException, Inject, Param, Post, Put } from "@nestjs/common";
import {
  asString,
  CAMERA_MOVES,
  DEFAULT_WORKSPACE_ID,
  isId,
  type CameraAmplitude,
  type CameraMove,
  type CameraSpeed,
  type PromptPresetCategory,
} from "@sayai/contracts";
import { PresetsRepository } from "../../database/repositories/presets.repository.ts";
import { EventBusService } from "../../events/event-bus.service.ts";

const VALID_PROMPT_CATEGORIES = new Set<PromptPresetCategory>([
  "scene",
  "lighting",
  "action",
  "quality",
  "negative",
  "general",
]);
const VALID_CAMERA_MOVES = new Set<CameraMove>(CAMERA_MOVES.map((m) => m.id));
const VALID_CAMERA_SPEEDS = new Set<CameraSpeed>(["slow", "medium", "fast"]);
const VALID_CAMERA_AMPLITUDES = new Set<CameraAmplitude>(["small", "medium", "large"]);

function fail(status: number, message: string): never {
  throw new HttpException({ error: message }, status);
}

function asPromptCategory(value: unknown, fallback: PromptPresetCategory = "general"): PromptPresetCategory {
  return typeof value === "string" && VALID_PROMPT_CATEGORIES.has(value as PromptPresetCategory)
    ? (value as PromptPresetCategory)
    : fallback;
}

function asCameraMove(value: unknown): CameraMove | null {
  return typeof value === "string" && VALID_CAMERA_MOVES.has(value as CameraMove) ? (value as CameraMove) : null;
}

function asCameraSpeed(value: unknown, fallback: CameraSpeed = "medium"): CameraSpeed {
  return typeof value === "string" && VALID_CAMERA_SPEEDS.has(value as CameraSpeed)
    ? (value as CameraSpeed)
    : fallback;
}

function asCameraAmplitude(value: unknown, fallback: CameraAmplitude = "medium"): CameraAmplitude {
  return typeof value === "string" && VALID_CAMERA_AMPLITUDES.has(value as CameraAmplitude)
    ? (value as CameraAmplitude)
    : fallback;
}

@Controller("api/presets")
export class PresetsController {
  constructor(
    @Inject(PresetsRepository) private readonly presets: PresetsRepository,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {}

  @Get()
  listAll() {
    return {
      prompts: this.presets.listPromptPresets(DEFAULT_WORKSPACE_ID),
      cameras: this.presets.listCameraPresets(DEFAULT_WORKSPACE_ID),
    };
  }

  @Post("prompts")
  createPrompt(
    @Body()
    body: {
      name?: string;
      category?: PromptPresetCategory;
      content?: string;
      description?: string;
    },
  ) {
    const name = asString(body?.name, 80).trim();
    const content = asString(body?.content, 4000).trim();
    if (!name) fail(400, "请填写提示词模板名称");
    if (!content) fail(400, "请填写提示词内容");
    const created = this.presets.createPromptPreset({
      name,
      category: asPromptCategory(body?.category),
      content,
      description: asString(body?.description, 500).trim(),
    });
    this.events.emit({ type: "presets.updated", workspaceId: created.workspaceId, at: Date.now() });
    return { prompt: created };
  }

  @Put("prompts/:id")
  updatePrompt(
    @Param("id") id: string,
    @Body()
    body: {
      name?: string;
      category?: PromptPresetCategory;
      content?: string;
      description?: string;
    },
  ) {
    if (!isId(id)) fail(400, "提示词模板编号格式无效");
    const name = typeof body?.name === "string" ? asString(body.name, 80).trim() : undefined;
    if (name !== undefined && !name) fail(400, "请填写提示词模板名称");
    const content = typeof body?.content === "string" ? asString(body.content, 4000).trim() : undefined;
    if (content !== undefined && !content) fail(400, "请填写提示词内容");
    const updated = this.presets.updatePromptPreset(id, {
      name,
      category: body?.category !== undefined ? asPromptCategory(body.category) : undefined,
      content,
      description: typeof body?.description === "string" ? asString(body.description, 500).trim() : undefined,
    });
    if (!updated) fail(404, "提示词模板不存在");
    this.events.emit({ type: "presets.updated", workspaceId: updated.workspaceId, at: Date.now() });
    return { prompt: updated };
  }

  @Delete("prompts/:id")
  deletePrompt(@Param("id") id: string) {
    if (!isId(id)) fail(400, "提示词模板编号格式无效");
    const removed = this.presets.deletePromptPreset(id);
    if (!removed) fail(404, "提示词模板不存在");
    this.events.emit({ type: "presets.updated", workspaceId: removed.workspaceId, at: Date.now() });
    return { ok: true };
  }

  @Post("cameras")
  createCamera(
    @Body()
    body: {
      name?: string;
      move?: CameraMove;
      speed?: CameraSpeed;
      amplitude?: CameraAmplitude;
      promptSuffix?: string;
      description?: string;
    },
  ) {
    const name = asString(body?.name, 80).trim();
    const move = asCameraMove(body?.move);
    if (!name) fail(400, "请填写运镜预设名称");
    if (!move) fail(400, "请选择有效的运镜方式");
    const created = this.presets.createCameraPreset({
      name,
      move,
      speed: asCameraSpeed(body?.speed),
      amplitude: asCameraAmplitude(body?.amplitude),
      promptSuffix: asString(body?.promptSuffix, 1000).trim(),
      description: asString(body?.description, 500).trim(),
    });
    this.events.emit({ type: "presets.updated", workspaceId: created.workspaceId, at: Date.now() });
    return { camera: created };
  }

  @Put("cameras/:id")
  updateCamera(
    @Param("id") id: string,
    @Body()
    body: {
      name?: string;
      move?: CameraMove;
      speed?: CameraSpeed;
      amplitude?: CameraAmplitude;
      promptSuffix?: string;
      description?: string;
    },
  ) {
    if (!isId(id)) fail(400, "运镜预设编号格式无效");
    const name = typeof body?.name === "string" ? asString(body.name, 80).trim() : undefined;
    if (name !== undefined && !name) fail(400, "请填写运镜预设名称");
    const move = body?.move !== undefined ? asCameraMove(body.move) : undefined;
    if (body?.move !== undefined && !move) fail(400, "请选择有效的运镜方式");
    const updated = this.presets.updateCameraPreset(id, {
      name,
      move: move ?? undefined,
      speed: body?.speed !== undefined ? asCameraSpeed(body.speed) : undefined,
      amplitude: body?.amplitude !== undefined ? asCameraAmplitude(body.amplitude) : undefined,
      promptSuffix: typeof body?.promptSuffix === "string" ? asString(body.promptSuffix, 1000).trim() : undefined,
      description: typeof body?.description === "string" ? asString(body.description, 500).trim() : undefined,
    });
    if (!updated) fail(404, "运镜预设不存在");
    this.events.emit({ type: "presets.updated", workspaceId: updated.workspaceId, at: Date.now() });
    return { camera: updated };
  }

  @Delete("cameras/:id")
  deleteCamera(@Param("id") id: string) {
    if (!isId(id)) fail(400, "运镜预设编号格式无效");
    const removed = this.presets.deleteCameraPreset(id);
    if (!removed) fail(404, "运镜预设不存在");
    this.events.emit({ type: "presets.updated", workspaceId: removed.workspaceId, at: Date.now() });
    return { ok: true };
  }
}
