import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const springDir = path.join(rootDir, "apps", "api-spring");
const isWin = process.platform === "win32";
const mvnw = isWin ? path.join(springDir, "mvnw.cmd") : path.join(springDir, "mvnw");

function spawnCmd(command, args, cwd) {
  return spawn(command, args, {
    cwd,
    stdio: "inherit",
    shell: isWin && (command.endsWith(".cmd") || command === "pnpm"),
  });
}

function runMvnSync(args) {
  const res = spawnSync(mvnw, args, {
    cwd: springDir,
    stdio: "inherit",
    shell: isWin,
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

const mode = process.argv[2] || "api";
const rawProfile = process.argv[3] || "";
const hasExternalDbConfig = Boolean(process.env.SAYAI_DB_URL || process.env.SPRING_PROFILES_ACTIVE);
const profile =
  rawProfile === "default"
    ? ""
    : rawProfile || ((mode === "dev" || mode === "api") && !hasExternalDbConfig ? "local" : "");

const apiJar = path.join(springDir, "sayai-web-api", "target", "sayai-web-api-1.0.0.jar");
const workerJar = path.join(springDir, "sayai-worker", "target", "sayai-worker-1.0.0.jar");

function jarArgs(jarPath, activeProfile) {
  const args = ["-jar", jarPath];
  if (activeProfile) args.push(`--spring.profiles.active=${activeProfile}`);
  return args;
}

if (mode === "test") {
  runMvnSync(["test"]);
  process.exit(0);
}

if (mode === "worker") {
  runMvnSync(["-pl", "sayai-worker", "-am", "install", "-DskipTests"]);
  const child = spawnCmd("java", jarArgs(workerJar, profile), rootDir);
  child.on("exit", (code) => process.exit(code ?? 0));
} else if (mode === "dev") {
  runMvnSync(["-pl", "sayai-web-api", "-am", "install", "-DskipTests"]);

  const children = [
    spawnCmd("java", jarArgs(apiJar, profile), rootDir),
    spawnCmd("pnpm", ["--filter", "@sayai/studio", "dev"], rootDir),
  ];

  const shutdown = (signal) => {
    for (const child of children) {
      if (!child.killed) child.kill(signal);
    }
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  for (const child of children) {
    child.on("exit", (code) => {
      if (code && code !== 0) {
        shutdown("SIGTERM");
        process.exit(code);
      }
    });
  }
} else {
  runMvnSync(["-pl", "sayai-web-api", "-am", "install", "-DskipTests"]);
  const child = spawnCmd("java", jarArgs(apiJar, profile), rootDir);
  child.on("exit", (code) => process.exit(code ?? 0));
}
