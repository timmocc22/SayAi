import type { ProviderId } from "@sayai/contracts";
import { happywanAdapter } from "./adapters/happywan.ts";
import { minimaxAdapter } from "./adapters/minimax.ts";
import { openaiCompatibleAdapter } from "./adapters/openai-compatible.ts";
import { seedanceAdapter } from "./adapters/seedance.ts";
import type { ProviderAdapter } from "./types.ts";

export class ProviderRegistry {
  private readonly adapters = new Map<ProviderId, ProviderAdapter>();

  register(adapter: ProviderAdapter): this {
    this.adapters.set(adapter.id, adapter);
    return this;
  }

  get(id: ProviderId): ProviderAdapter | undefined {
    return this.adapters.get(id);
  }

  require(id: ProviderId): ProviderAdapter {
    const adapter = this.adapters.get(id);
    if (!adapter) throw new Error(`未注册的供应商适配器：${id}`);
    return adapter;
  }

  has(id: ProviderId): boolean {
    return this.adapters.has(id);
  }

  list(): ProviderAdapter[] {
    return [...this.adapters.values()];
  }
}

export function createDefaultRegistry(): ProviderRegistry {
  return new ProviderRegistry()
    .register(seedanceAdapter)
    .register(minimaxAdapter)
    .register(happywanAdapter)
    .register(openaiCompatibleAdapter);
}

export const defaultRegistry = createDefaultRegistry();
