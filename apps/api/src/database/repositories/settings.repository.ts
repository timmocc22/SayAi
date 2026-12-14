import { Inject, Injectable } from "@nestjs/common";
import { DEFAULT_WORKSPACE_ID, type ProviderId, type ProviderSettingsInput } from "@sayai/contracts";
import { DatabaseService } from "../database.service.ts";

export type StoredProviderSetting = {
  providerId: ProviderId;
  workspaceId: string;
  apiKey: string | null;
  baseUrl: string | null;
  model: string | null;
  providerWorkspaceId: string | null;
  region: string | null;
  enabled: boolean;
  updatedAt: number;
};

function mapRow(row: any): StoredProviderSetting {
  return {
    providerId: row.provider_id,
    workspaceId: row.workspace_id || DEFAULT_WORKSPACE_ID,
    apiKey: row.api_key ?? null,
    baseUrl: row.base_url ?? null,
    model: row.model ?? null,
    providerWorkspaceId: row.provider_workspace_id ?? null,
    region: row.region ?? null,
    enabled: row.enabled !== 0,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class SettingsRepository {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  listProviderSettings(workspaceId = DEFAULT_WORKSPACE_ID): StoredProviderSetting[] {
    return this.db
      .prepare("SELECT * FROM provider_settings WHERE workspace_id = ?")
      .all(workspaceId)
      .map(mapRow);
  }

  getProviderSetting(providerId: ProviderId, workspaceId = DEFAULT_WORKSPACE_ID): StoredProviderSetting | null {
    const row = this.db
      .prepare("SELECT * FROM provider_settings WHERE provider_id = ? AND workspace_id = ?")
      .get(providerId, workspaceId);
    return row ? mapRow(row) : null;
  }

  upsertProviderSetting(
    providerId: ProviderId,
    input: ProviderSettingsInput,
    workspaceId = DEFAULT_WORKSPACE_ID,
  ): StoredProviderSetting {
    const existing = this.getProviderSetting(providerId, workspaceId);
    const now = Date.now();
    const apiKey = input.clearApiKey
      ? null
      : input.apiKey !== undefined
        ? input.apiKey || null
        : (existing?.apiKey ?? null);
    const baseUrl = input.baseUrl !== undefined ? input.baseUrl || null : (existing?.baseUrl ?? null);
    const model = input.model !== undefined ? input.model || null : (existing?.model ?? null);
    const providerWorkspaceId =
      input.workspaceId !== undefined ? input.workspaceId || null : (existing?.providerWorkspaceId ?? null);
    const region = input.region !== undefined ? input.region || null : (existing?.region ?? null);
    const enabled = input.enabled !== undefined ? input.enabled : (existing?.enabled ?? true);

    this.db
      .prepare(
        `INSERT INTO provider_settings (provider_id, workspace_id, api_key, base_url, model, provider_workspace_id, region, enabled, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(provider_id) DO UPDATE SET
           api_key = excluded.api_key,
           base_url = excluded.base_url,
           model = excluded.model,
           provider_workspace_id = excluded.provider_workspace_id,
           region = excluded.region,
           enabled = excluded.enabled,
           updated_at = excluded.updated_at`,
      )
      .run(providerId, workspaceId, apiKey, baseUrl, model, providerWorkspaceId, region, enabled ? 1 : 0, now);

    return this.getProviderSetting(providerId, workspaceId)!;
  }
}
