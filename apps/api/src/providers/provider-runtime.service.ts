import { Inject, Injectable } from "@nestjs/common";
import type { ProviderId, ProviderSettingsInput, ProviderStatusView } from "@sayai/contracts";
import {
  createDefaultRegistry,
  maskApiKey,
  type ProviderAdapter,
  type ProviderRegistry,
  type ResolvedProviderRuntime,
} from "@sayai/providers";
import { getConfig, isLoopbackBase } from "../config.ts";
import { SettingsRepository } from "../database/repositories/settings.repository.ts";
import { EventBusService } from "../events/event-bus.service.ts";

function envValue(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

@Injectable()
export class ProviderRuntimeService {
  readonly registry: ProviderRegistry;

  constructor(
    @Inject(SettingsRepository) private readonly settings: SettingsRepository,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {
    this.registry = createDefaultRegistry();
  }

  hasProvider(id: ProviderId): boolean {
    return this.registry.has(id);
  }

  getAdapter(id: ProviderId): ProviderAdapter | undefined {
    return this.registry.get(id);
  }

  listAdapters(): ProviderAdapter[] {
    return this.registry.list();
  }

  resolveRuntime(id: ProviderId, modelOverride?: string | null): ResolvedProviderRuntime {
    const adapter = this.registry.require(id);
    const stored = this.settings.getProviderSetting(id);
    const envPrefix = id.toUpperCase().replace(/[^A-Z0-9]/g, "_");

    const envKey = envValue(adapter.keyEnvName);
    const envBaseUrl = envValue(`${envPrefix}_BASE_URL`);
    const envModel = envValue(`${envPrefix}_MODEL`);
    const envWorkspaceId = envValue(`${envPrefix}_WORKSPACE_ID`);
    const envRegion = envValue(`${envPrefix}_REGION`);

    const key = stored?.apiKey || envKey || null;
    const baseUrl = stored?.baseUrl || envBaseUrl || null;
    const workspaceId = stored?.providerWorkspaceId || envWorkspaceId || "";
    const region = stored?.region || envRegion || adapter.defaultRegion || "ap-southeast-1";
    const model = modelOverride || stored?.model || envModel || adapter.capabilities.defaultModel;
    const enabled = stored ? stored.enabled : true;
    const source: "ui" | "env" | "none" = stored?.apiKey ? "ui" : envKey ? "env" : "none";
    const origin = adapter.resolveOrigin({
      baseUrl,
      workspaceId: workspaceId || null,
      region,
    });

    return {
      id,
      label: adapter.label,
      key,
      keyEnvName: adapter.keyEnvName,
      model,
      origin,
      workspaceId,
      region,
      enabled,
      source,
      mode: adapter.mode,
    };
  }

  readiness(id: ProviderId): { configured: boolean; detail: string } {
    const adapter = this.registry.get(id);
    if (!adapter) return { configured: false, detail: "未注册的供应商" };
    const runtime = this.resolveRuntime(id);
    if (!runtime.enabled) return { configured: false, detail: "已在设置中停用" };
    if (!runtime.key) return { configured: false, detail: "未配置" };
    if (!runtime.origin) {
      return {
        configured: false,
        detail: adapter.capabilities.requiresWorkspaceOrigin
          ? "缺少工作空间地址或 Workspace ID"
          : "缺少接口地址（Base URL）",
      };
    }
    return { configured: true, detail: "已就绪" };
  }

  effectiveTransport(id: ProviderId): "poll" | "webhook" {
    const adapter = this.registry.get(id);
    if (!adapter || !adapter.capabilities.supportsWebhook) return "poll";
    const cfg = getConfig();
    return isLoopbackBase(cfg.publicBase) ? "poll" : "webhook";
  }

  listStatusViews(): ProviderStatusView[] {
    return this.registry.list().map((adapter) => {
      const runtime = this.resolveRuntime(adapter.id);
      const ready = this.readiness(adapter.id);
      return {
        id: adapter.id,
        label: adapter.label,
        description: adapter.description,
        configured: ready.configured,
        enabled: runtime.enabled,
        source: runtime.source,
        detail: ready.detail,
        mode: adapter.mode,
        effective: this.effectiveTransport(adapter.id),
        model: runtime.model,
        baseUrl: runtime.origin || adapter.defaultBaseUrl || "",
        workspaceId: runtime.workspaceId,
        region: runtime.region,
        hasApiKey: Boolean(runtime.key),
        maskedKey: maskApiKey(runtime.key),
        capabilities: adapter.capabilities,
      };
    });
  }

  updateSettings(id: ProviderId, input: ProviderSettingsInput): ProviderStatusView {
    this.registry.require(id);
    this.settings.upsertProviderSetting(id, input);
    this.events.emit({ type: "settings.updated", at: Date.now() });
    return this.listStatusViews().find((item) => item.id === id)!;
  }
}
