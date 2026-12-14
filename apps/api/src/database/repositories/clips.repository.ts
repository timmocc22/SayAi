import { Inject, Injectable } from "@nestjs/common";
import { DEFAULT_WORKSPACE_ID, type Generation, type ReusableClip } from "@sayai/contracts";
import { DatabaseService } from "../database.service.ts";

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function mapClip(row: any): ReusableClip {
  return {
    id: row.id,
    workspaceId: row.workspace_id || DEFAULT_WORKSPACE_ID,
    seriesId: row.series_id,
    title: row.title,
    tags: parseJson<string[]>(row.tags_json, []),
    videoPath: row.video_path,
    thumbPath: row.thumb_path ?? null,
    durationSec: Number(row.duration_sec) || 5,
    provider: row.provider || "local",
    sourceGenerationId: row.source_generation_id ?? null,
    createdAt: row.created_at,
  };
}

@Injectable()
export class ClipsRepository {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  listBySeries(seriesId: string): ReusableClip[] {
    return this.db
      .prepare("SELECT * FROM reusable_clips WHERE series_id = ? ORDER BY created_at DESC")
      .all(seriesId)
      .map(mapClip);
  }

  get(id: string): ReusableClip | null {
    const row = this.db.prepare("SELECT * FROM reusable_clips WHERE id = ?").get(id);
    return row ? mapClip(row) : null;
  }

  create(input: {
    workspaceId?: string;
    seriesId: string;
    title: string;
    tags?: string[];
    videoPath: string;
    thumbPath?: string | null;
    durationSec?: number;
    provider?: string;
    sourceGenerationId?: string | null;
  }): ReusableClip {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO reusable_clips
         (id, workspace_id, series_id, title, tags_json, video_path, thumb_path, duration_sec, provider, source_generation_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.workspaceId || DEFAULT_WORKSPACE_ID,
        input.seriesId,
        input.title,
        JSON.stringify(input.tags || []),
        input.videoPath,
        input.thumbPath ?? null,
        input.durationSec ?? 5,
        input.provider || "local",
        input.sourceGenerationId ?? null,
        now,
      );
    return this.get(id)!;
  }

  delete(id: string): ReusableClip | null {
    const existing = this.get(id);
    if (!existing) return null;
    this.db.prepare("DELETE FROM reusable_clips WHERE id = ?").run(id);
    return existing;
  }

  attachClipToShot(input: { projectId: string; shotId: string; clip: ReusableClip }): Generation {
    const now = Date.now();
    const generationId = crypto.randomUUID();
    const max = this.db
      .prepare("SELECT MAX(version_index) AS m FROM generations WHERE shot_id = ?")
      .get(input.shotId) as { m: number | null };
    const versionIndex = (max?.m ?? 0) + 1;

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO generations
           (id, project_id, shot_id, provider, model, version_index, video_path, last_frame_path, prompt_sent, degradations_json, request_json, status, created_at)
           VALUES (?, ?, ?, 'library', 'reused-clip', ?, ?, ?, ?, '[]', ?, 'succeeded', ?)`,
        )
        .run(
          generationId,
          input.projectId,
          input.shotId,
          versionIndex,
          input.clip.videoPath,
          input.clip.thumbPath,
          `复用剧目片段：${input.clip.title}`,
          JSON.stringify({ reusedClipId: input.clip.id }),
          now,
        );
      this.db
        .prepare("UPDATE shots SET selected_generation_id = ?, updated_at = ? WHERE id = ?")
        .run(generationId, now, input.shotId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }

    const row = this.db.prepare("SELECT * FROM generations WHERE id = ?").get(generationId) as any;
    return {
      id: row.id,
      projectId: row.project_id,
      shotId: row.shot_id,
      provider: row.provider,
      model: row.model ?? null,
      versionIndex: row.version_index,
      videoPath: row.video_path,
      lastFramePath: row.last_frame_path,
      remoteVideoUrl: row.remote_video_url,
      upscaledPath: row.upscaled_path,
      interpolatedPath: row.interpolated_path,
      deliveryPath: row.delivery_path,
      promptSent: row.prompt_sent,
      degradations: [],
      request: parseJson(row.request_json, null),
      status: row.status,
      createdAt: row.created_at,
    };
  }
}
