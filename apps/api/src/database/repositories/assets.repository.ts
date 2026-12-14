import { Inject, Injectable } from "@nestjs/common";
import {
  DEFAULT_WORKSPACE_ID,
  type Angle,
  type Asset,
  type AssetKind,
  type AssetVariant,
  type SceneMeta,
  type VoiceProfile,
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

function mapAsset(row: any): Asset {
  return {
    id: row.id,
    workspaceId: row.workspace_id || DEFAULT_WORKSPACE_ID,
    seriesId: row.series_id ?? null,
    kind: row.kind,
    name: row.name,
    description: row.description,
    angles: parseJson<Angle[]>(row.angles_json, []),
    variants: parseJson<AssetVariant[]>(row.variants_json, []),
    voice: parseJson<VoiceProfile | null>(row.voice_json, null),
    sceneMeta: parseJson<SceneMeta | null>(row.scene_meta_json, null),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class AssetsRepository {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  list(workspaceId = DEFAULT_WORKSPACE_ID, seriesId?: string | null): Asset[] {
    if (seriesId) {
      return this.db
        .prepare("SELECT * FROM assets WHERE workspace_id = ? AND (series_id = ? OR series_id IS NULL) ORDER BY updated_at DESC")
        .all(workspaceId, seriesId)
        .map(mapAsset);
    }
    return this.db
      .prepare("SELECT * FROM assets WHERE workspace_id = ? ORDER BY updated_at DESC")
      .all(workspaceId)
      .map(mapAsset);
  }

  get(id: string): Asset | null {
    const row = this.db.prepare("SELECT * FROM assets WHERE id = ?").get(id);
    return row ? mapAsset(row) : null;
  }

  create(input: {
    id: string;
    workspaceId?: string;
    seriesId?: string | null;
    kind: AssetKind;
    name: string;
    description: string;
    angles: Angle[];
    variants?: AssetVariant[];
    voice?: VoiceProfile | null;
    sceneMeta?: SceneMeta | null;
  }): Asset {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO assets (id, workspace_id, series_id, kind, name, description, angles_json, variants_json, voice_json, scene_meta_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.workspaceId || DEFAULT_WORKSPACE_ID,
        input.seriesId ?? null,
        input.kind,
        input.name,
        input.description,
        JSON.stringify(input.angles),
        JSON.stringify(input.variants || []),
        input.voice ? JSON.stringify(input.voice) : null,
        input.sceneMeta ? JSON.stringify(input.sceneMeta) : null,
        now,
        now,
      );
    return this.get(input.id)!;
  }

  addAngle(assetId: string, angle: Angle): Asset | null {
    const existing = this.get(assetId);
    if (!existing) return null;
    const next = [...existing.angles, angle];
    this.db
      .prepare("UPDATE assets SET angles_json = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(next), Date.now(), assetId);
    return this.get(assetId);
  }

  addVariant(assetId: string, variant: AssetVariant): Asset | null {
    const existing = this.get(assetId);
    if (!existing) return null;
    const next = [...existing.variants, variant];
    this.db
      .prepare("UPDATE assets SET variants_json = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(next), Date.now(), assetId);
    return this.get(assetId);
  }

  update(id: string, input: { name?: string; description?: string }): Asset | null {
    const existing = this.get(id);
    if (!existing) return null;
    this.db
      .prepare("UPDATE assets SET name = ?, description = ?, updated_at = ? WHERE id = ?")
      .run(input.name ?? existing.name, input.description ?? existing.description, Date.now(), id);
    return this.get(id);
  }

  delete(id: string): Asset | null {
    const existing = this.get(id);
    if (!existing) return null;
    this.db.prepare("DELETE FROM assets WHERE id = ?").run(id);
    return existing;
  }
}
