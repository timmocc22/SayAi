import { Inject, Injectable } from "@nestjs/common";
import {
  DEFAULT_DELIVERY,
  DEFAULT_SERIES_ID,
  DEFAULT_WORKSPACE_ID,
  type DeliverySpec,
  type Series,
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

function mapSeries(row: any): Series {
  return {
    id: row.id,
    workspaceId: row.workspace_id || DEFAULT_WORKSPACE_ID,
    name: row.name,
    logline: row.logline || "",
    stylePrompt: row.style_prompt || "",
    defaultDelivery: parseJson<DeliverySpec>(row.default_delivery_json, DEFAULT_DELIVERY),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class SeriesRepository {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  list(workspaceId = DEFAULT_WORKSPACE_ID): Series[] {
    return this.db
      .prepare("SELECT * FROM series WHERE workspace_id = ? ORDER BY updated_at DESC")
      .all(workspaceId)
      .map(mapSeries);
  }

  get(id: string): Series | null {
    const row = this.db.prepare("SELECT * FROM series WHERE id = ?").get(id);
    return row ? mapSeries(row) : null;
  }

  getOrDefault(id?: string | null): Series {
    if (id) {
      const found = this.get(id);
      if (found) return found;
    }
    const existing = this.get(DEFAULT_SERIES_ID);
    if (existing) return existing;
    return this.create({ name: "默认剧目" });
  }

  create(input: {
    name: string;
    logline?: string;
    stylePrompt?: string;
    defaultDelivery?: DeliverySpec;
    workspaceId?: string;
  }): Series {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO series (id, workspace_id, name, logline, style_prompt, default_delivery_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.workspaceId || DEFAULT_WORKSPACE_ID,
        input.name,
        input.logline || "",
        input.stylePrompt || "",
        JSON.stringify(input.defaultDelivery || DEFAULT_DELIVERY),
        now,
        now,
      );
    return this.get(id)!;
  }

  update(
    id: string,
    input: { name?: string; logline?: string; stylePrompt?: string; defaultDelivery?: DeliverySpec },
  ): Series | null {
    const existing = this.get(id);
    if (!existing) return null;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE series
         SET name = ?, logline = ?, style_prompt = ?, default_delivery_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.name ?? existing.name,
        input.logline ?? existing.logline,
        input.stylePrompt ?? existing.stylePrompt,
        JSON.stringify(input.defaultDelivery ?? existing.defaultDelivery),
        now,
        id,
      );
    return this.get(id);
  }
}
