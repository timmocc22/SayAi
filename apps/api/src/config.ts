import fs from "node:fs";
import path from "node:path";

export function loadEnv(file?: string): void {
  const candidates = file
    ? [file]
    : [path.join(process.cwd(), ".env"), path.resolve(process.cwd(), "../../.env")];
  const target = candidates.find((candidate) => fs.existsSync(candidate));
  if (!target) return;
  const text = fs.readFileSync(target, "utf8");
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Z0-9_]+$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function env(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

export type AppConfig = {
  host: string;
  port: number;
  dataDir: string;
  publicBase: string | null;
};

export function isLoopbackBase(base: string | null): boolean {
  if (!base) return true;
  try {
    const url = new URL(base);
    return url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1";
  } catch {
    return true;
  }
}

export function getConfig(): AppConfig {
  const port = Number(env("SAYAI_PORT") ?? "8787");
  return {
    host: env("SAYAI_HOST") || "127.0.0.1",
    port: Number.isFinite(port) ? port : 8787,
    dataDir: path.resolve(env("SAYAI_DATA_DIR") || path.join(process.cwd(), "data")),
    publicBase: env("SAYAI_PUBLIC_BASE")?.replace(/\/+$/, "") ?? null,
  };
}
