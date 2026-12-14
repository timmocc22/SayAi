import { Inject, Injectable } from "@nestjs/common";
import {
  DEFAULT_WORKSPACE_ID,
  type CameraAmplitude,
  type CameraMove,
  type CameraPreset,
  type CameraSpeed,
  type PromptPreset,
  type PromptPresetCategory,
} from "@sayai/contracts";
import { DatabaseService } from "../database.service.ts";

function mapPromptPreset(row: any): PromptPreset {
  return {
    id: row.id,
    workspaceId: row.workspace_id || DEFAULT_WORKSPACE_ID,
    name: row.name,
    category: row.category as PromptPresetCategory,
    content: row.content || "",
    description: row.description || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCameraPreset(row: any): CameraPreset {
  return {
    id: row.id,
    workspaceId: row.workspace_id || DEFAULT_WORKSPACE_ID,
    name: row.name,
    move: row.move as CameraMove,
    speed: row.speed as CameraSpeed,
    amplitude: row.amplitude as CameraAmplitude,
    promptSuffix: row.prompt_suffix || "",
    description: row.description || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class PresetsRepository {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  listPromptPresets(workspaceId = DEFAULT_WORKSPACE_ID): PromptPreset[] {
    return this.db
      .prepare("SELECT * FROM prompt_presets WHERE workspace_id = ? ORDER BY updated_at DESC")
      .all(workspaceId)
      .map(mapPromptPreset);
  }

  getPromptPreset(id: string): PromptPreset | null {
    const row = this.db.prepare("SELECT * FROM prompt_presets WHERE id = ?").get(id);
    return row ? mapPromptPreset(row) : null;
  }

  createPromptPreset(input: {
    name: string;
    category: PromptPresetCategory;
    content: string;
    description?: string;
    workspaceId?: string;
  }): PromptPreset {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO prompt_presets (id, workspace_id, name, category, content, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.workspaceId || DEFAULT_WORKSPACE_ID,
        input.name,
        input.category,
        input.content,
        input.description || "",
        now,
        now,
      );
    return this.getPromptPreset(id)!;
  }

  updatePromptPreset(
    id: string,
    input: { name?: string; category?: PromptPresetCategory; content?: string; description?: string },
  ): PromptPreset | null {
    const existing = this.getPromptPreset(id);
    if (!existing) return null;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE prompt_presets
         SET name = ?, category = ?, content = ?, description = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.name ?? existing.name,
        input.category ?? existing.category,
        input.content ?? existing.content,
        input.description ?? existing.description,
        now,
        id,
      );
    return this.getPromptPreset(id);
  }

  deletePromptPreset(id: string): PromptPreset | null {
    const existing = this.getPromptPreset(id);
    if (!existing) return null;
    this.db.prepare("DELETE FROM prompt_presets WHERE id = ?").run(id);
    return existing;
  }

  listCameraPresets(workspaceId = DEFAULT_WORKSPACE_ID): CameraPreset[] {
    return this.db
      .prepare("SELECT * FROM camera_presets WHERE workspace_id = ? ORDER BY updated_at DESC")
      .all(workspaceId)
      .map(mapCameraPreset);
  }

  getCameraPreset(id: string): CameraPreset | null {
    const row = this.db.prepare("SELECT * FROM camera_presets WHERE id = ?").get(id);
    return row ? mapCameraPreset(row) : null;
  }

  createCameraPreset(input: {
    name: string;
    move: CameraMove;
    speed: CameraSpeed;
    amplitude: CameraAmplitude;
    promptSuffix?: string;
    description?: string;
    workspaceId?: string;
  }): CameraPreset {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO camera_presets (id, workspace_id, name, move, speed, amplitude, prompt_suffix, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.workspaceId || DEFAULT_WORKSPACE_ID,
        input.name,
        input.move,
        input.speed,
        input.amplitude,
        input.promptSuffix || "",
        input.description || "",
        now,
        now,
      );
    return this.getCameraPreset(id)!;
  }

  updateCameraPreset(
    id: string,
    input: {
      name?: string;
      move?: CameraMove;
      speed?: CameraSpeed;
      amplitude?: CameraAmplitude;
      promptSuffix?: string;
      description?: string;
    },
  ): CameraPreset | null {
    const existing = this.getCameraPreset(id);
    if (!existing) return null;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE camera_presets
         SET name = ?, move = ?, speed = ?, amplitude = ?, prompt_suffix = ?, description = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.name ?? existing.name,
        input.move ?? existing.move,
        input.speed ?? existing.speed,
        input.amplitude ?? existing.amplitude,
        input.promptSuffix ?? existing.promptSuffix,
        input.description ?? existing.description,
        now,
        id,
      );
    return this.getCameraPreset(id);
  }

  deleteCameraPreset(id: string): CameraPreset | null {
    const existing = this.getCameraPreset(id);
    if (!existing) return null;
    this.db.prepare("DELETE FROM camera_presets WHERE id = ?").run(id);
    return existing;
  }
}
