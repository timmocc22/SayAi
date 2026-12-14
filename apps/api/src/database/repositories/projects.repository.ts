import { Inject, Injectable } from "@nestjs/common";
import {
  DEFAULT_DELIVERY,
  DEFAULT_SERIES_ID,
  DEFAULT_WORKSPACE_ID,
  EMPTY_TIMELINE,
  type AudioTrack,
  type CameraPath,
  type DeliverySpec,
  type Draft,
  type DraftHistoryEntry,
  type EpisodeSummary,
  type Master,
  type Project,
  type SceneDef,
  type Shot,
  type ShotAssetRef,
  type ShotMotionMode,
  type TimelineConfig,
} from "@sayai/contracts";
import { DatabaseService } from "../database.service.ts";

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function mapProject(row: any): Project {
  return {
    id: row.id,
    workspaceId: row.workspace_id || DEFAULT_WORKSPACE_ID,
    seriesId: row.series_id || DEFAULT_SERIES_ID,
    episodeNumber: Number(row.episode_number) || 1,
    name: row.name,
    freePrompt: row.free_prompt,
    directorScript: row.director_script,
    voiceoverScript: row.voiceover_script,
    scenes: parseJson<SceneDef[]>(row.scenes_json, []),
    camera: parseJson<CameraPath | null>(row.camera_json, null),
    delivery: parseJson<DeliverySpec>(row.delivery_json, DEFAULT_DELIVERY),
    timeline: parseJson<TimelineConfig>(row.timeline_json, EMPTY_TIMELINE),
    draftSavedAt: row.draft_saved_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapShot(row: any): Shot {
  const assetIds = parseJson<string[]>(row.asset_ids_json, []);
  const rawRefs = parseJson<ShotAssetRef[]>(row.asset_refs_json, []);
  const assetRefs = rawRefs.length ? rawRefs : assetIds.map((assetId) => ({ assetId, variantId: null }));
  const motionMode: ShotMotionMode = row.motion_mode === "ken_burns" ? "ken_burns" : "video";
  return {
    id: row.id,
    projectId: row.project_id,
    orderIndex: row.order_index,
    title: row.title,
    prompt: row.prompt,
    note: row.note,
    durationSec: row.duration_sec,
    camera: parseJson<CameraPath | null>(row.camera_json, null),
    sceneId: row.scene_id,
    assetIds,
    assetRefs,
    motionMode,
    keyframePath: row.keyframe_path ?? null,
    selectedGenerationId: row.selected_generation_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAudio(row: any): AudioTrack {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    path: row.path,
    createdAt: row.created_at,
  };
}

function mapMaster(row: any): Master {
  return {
    id: row.id,
    projectId: row.project_id,
    path: row.path,
    generationIds: parseJson<string[]>(row.generation_ids_json, []),
    audioId: row.audio_id,
    createdAt: row.created_at,
  };
}

@Injectable()
export class ProjectsRepository {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  listProjects(workspaceId = DEFAULT_WORKSPACE_ID): Project[] {
    return this.db
      .prepare("SELECT * FROM projects WHERE workspace_id = ? ORDER BY updated_at DESC")
      .all(workspaceId)
      .map(mapProject);
  }

  listEpisodesBySeries(seriesId: string): Project[] {
    return this.db
      .prepare("SELECT * FROM projects WHERE series_id = ? ORDER BY episode_number ASC, created_at ASC")
      .all(seriesId)
      .map(mapProject);
  }

  listEpisodeSummariesBySeries(seriesId: string): EpisodeSummary[] {
    const episodes = this.listEpisodesBySeries(seriesId);
    const countShotsStmt = this.db.prepare("SELECT COUNT(*) AS cnt FROM shots WHERE project_id = ? AND deleted_at IS NULL");
    const countMastersStmt = this.db.prepare("SELECT COUNT(*) AS cnt FROM masters WHERE project_id = ?");
    const latestMasterStmt = this.db.prepare(
      "SELECT path FROM masters WHERE project_id = ? ORDER BY created_at DESC LIMIT 1",
    );
    const keyframeStmt = this.db.prepare(
      "SELECT keyframe_path FROM shots WHERE project_id = ? AND deleted_at IS NULL AND keyframe_path IS NOT NULL AND keyframe_path != '' ORDER BY order_index ASC LIMIT 1",
    );
    const lastFrameStmt = this.db.prepare(
      "SELECT last_frame_path FROM generations WHERE project_id = ? AND last_frame_path IS NOT NULL AND last_frame_path != '' ORDER BY created_at DESC LIMIT 1",
    );
    const previewVideoStmt = this.db.prepare(
      "SELECT COALESCE(delivery_path, video_path) AS vpath FROM generations WHERE project_id = ? AND COALESCE(delivery_path, video_path) IS NOT NULL ORDER BY created_at DESC LIMIT 1",
    );

    return episodes.map((ep) => {
      const shotRow = countShotsStmt.get(ep.id) as { cnt: number } | undefined;
      const masterCountRow = countMastersStmt.get(ep.id) as { cnt: number } | undefined;
      const latestMasterRow = latestMasterStmt.get(ep.id) as { path: string } | undefined;
      const keyframeRow = keyframeStmt.get(ep.id) as { keyframe_path: string } | undefined;
      const lastFrameRow = keyframeRow ? undefined : (lastFrameStmt.get(ep.id) as { last_frame_path: string } | undefined);
      const videoRow = latestMasterRow ? undefined : (previewVideoStmt.get(ep.id) as { vpath: string } | undefined);

      return {
        ...ep,
        shotCount: Number(shotRow?.cnt ?? 0),
        masterCount: Number(masterCountRow?.cnt ?? 0),
        latestMasterPath: latestMasterRow?.path ?? null,
        previewImagePath: keyframeRow?.keyframe_path ?? lastFrameRow?.last_frame_path ?? null,
        previewVideoPath: latestMasterRow?.path ?? videoRow?.vpath ?? null,
      };
    });
  }

  getProject(id: string): Project | null {
    const row = this.db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
    return row ? mapProject(row) : null;
  }

  createProject(
    name: string,
    opts: { workspaceId?: string; seriesId?: string; delivery?: DeliverySpec; freePrompt?: string } = {},
  ): Project {
    const now = Date.now();
    const id = crypto.randomUUID();
    const seriesId = opts.seriesId || DEFAULT_SERIES_ID;
    const maxEp = this.db
      .prepare("SELECT MAX(episode_number) AS m FROM projects WHERE series_id = ?")
      .get(seriesId) as { m: number | null };
    const episodeNumber = (maxEp?.m ?? 0) + 1;

    this.db
      .prepare(
        `INSERT INTO projects (id, workspace_id, series_id, episode_number, name, free_prompt, delivery_json, timeline_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        opts.workspaceId || DEFAULT_WORKSPACE_ID,
        seriesId,
        episodeNumber,
        name,
        opts.freePrompt || "",
        JSON.stringify(opts.delivery || DEFAULT_DELIVERY),
        JSON.stringify(EMPTY_TIMELINE),
        now,
        now,
      );
    return this.getProject(id)!;
  }

  deleteProject(id: string): boolean {
    const existing = this.getProject(id);
    if (!existing) return false;
    this.db.exec("BEGIN");
    try {
      this.db.prepare("DELETE FROM draft_history WHERE project_id = ?").run(id);
      this.db.prepare("DELETE FROM masters WHERE project_id = ?").run(id);
      this.db.prepare("DELETE FROM audio_tracks WHERE project_id = ?").run(id);
      this.db.prepare("DELETE FROM jobs WHERE project_id = ?").run(id);
      this.db.prepare("DELETE FROM generations WHERE project_id = ?").run(id);
      this.db.prepare("DELETE FROM shots WHERE project_id = ?").run(id);
      this.db.prepare("DELETE FROM projects WHERE id = ?").run(id);
      this.db.exec("COMMIT");
      return true;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  saveDraft(projectId: string, draft: Draft): Project | null {
    const existing = this.getProject(projectId);
    if (!existing) return null;
    const now = Date.now();
    const timeline = draft.timeline ?? existing.timeline;

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `UPDATE projects
           SET name = ?, free_prompt = ?, director_script = ?, voiceover_script = ?,
               scenes_json = ?, camera_json = ?, delivery_json = ?, timeline_json = ?,
               draft_saved_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          draft.name,
          draft.freePrompt,
          draft.directorScript,
          draft.voiceoverScript,
          JSON.stringify(draft.scenes),
          draft.camera ? JSON.stringify(draft.camera) : null,
          JSON.stringify(draft.delivery),
          JSON.stringify(timeline),
          now,
          now,
          projectId,
        );

      const updateShot = this.db.prepare(
        `UPDATE shots
         SET order_index = ?, title = ?, prompt = ?, note = ?, duration_sec = ?,
             camera_json = ?, scene_id = ?, asset_ids_json = ?, asset_refs_json = ?,
             motion_mode = ?, updated_at = ?
         WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      );
      for (const shot of draft.shots) {
        const assetRefs = shot.assetRefs ?? shot.assetIds.map((assetId) => ({ assetId, variantId: null }));
        updateShot.run(
          shot.orderIndex,
          shot.title,
          shot.prompt,
          shot.note,
          shot.durationSec,
          shot.camera ? JSON.stringify(shot.camera) : null,
          shot.sceneId,
          JSON.stringify(shot.assetIds),
          JSON.stringify(assetRefs),
          shot.motionMode || "video",
          now,
          shot.id,
          projectId,
        );
      }

      const last = this.db
        .prepare("SELECT saved_at FROM draft_history WHERE project_id = ? ORDER BY saved_at DESC LIMIT 1")
        .get(projectId) as { saved_at: number } | undefined;
      if (!last || now - last.saved_at >= 20_000) {
        const summary = `${draft.name} · ${draft.shots.length} 镜`;
        this.db
          .prepare("INSERT INTO draft_history (id, project_id, saved_at, summary, draft_json) VALUES (?, ?, ?, ?, ?)")
          .run(crypto.randomUUID(), projectId, now, summary, JSON.stringify(draft));
        this.db
          .prepare(
            `DELETE FROM draft_history WHERE project_id = ? AND id NOT IN (
              SELECT id FROM draft_history WHERE project_id = ? ORDER BY saved_at DESC LIMIT 30
            )`,
          )
          .run(projectId, projectId);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return this.getProject(projectId);
  }

  saveTimeline(projectId: string, timeline: TimelineConfig): Project | null {
    const existing = this.getProject(projectId);
    if (!existing) return null;
    const now = Date.now();
    this.db
      .prepare("UPDATE projects SET timeline_json = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(timeline), now, projectId);
    return this.getProject(projectId);
  }

  listHistory(projectId: string): DraftHistoryEntry[] {
    return (
      this.db
        .prepare("SELECT id, saved_at, summary FROM draft_history WHERE project_id = ? ORDER BY saved_at DESC LIMIT 30")
        .all(projectId) as any[]
    ).map((row) => ({ id: row.id, savedAt: row.saved_at, summary: row.summary }));
  }

  restoreHistory(projectId: string, historyId: string): Draft | null {
    const row = this.db
      .prepare("SELECT draft_json FROM draft_history WHERE id = ? AND project_id = ?")
      .get(historyId, projectId) as { draft_json: string } | undefined;
    if (!row) return null;
    return parseJson<Draft | null>(row.draft_json, null);
  }

  listShots(projectId: string): Shot[] {
    return this.db
      .prepare("SELECT * FROM shots WHERE project_id = ? AND deleted_at IS NULL ORDER BY order_index ASC, created_at ASC")
      .all(projectId)
      .map(mapShot);
  }

  getShot(id: string): Shot | null {
    const row = this.db.prepare("SELECT * FROM shots WHERE id = ? AND deleted_at IS NULL").get(id);
    return row ? mapShot(row) : null;
  }

  updateProjectScripts(
    projectId: string,
    patch: { directorScript?: string; voiceoverScript?: string },
  ): Project | null {
    const existing = this.getProject(projectId);
    if (!existing) return null;
    const now = Date.now();
    this.db
      .prepare("UPDATE projects SET director_script = ?, voiceover_script = ?, updated_at = ? WHERE id = ?")
      .run(
        patch.directorScript !== undefined ? patch.directorScript : existing.directorScript,
        patch.voiceoverScript !== undefined ? patch.voiceoverScript : existing.voiceoverScript,
        now,
        projectId,
      );
    return this.getProject(projectId);
  }

  addShot(
    projectId: string,
    title: string,
    prompt = "",
    durationSec = 5,
    assetIds: string[] = [],
    options?: { note?: string; camera?: CameraPath | null; sceneId?: string | null; motionMode?: ShotMotionMode },
  ): Shot {
    const now = Date.now();
    const id = crypto.randomUUID();
    const max = this.db
      .prepare("SELECT MAX(order_index) AS m FROM shots WHERE project_id = ? AND deleted_at IS NULL")
      .get(projectId) as {
      m: number | null;
    };
    const orderIndex = max?.m === null || max?.m === undefined ? 0 : max.m + 1;
    const assetRefs = assetIds.map((assetId) => ({ assetId, variantId: null }));
    const motionMode: ShotMotionMode = options?.motionMode === "ken_burns" ? "ken_burns" : "video";
    this.db
      .prepare(
        `INSERT INTO shots (id, project_id, order_index, title, prompt, note, duration_sec, camera_json, scene_id, asset_ids_json, asset_refs_json, motion_mode, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        projectId,
        orderIndex,
        title,
        prompt,
        options?.note || "",
        durationSec,
        options?.camera ? JSON.stringify(options.camera) : null,
        options?.sceneId ?? null,
        JSON.stringify(assetIds),
        JSON.stringify(assetRefs),
        motionMode,
        now,
        now,
      );
    this.db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(now, projectId);
    return this.getShot(id)!;
  }

  setShotKeyframe(shotId: string, keyframePath: string | null): Shot | null {
    const existing = this.getShot(shotId);
    if (!existing) return null;
    const now = Date.now();
    this.db.prepare("UPDATE shots SET keyframe_path = ?, updated_at = ? WHERE id = ?").run(keyframePath, now, shotId);
    return this.getShot(shotId);
  }

  deleteShot(id: string): boolean {
    const shot = this.getShot(id);
    if (!shot) return false;
    const now = Date.now();
    this.db.exec("BEGIN");
    try {
      // 保留原 order_index 以便撤销删除时恢复到原位置
      this.db.prepare("UPDATE shots SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL").run(now, now, id);
      const rest = this.listShots(shot.projectId);
      const update = this.db.prepare("UPDATE shots SET order_index = ? WHERE id = ?");
      rest.forEach((item, index) => update.run(index, item.id));
      this.db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(now, shot.projectId);
      this.db.exec("COMMIT");
      return true;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  restoreShot(id: string): Shot | null {
    const row = this.db.prepare("SELECT * FROM shots WHERE id = ? AND deleted_at IS NOT NULL").get(id);
    if (!row) return null;
    const deletedShot = mapShot(row);
    if (!this.getProject(deletedShot.projectId)) return null;

    const now = Date.now();
    this.db.exec("BEGIN");
    try {
      const activeShots = this.listShots(deletedShot.projectId);
      const insertIndex = Math.max(0, Math.min(deletedShot.orderIndex, activeShots.length));
      this.db.prepare("UPDATE shots SET deleted_at = NULL, updated_at = ? WHERE id = ?").run(now, id);

      const orderedIds = activeShots.map((item) => item.id);
      orderedIds.splice(insertIndex, 0, id);
      const updateOrder = this.db.prepare("UPDATE shots SET order_index = ? WHERE id = ?");
      orderedIds.forEach((shotId, index) => updateOrder.run(index, shotId));

      this.db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(now, deletedShot.projectId);
      this.db.exec("COMMIT");
      return this.getShot(id);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  setSelectedGeneration(shotId: string, generationId: string): boolean {
    const row = this.db.prepare("SELECT id FROM generations WHERE id = ? AND shot_id = ?").get(generationId, shotId);
    if (!row) return false;
    this.db
      .prepare("UPDATE shots SET selected_generation_id = ?, updated_at = ? WHERE id = ?")
      .run(generationId, Date.now(), shotId);
    return true;
  }

  listAudio(projectId: string): AudioTrack[] {
    return this.db
      .prepare("SELECT * FROM audio_tracks WHERE project_id = ? ORDER BY created_at DESC")
      .all(projectId)
      .map(mapAudio);
  }

  getAudio(id: string): AudioTrack | null {
    const row = this.db.prepare("SELECT * FROM audio_tracks WHERE id = ?").get(id);
    return row ? mapAudio(row) : null;
  }

  addAudio(projectId: string, name: string, relPath: string): AudioTrack {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.db
      .prepare("INSERT INTO audio_tracks (id, project_id, name, path, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, projectId, name, relPath, now);
    return this.getAudio(id)!;
  }

  deleteAudio(id: string): AudioTrack | null {
    const existing = this.getAudio(id);
    if (!existing) return null;
    this.db.prepare("DELETE FROM audio_tracks WHERE id = ?").run(id);
    return existing;
  }

  listMasters(projectId: string): Master[] {
    return this.db
      .prepare("SELECT * FROM masters WHERE project_id = ? ORDER BY created_at DESC")
      .all(projectId)
      .map(mapMaster);
  }

  addMaster(projectId: string, relPath: string, generationIds: string[], audioId: string | null): Master {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        "INSERT INTO masters (id, project_id, path, generation_ids_json, audio_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(id, projectId, relPath, JSON.stringify(generationIds), audioId, now);
    return mapMaster(this.db.prepare("SELECT * FROM masters WHERE id = ?").get(id));
  }
}
