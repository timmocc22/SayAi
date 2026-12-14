import { isTerminal } from "@sayai/contracts";
import type { Job } from "../types";

export function formatStamp(ms?: number | null): string {
  if (!ms) return "";
  return new Date(ms).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) {
    return `${hours}时${String(minutes).padStart(2, "0")}分${String(seconds).padStart(2, "0")}秒`;
  }
  if (minutes > 0) {
    return `${minutes}分${String(seconds).padStart(2, "0")}秒`;
  }
  return `${seconds}秒`;
}

export function getJobDurationMs(job: Job, now: number): number {
  const end = isTerminal(job.state) ? job.updatedAt : now;
  return Math.max(0, end - job.createdAt);
}

export function isShotGenerationJob(job: Job): boolean {
  return job.kind === "generate" || job.kind === "continue" || job.kind === "ken_burns";
}

export function findGenerationJob(jobs: Job[], generationId: string): Job | undefined {
  return jobs.find((job) => job.generationId === generationId && isShotGenerationJob(job));
}
