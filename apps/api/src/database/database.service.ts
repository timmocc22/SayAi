import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { DEFAULT_WORKSPACE_ID, type Workspace } from "@sayai/contracts";
import { getConfig } from "../config.ts";
import { runMigrations } from "./migrations.ts";

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly dataDir: string;
  readonly db: DatabaseSync;

  constructor() {
    this.dataDir = getConfig().dataDir;
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.db = new DatabaseSync(path.join(this.dataDir, "sayai.sqlite"));
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    runMigrations(this.db);
  }

  getDefaultWorkspace(): Workspace {
    const row = this.db.prepare("SELECT * FROM workspaces WHERE id = ?").get(DEFAULT_WORKSPACE_ID) as any;
    if (row) {
      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    }
    const now = Date.now();
    return { id: DEFAULT_WORKSPACE_ID, name: "默认工作空间", slug: "local", createdAt: now, updatedAt: now };
  }

  onModuleDestroy(): void {
    try {
      this.db.close();
    } catch {
      /* already closed */
    }
  }
}
