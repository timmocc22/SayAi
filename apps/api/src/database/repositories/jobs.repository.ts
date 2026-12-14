import { Inject, Injectable } from "@nestjs/common";
import {
  DEFAULT_WORKSPACE_ID,
  isTerminal,
  type Degradation,
  type Generation,
  type Job,
  type JobState,
  type ProviderId,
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

function mapGeneration(row: any): Generation {
  return {
    id: row.id,
    projectId: row.project_id,
    shotId: row.shot_id,
    provider: row.provider,
    model: row.model ?? null,
    versionIndex: row.version_index,
    videoPath: row.video_path,
    lastFramePath: row.last_frame_path,
    remoteVideoUrl: row.remote_video_url,
    upscaledPath: row.upscaled_path,
    interpolatedPath: row.interpolated_path,
    deliveryPath: row.delivery_path,
    promptSent: row.prompt_sent,
    degradations: parseJson<Degradation[]>(row.degradations_json, []),
    request: parseJson<unknown>(row.request_json, null),
    status: row.status,
    createdAt: row.created_at,
  };
}

function mapJob(row: any): Job {
  return {
    id: row.id,
    workspaceId: row.workspace_id || DEFAULT_WORKSPACE_ID,
    projectId: row.project_id,
    shotId: row.shot_id,
    generationId: row.generation_id,
    provider: row.provider,
    kind: row.kind,
    state: row.state,
    attempt: row.attempt,
    maxAttempts: row.max_attempts,
    nextRunAt: row.next_run_at,
    timeoutAt: row.timeout_at,
    pollAfter: row.poll_after,
    providerTaskId: row.provider_task_id,
    fallbackPolled: Boolean(row.fallback_polled),
    request: parseJson<Record<string, unknown> | null>(row.request_json, null),
    degradations: parseJson<Degradation[]>(row.degradations_json, []),
    error: row.error,
    outputPath: row.output_path,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class JobsRepository {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  listGenerationsByProject(projectId: string): Generation[] {
    return this.db
      .prepare("SELECT * FROM generations WHERE project_id = ? ORDER BY created_at DESC")
      .all(projectId)
      .map(mapGeneration);
  }

  getGeneration(id: string): Generation | null {
    const row = this.db.prepare("SELECT * FROM generations WHERE id = ?").get(id);
    return row ? mapGeneration(row) : null;
  }

  latestVideoForShot(shotId: string): Generation | null {
    const shot = this.db.prepare("SELECT selected_generation_id FROM shots WHERE id = ?").get(shotId) as
      | { selected_generation_id: string | null }
      | undefined;
    if (shot?.selected_generation_id) {
      const selected = this.getGeneration(shot.selected_generation_id);
      if (selected && (selected.videoPath || selected.remoteVideoUrl)) return selected;
    }
    const row = this.db
      .prepare(
        `SELECT * FROM generations
         WHERE shot_id = ? AND status = 'succeeded' AND (video_path IS NOT NULL OR remote_video_url IS NOT NULL)
         ORDER BY version_index DESC LIMIT 1`,
      )
      .get(shotId);
    return row ? mapGeneration(row) : null;
  }

  listJobsByProject(projectId: string): Job[] {
    return this.db
      .prepare("SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 100")
      .all(projectId)
      .map(mapJob);
  }

  getJob(id: string): Job | null {
    const row = this.db.prepare("SELECT * FROM jobs WHERE id = ?").get(id);
    return row ? mapJob(row) : null;
  }

  findJobByProviderTask(provider: string, taskId: string): Job | null {
    const row = this.db
      .prepare("SELECT * FROM jobs WHERE provider = ? AND provider_task_id = ? ORDER BY created_at DESC LIMIT 1")
      .get(provider, taskId);
    return row ? mapJob(row) : null;
  }

  enqueueGeneration(input: {
    workspaceId?: string;
    projectId: string;
    shotId: string;
    provider: ProviderId;
    model?: string | null;
    kind: string;
    timeoutMs: number;
  }): { job: Job; generation: Generation } {
    const now = Date.now();
    const generationId = crypto.randomUUID();
    const jobId = crypto.randomUUID();
    const max = this.db
      .prepare("SELECT MAX(version_index) AS m FROM generations WHERE shot_id = ?")
      .get(input.shotId) as { m: number | null };
    const versionIndex = (max?.m ?? 0) + 1;

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO generations (id, project_id, shot_id, provider, model, version_index, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'queued', ?)`,
        )
        .run(generationId, input.projectId, input.shotId, input.provider, input.model ?? null, versionIndex, now);

      this.db
        .prepare(
          `INSERT INTO jobs (id, workspace_id, project_id, shot_id, generation_id, provider, kind, state, next_run_at, timeout_at, request_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?)`,
        )
        .run(
          jobId,
          input.workspaceId || DEFAULT_WORKSPACE_ID,
          input.projectId,
          input.shotId,
          generationId,
          input.provider,
          input.kind,
          now,
          now + input.timeoutMs,
          input.model ? JSON.stringify({ model: input.model }) : null,
          now,
          now,
        );
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }

    return { job: this.getJob(jobId)!, generation: this.getGeneration(generationId)! };
  }

  enqueueLocal(input: {
    workspaceId?: string;
    projectId: string | null;
    shotId: string | null;
    generationId: string | null;
    kind: string;
    request: unknown;
    timeoutMs: number;
  }): Job {
    const now = Date.now();
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO jobs (id, workspace_id, project_id, shot_id, generation_id, provider, kind, state, next_run_at, timeout_at, request_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'local', ?, 'queued', ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.workspaceId || DEFAULT_WORKSPACE_ID,
        input.projectId,
        input.shotId,
        input.generationId,
        input.kind,
        now,
        now + input.timeoutMs,
        JSON.stringify(input.request),
        now,
        now,
      );
    return this.getJob(id)!;
  }

  listDueJobs(limit = 30): Job[] {
    return this.db
      .prepare(
        `SELECT * FROM jobs
         WHERE state IN ('queued', 'retry', 'polling', 'awaiting_callback')
         ORDER BY created_at ASC LIMIT ?`,
      )
      .all(limit)
      .map(mapJob);
  }

  resetInterrupted(): void {
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE jobs
         SET state = CASE WHEN provider_task_id IS NOT NULL THEN 'polling' ELSE 'queued' END,
             next_run_at = ?, updated_at = ?
         WHERE state = 'running'`,
      )
      .run(now, now);
  }

  claimRun(id: string): Job | null {
    const now = Date.now();
    const res = this.db
      .prepare(
        `UPDATE jobs SET state = 'running', attempt = attempt + 1, updated_at = ?
         WHERE id = ? AND state IN ('queued', 'retry') AND next_run_at <= ?`,
      )
      .run(now, id, now);
    return res.changes ? this.getJob(id) : null;
  }

  claimPoll(id: string, intervalMs: number): boolean {
    const now = Date.now();
    const res = this.db
      .prepare(
        `UPDATE jobs SET poll_after = ?, updated_at = ?
         WHERE id = ? AND state = 'polling' AND poll_after <= ?`,
      )
      .run(now + intervalMs, now, id, now);
    return Boolean(res.changes);
  }

  savePlan(
    jobId: string,
    generationId: string | null,
    request: unknown,
    degradations: Degradation[],
    promptSent: string,
    model?: string | null,
  ): void {
    const now = Date.now();
    const reqJson = JSON.stringify(request);
    const degJson = JSON.stringify(degradations);
    this.db
      .prepare("UPDATE jobs SET request_json = ?, degradations_json = ?, updated_at = ? WHERE id = ?")
      .run(reqJson, degJson, now, jobId);
    if (generationId) {
      this.db
        .prepare(
          `UPDATE generations
           SET request_json = ?, degradations_json = ?, prompt_sent = ?, model = COALESCE(?, model)
           WHERE id = ?`,
        )
        .run(reqJson, degJson, promptSent, model ?? null, generationId);
    }
  }

  markProviderTask(jobId: string, taskId: string, state: "polling" | "awaiting_callback"): void {
    const now = Date.now();
    this.db
      .prepare("UPDATE jobs SET provider_task_id = ?, state = ?, poll_after = ?, updated_at = ? WHERE id = ?")
      .run(taskId, state, now + 5000, now, jobId);
  }

  scheduleRetry(jobId: string, nextRunAt: number, error: string): void {
    this.db
      .prepare("UPDATE jobs SET state = 'retry', next_run_at = ?, error = ?, updated_at = ? WHERE id = ?")
      .run(nextRunAt, error, Date.now(), jobId);
  }

  markFallback(jobId: string): void {
    this.db
      .prepare("UPDATE jobs SET fallback_polled = 1, state = 'polling', poll_after = 0, updated_at = ? WHERE id = ?")
      .run(Date.now(), jobId);
  }

  cancelJob(jobId: string): Job | null {
    const job = this.getJob(jobId);
    if (!job || isTerminal(job.state)) return null;
    this.complete(job.id, job.generationId, "cancelled", "已由用户手动取消");
    return this.getJob(jobId);
  }

  retryJob(jobId: string, timeoutMs: number): Job | null {
    const job = this.getJob(jobId);
    if (!job || !["failed", "timeout", "cancelled"].includes(job.state)) return null;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE jobs
         SET state = 'queued', attempt = 0, next_run_at = ?, timeout_at = ?, error = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .run(now, now + timeoutMs, now, jobId);
    if (job.generationId) {
      this.db.prepare("UPDATE generations SET status = 'queued' WHERE id = ?").run(job.generationId);
    }
    return this.getJob(jobId);
  }

  complete(
    jobId: string,
    generationId: string | null,
    state: JobState,
    error: string | null,
    outputPath?: string | null,
    degradations?: Degradation[],
  ): void {
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE jobs
         SET state = ?, error = ?, output_path = COALESCE(?, output_path),
             degradations_json = COALESCE(?, degradations_json), updated_at = ?
         WHERE id = ?`,
      )
      .run(state, error, outputPath ?? null, degradations ? JSON.stringify(degradations) : null, now, jobId);
    if (generationId && state !== "succeeded") {
      this.db.prepare("UPDATE generations SET status = ? WHERE id = ?").run(state, generationId);
    }
  }

  completeGenerationVideo(input: {
    jobId: string;
    generationId: string;
    shotId: string;
    videoPath: string;
    lastFramePath: string | null;
    remoteVideoUrl: string | null;
  }): void {
    const now = Date.now();
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `UPDATE generations
           SET video_path = ?, last_frame_path = ?, remote_video_url = ?, status = 'succeeded'
           WHERE id = ?`,
        )
        .run(input.videoPath, input.lastFramePath, input.remoteVideoUrl, input.generationId);
      this.db
        .prepare("UPDATE shots SET selected_generation_id = COALESCE(selected_generation_id, ?), updated_at = ? WHERE id = ?")
        .run(input.generationId, now, input.shotId);
      this.db
        .prepare("UPDATE jobs SET state = 'succeeded', error = NULL, output_path = ?, updated_at = ? WHERE id = ?")
        .run(input.videoPath, now, input.jobId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  setDeliveryOutput(generationId: string, deliveryPath: string, degradations: Degradation[]): void {
    const gen = this.getGeneration(generationId);
    if (!gen) return;
    const merged = [...gen.degradations, ...degradations];
    this.db
      .prepare("UPDATE generations SET delivery_path = ?, degradations_json = ? WHERE id = ?")
      .run(deliveryPath, JSON.stringify(merged), generationId);
  }
}
