package com.sayai.server.service

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper
import com.sayai.server.common.DomainConstants
import com.sayai.server.common.util.IdUtils
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.domain.dto.Degradation
import com.sayai.server.domain.dto.GenerationView
import com.sayai.server.domain.dto.JobView
import com.sayai.server.domain.dto.toView
import com.sayai.server.domain.entity.GenerationEntity
import com.sayai.server.domain.entity.JobEntity
import com.sayai.server.domain.mapper.GenerationMapper
import com.sayai.server.domain.mapper.JobMapper
import com.sayai.server.domain.mapper.ProjectMapper
import com.sayai.server.domain.mapper.ShotMapper
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

@Service
class JobService(
    private val jobMapper: JobMapper,
    private val generationMapper: GenerationMapper,
    private val shotMapper: ShotMapper,
    private val projectMapper: ProjectMapper,
) {
    data class EnqueuedGeneration(val job: JobView, val generation: GenerationView)

    fun listGenerationsByProject(projectId: String): List<GenerationView> =
        generationMapper.selectList(
            QueryWrapper<GenerationEntity>().eq("project_id", projectId).orderByDesc("created_at"),
        ).map { it.toView() }

    fun getGeneration(workspaceId: String?, generationId: String?): GenerationView? {
        if (!IdUtils.isValidId(generationId)) return null
        val gen = generationMapper.selectById(generationId) ?: return null
        if (workspaceId != null) {
            val project = projectMapper.selectById(gen.projectId) ?: return null
            if (project.workspaceId != workspaceId) return null
        }
        return gen.toView()
    }

    fun latestVideoForShot(shotId: String): GenerationView? {
        val shot = shotMapper.selectById(shotId)
        if (shot?.selectedGenerationId != null) {
            val selected = generationMapper.selectById(shot.selectedGenerationId)
            if (selected != null && (selected.videoPath != null || selected.remoteVideoUrl != null)) {
                return selected.toView()
            }
        }
        return generationMapper.findLatestSucceededForShot(shotId)?.toView()
    }

    fun listJobsByProject(projectId: String): List<JobView> =
        jobMapper.selectList(
            QueryWrapper<JobEntity>().eq("project_id", projectId).orderByDesc("created_at").last("LIMIT 100"),
        ).map { it.toView() }

    fun getJob(workspaceId: String?, jobId: String?): JobView? {
        if (!IdUtils.isValidId(jobId)) return null
        val job = jobMapper.selectById(jobId) ?: return null
        if (workspaceId != null && job.workspaceId != workspaceId) return null
        return job.toView()
    }

    fun findJobByProviderTask(provider: String, taskId: String): JobView? =
        jobMapper.selectOne(
            QueryWrapper<JobEntity>()
                .eq("provider", provider)
                .eq("provider_task_id", taskId)
                .orderByDesc("created_at")
                .last("LIMIT 1"),
        )?.toView()

    @Transactional
    fun enqueueGeneration(
        workspaceId: String,
        projectId: String,
        shotId: String,
        provider: String,
        model: String?,
        kind: String,
        timeoutMs: Long,
    ): EnqueuedGeneration {
        val now = System.currentTimeMillis()
        val versionIndex = (generationMapper.findMaxVersionIndex(shotId) ?: 0) + 1
        val gen = GenerationEntity(
            id = IdUtils.newId(),
            projectId = projectId,
            shotId = shotId,
            provider = provider,
            model = model,
            versionIndex = versionIndex,
            promptSent = "",
            degradationsJson = "[]",
            status = "queued",
            createdAt = now,
        )
        generationMapper.insert(gen)

        val job = JobEntity(
            id = IdUtils.newId(),
            workspaceId = workspaceId,
            projectId = projectId,
            shotId = shotId,
            generationId = gen.id,
            provider = provider,
            kind = kind,
            state = "queued",
            attempt = 0,
            maxAttempts = 5,
            nextRunAt = now,
            timeoutAt = now + timeoutMs,
            pollAfter = 0L,
            fallbackPolled = false,
            requestJson = model?.let { JsonUtils.toJson(mapOf("model" to it)) },
            degradationsJson = "[]",
            createdAt = now,
            updatedAt = now,
        )
        jobMapper.insert(job)
        return EnqueuedGeneration(job.toView(), gen.toView())
    }

    fun enqueueLocal(
        workspaceId: String,
        projectId: String?,
        shotId: String?,
        generationId: String?,
        kind: String,
        request: Any?,
        timeoutMs: Long,
    ): JobView {
        val now = System.currentTimeMillis()
        val job = JobEntity(
            id = IdUtils.newId(),
            workspaceId = workspaceId,
            projectId = projectId,
            shotId = shotId,
            generationId = generationId,
            provider = "local",
            kind = kind,
            state = "queued",
            attempt = 0,
            maxAttempts = 5,
            nextRunAt = now,
            timeoutAt = now + timeoutMs,
            pollAfter = 0L,
            fallbackPolled = false,
            requestJson = request?.let { JsonUtils.toJson(it) },
            degradationsJson = "[]",
            createdAt = now,
            updatedAt = now,
        )
        jobMapper.insert(job)
        return job.toView()
    }

    fun listDueJobs(limit: Int): List<JobView> = jobMapper.listDueJobs(limit).map { it.toView() }

    fun resetInterrupted() {
        jobMapper.resetInterrupted(System.currentTimeMillis())
    }

    fun claimRun(jobId: String, timeoutMs: Long = JobSchedulerService.PROVIDER_TIMEOUT_MS): JobView? {
        val now = System.currentTimeMillis()
        return if (jobMapper.claimRun(jobId, now, now + timeoutMs) > 0) getJob(null, jobId) else null
    }

    fun claimPoll(jobId: String, intervalMs: Long): Boolean {
        val now = System.currentTimeMillis()
        return jobMapper.claimPoll(jobId, now, now + intervalMs) > 0
    }

    @Transactional
    fun savePlan(
        jobId: String,
        generationId: String?,
        request: Any?,
        degradations: List<Degradation>,
        promptSent: String?,
        model: String?,
    ) {
        val now = System.currentTimeMillis()
        val reqJson = JsonUtils.toJson(request)
        val degJson = JsonUtils.toJson(degradations)

        jobMapper.update(
            null,
            UpdateWrapper<JobEntity>()
                .eq("id", jobId)
                .set("request_json", reqJson)
                .set("degradations_json", degJson)
                .set("updated_at", now),
        )

        if (generationId != null) {
            val update = UpdateWrapper<GenerationEntity>()
                .eq("id", generationId)
                .set("request_json", reqJson)
                .set("degradations_json", degJson)
                .set("prompt_sent", promptSent.orEmpty())
            if (model != null) update.set("model", model)
            generationMapper.update(null, update)
        }
    }

    fun markProviderTask(jobId: String, providerTaskId: String, state: String) {
        val now = System.currentTimeMillis()
        jobMapper.update(
            null,
            UpdateWrapper<JobEntity>()
                .eq("id", jobId)
                .set("provider_task_id", providerTaskId)
                .set("state", state)
                .set("poll_after", now + 5000L)
                .set("updated_at", now),
        )
    }

    fun scheduleRetry(jobId: String, nextRunAt: Long, error: String?) {
        jobMapper.update(
            null,
            UpdateWrapper<JobEntity>()
                .eq("id", jobId)
                .set("state", "retry")
                .set("next_run_at", nextRunAt)
                .set("error", error)
                .set("updated_at", System.currentTimeMillis()),
        )
    }

    fun markFallback(jobId: String) {
        jobMapper.update(
            null,
            UpdateWrapper<JobEntity>()
                .eq("id", jobId)
                .set("fallback_polled", true)
                .set("state", "polling")
                .set("poll_after", 0L)
                .set("updated_at", System.currentTimeMillis()),
        )
    }

    @Transactional
    fun cancelJob(workspaceId: String, jobId: String): JobView? {
        val job = getJob(workspaceId, jobId) ?: return null
        if (DomainConstants.isTerminalState(job.state)) return null
        complete(job.id, job.generationId, "cancelled", "已由用户手动取消")
        return getJob(workspaceId, jobId)
    }

    @Transactional
    fun retryJob(workspaceId: String?, jobId: String, timeoutMs: Long): JobView? {
        val job = jobMapper.selectById(jobId) ?: return null
        if (workspaceId != null && job.workspaceId != workspaceId) return null
        if (job.state !in setOf("failed", "timeout", "cancelled")) return null
        val now = System.currentTimeMillis()
        jobMapper.update(
            null,
            UpdateWrapper<JobEntity>()
                .eq("id", jobId)
                .set("state", "queued")
                .set("attempt", 0)
                .set("next_run_at", now)
                .set("timeout_at", now + timeoutMs)
                .set("error", null)
                .set("updated_at", now),
        )
        job.generationId?.let { gid ->
            generationMapper.update(null, UpdateWrapper<GenerationEntity>().eq("id", gid).set("status", "queued"))
        }
        return jobMapper.selectById(jobId)?.toView()
    }

    @Transactional
    fun complete(
        jobId: String,
        generationId: String?,
        state: String,
        error: String?,
        outputPath: String? = null,
        degradations: List<Degradation>? = null,
    ) {
        val update = UpdateWrapper<JobEntity>()
            .eq("id", jobId)
            .set("state", state)
            .set("error", error)
            .set("updated_at", System.currentTimeMillis())
        if (outputPath != null) update.set("output_path", outputPath)
        if (degradations != null) update.set("degradations_json", JsonUtils.toJson(degradations))
        jobMapper.update(null, update)

        if (generationId != null && state != "succeeded") {
            generationMapper.update(null, UpdateWrapper<GenerationEntity>().eq("id", generationId).set("status", state))
        }
    }

    @Transactional
    fun completeGenerationVideo(
        jobId: String,
        generationId: String,
        shotId: String,
        videoPath: String,
        lastFramePath: String?,
        remoteVideoUrl: String?,
    ) {
        val now = System.currentTimeMillis()
        generationMapper.update(
            null,
            UpdateWrapper<GenerationEntity>()
                .eq("id", generationId)
                .set("video_path", videoPath)
                .set("last_frame_path", lastFramePath)
                .set("remote_video_url", remoteVideoUrl)
                .set("status", "succeeded"),
        )
        shotMapper.assignSelectedGenerationIfEmpty(shotId, generationId, now)
        jobMapper.update(
            null,
            UpdateWrapper<JobEntity>()
                .eq("id", jobId)
                .set("state", "succeeded")
                .set("error", null)
                .set("output_path", videoPath)
                .set("updated_at", now),
        )
    }

    fun setDeliveryOutput(generationId: String, deliveryPath: String, extraDegradations: List<Degradation>) {
        val view = getGeneration(null, generationId) ?: return
        val merged = view.degradations + extraDegradations
        generationMapper.update(
            null,
            UpdateWrapper<GenerationEntity>()
                .eq("id", generationId)
                .set("delivery_path", deliveryPath)
                .set("degradations_json", JsonUtils.toJson(merged)),
        )
    }
}
