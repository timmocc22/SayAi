package com.sayai.server.controller

import com.fasterxml.jackson.databind.JsonNode
import com.sayai.server.common.DomainConstants
import com.sayai.server.common.context.WorkspaceContextHolder
import com.sayai.server.common.exception.ApiException
import com.sayai.server.common.util.IdUtils
import com.sayai.server.common.validation.InputNormalizer
import com.sayai.server.domain.dto.JobView
import com.sayai.server.event.EventBus
import com.sayai.server.event.StudioEvent
import com.sayai.server.provider.ProviderRuntimeService
import com.sayai.server.provider.multimodal.MiniMaxMultimodalClient
import com.sayai.server.service.*
import com.sayai.server.service.JobService.EnqueuedGeneration
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/api")
class GenerationController(
    private val projectService: ProjectService,
    private val jobService: JobService,
    private val schedulerService: JobSchedulerService,
    private val providerRuntime: ProviderRuntimeService,
    private val eventBus: EventBus,
) {
    @PostMapping("/projects/{id}/generate-batch")
    fun generateBatch(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, Any> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val project = projectService.requireProject(wsId, id)
        val row = body.orEmpty()
        val allShots = projectService.listShots(project.id)
        val filterSet = (row["shotIds"] as? List<*>)
            ?.filterIsInstance<String>()
            ?.filter { IdUtils.isValidId(it) }
            ?.toSet()
        val targets = if (filterSet != null) allShots.filter { it.id in filterSet } else allShots

        val onlyPending = row["onlyPending"] != false
        val chainContinue = row["chainContinue"] != false
        val activeShotIds = jobService.listJobsByProject(project.id)
            .filter { !DomainConstants.isTerminalState(it.state) && it.shotId != null }
            .mapNotNull { it.shotId }
            .toSet()
        val completedShotIds = jobService.listGenerationsByProject(project.id)
            .filter { !it.videoPath.isNullOrBlank() }
            .map { it.shotId }
            .toSet()
        val readyOrQueuedShotIds = (completedShotIds + activeShotIds).toMutableSet()
        val shotIndexById = allShots.withIndex().associate { (idx, s) -> s.id to idx }

        val provider = InputNormalizer.asString(row["provider"], 60)
        val model = InputNormalizer.asString(row["model"], 120).trim().ifEmpty { null }
        val submitted = mutableListOf<Map<String, String>>()
        val skipped = mutableListOf<Map<String, String>>()

        for (shot in targets) {
            when {
                shot.id in activeShotIds ->
                    skipped += mapOf("shotId" to shot.id, "title" to shot.title, "reason" to "已有任务在执行中")
                onlyPending && shot.id in completedShotIds ->
                    skipped += mapOf("shotId" to shot.id, "title" to shot.title, "reason" to "已生成成片")
                shot.motionMode == "ken_burns" -> {
                    if (shot.keyframePath.isNullOrBlank()) {
                        skipped += mapOf("shotId" to shot.id, "title" to shot.title, "reason" to "缺少首帧定妆图")
                    } else {
                        val res = jobService.enqueueGeneration(
                            wsId,
                            shot.projectId,
                            shot.id,
                            "local",
                            "ken-burns-2.5d",
                            "ken_burns",
                            JobSchedulerService.LOCAL_TIMEOUT_MS,
                        )
                        eventBus.publish(StudioEvent.jobUpdated(wsId, shot.projectId, res.job.id, res.job.state))
                        readyOrQueuedShotIds += shot.id
                        submitted += mapOf("shotId" to shot.id, "jobId" to res.job.id, "kind" to "ken_burns")
                    }
                }
                else -> {
                    requireSupportedProvider(provider)
                    val shotIdx = shotIndexById[shot.id] ?: -1
                    val canContinue = chainContinue && shotIdx > 0 && allShots[shotIdx - 1].id in readyOrQueuedShotIds
                    val kind = if (canContinue) "continue" else "generate"
                    val res = jobService.enqueueGeneration(
                        wsId,
                        shot.projectId,
                        shot.id,
                        provider,
                        model,
                        kind,
                        JobSchedulerService.PROVIDER_TIMEOUT_MS,
                    )
                    eventBus.publish(StudioEvent.jobUpdated(wsId, shot.projectId, res.job.id, res.job.state))
                    readyOrQueuedShotIds += shot.id
                    submitted += mapOf("shotId" to shot.id, "jobId" to res.job.id, "kind" to kind)
                }
            }
        }
        return mapOf(
            "submitted" to submitted.size,
            "items" to submitted,
            "skipped" to skipped,
            "chainContinue" to chainContinue,
        )
    }

    @PostMapping("/shots/{id}/generate")
    fun generate(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): EnqueuedGeneration =
        enqueueShotJob(id, "generate", body)

    @PostMapping("/shots/{id}/continue")
    fun continueShot(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): EnqueuedGeneration =
        enqueueShotJob(id, "continue", body)

    @PostMapping("/shots/{id}/render-static")
    fun renderStatic(@PathVariable("id") id: String): EnqueuedGeneration {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val shot = projectService.getShot(wsId, id) ?: throw ApiException.notFound("分镜不存在")
        if (shot.keyframePath.isNullOrBlank()) {
            throw ApiException.badRequest("请先为该分镜上传首帧定妆图，再执行 2.5D 静态运镜渲染")
        }
        val res = jobService.enqueueGeneration(
            wsId,
            shot.projectId,
            shot.id,
            "local",
            "ken-burns-2.5d",
            "ken_burns",
            JobSchedulerService.LOCAL_TIMEOUT_MS,
        )
        eventBus.publish(StudioEvent.jobUpdated(wsId, shot.projectId, res.job.id, res.job.state))
        return res
    }

    @PostMapping("/shots/{id}/select")
    fun selectGeneration(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, Boolean> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val genId = InputNormalizer.asString(body?.get("generationId"), 80)
        if (!IdUtils.isValidId(id) || !IdUtils.isValidId(genId) || !projectService.setSelectedGeneration(wsId, id, genId)) {
            throw ApiException.badRequest("无法选用该版本")
        }
        projectService.getShot(wsId, id)?.let { eventBus.publish(StudioEvent.projectUpdated(wsId, it.projectId)) }
        return mapOf("ok" to true)
    }

    @PostMapping("/generations/{id}/deliver")
    fun deliver(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, JobView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val gen = jobService.getGeneration(wsId, id) ?: throw ApiException.notFound("成片版本不存在")
        val scale = body?.get("scale") != false
        val interpolate = body?.get("interpolate") != false
        val job = jobService.enqueueLocal(
            wsId,
            gen.projectId,
            gen.shotId,
            gen.id,
            "deliver",
            mapOf("scale" to scale, "interpolate" to interpolate),
            JobSchedulerService.LOCAL_TIMEOUT_MS,
        )
        eventBus.publish(StudioEvent.jobUpdated(wsId, gen.projectId, job.id, job.state))
        return mapOf("job" to job)
    }

    @PostMapping("/jobs/{id}/cancel")
    fun cancelJob(@PathVariable("id") id: String): Map<String, JobView> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("任务编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val cancelled = jobService.cancelJob(wsId, id) ?: throw ApiException.badRequest("任务不存在或已处于终态")
        eventBus.publish(StudioEvent.jobUpdated(wsId, cancelled.projectId, cancelled.id, cancelled.state))
        return mapOf("job" to cancelled)
    }

    @PostMapping("/jobs/{id}/retry")
    fun retryJob(@PathVariable("id") id: String): Map<String, JobView> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("任务编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val existing = jobService.getJob(wsId, id) ?: throw ApiException.notFound("任务不存在")
        val timeout = if (existing.provider == "local") JobSchedulerService.LOCAL_TIMEOUT_MS else JobSchedulerService.PROVIDER_TIMEOUT_MS
        val retried = jobService.retryJob(wsId, id, timeout) ?: throw ApiException.badRequest("仅失败、超时或已取消的任务可以重试")
        eventBus.publish(StudioEvent.jobUpdated(wsId, retried.projectId, retried.id, retried.state))
        return mapOf("job" to retried)
    }

    @PostMapping("/callbacks/{provider}")
    fun handleCallback(@PathVariable("provider") provider: String, @RequestBody(required = false) payload: JsonNode?): Any {
        val adapter = providerRuntime.getAdapter(provider) ?: throw ApiException.notFound("未注册该供应商回调接口")
        adapter.handleCallbackChallenge(payload)?.let { return it }
        schedulerService.ingestCallback(provider, payload)
        return mapOf("ok" to true)
    }

    private fun enqueueShotJob(shotId: String, kind: String, body: Map<String, Any?>?): EnqueuedGeneration {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val shot = projectService.getShot(wsId, shotId) ?: throw ApiException.notFound("分镜不存在")
        val provider = InputNormalizer.asString(body?.get("provider"), 60)
        requireSupportedProvider(provider)
        val model = InputNormalizer.asString(body?.get("model"), 120).trim().ifEmpty { null }
        val res = jobService.enqueueGeneration(
            wsId,
            shot.projectId,
            shot.id,
            provider,
            model,
            kind,
            JobSchedulerService.PROVIDER_TIMEOUT_MS,
        )
        eventBus.publish(StudioEvent.jobUpdated(wsId, shot.projectId, res.job.id, res.job.state))
        return res
    }

    private fun requireSupportedProvider(provider: String) {
        if (!providerRuntime.hasProvider(provider)) {
            val names = providerRuntime.listAdapters().joinToString(" / ") { it.id }
            throw ApiException.badRequest("不支持的视频供应商，可选：$names")
        }
    }
}

@RestController
@RequestMapping("/api/ai")
class AiController(private val aiService: AiMultimodalService) {

    @PostMapping("/projects/{id}/keyframes/batch")
    fun batchKeyframes(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, Any> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("分集编号格式无效")
        val onlyMissing = body?.get("onlyMissing") != false
        val shotIds = (body?.get("shotIds") as? List<*>)?.filterIsInstance<String>()?.filter { IdUtils.isValidId(it) }
        return aiService.generateProjectKeyframesBatch(WorkspaceContextHolder.currentWorkspaceId(), id, onlyMissing, shotIds)
    }

    @PostMapping("/shots/{id}/keyframe")
    fun shotKeyframe(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, Any?> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("分镜编号格式无效")
        return aiService.generateShotKeyframe(
            WorkspaceContextHolder.currentWorkspaceId(),
            id,
            InputNormalizer.asString(body?.get("prompt"), 2000),
        )
    }

    @PostMapping("/assets/{id}/generate-angle")
    fun assetAngle(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, Any?> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("资产编号格式无效")
        val label = InputNormalizer.asString(body?.get("label"), 40).trim().ifEmpty { "AI 定妆图" }
        return aiService.generateAssetReference(WorkspaceContextHolder.currentWorkspaceId(), id, label)
    }

    @GetMapping("/voices")
    fun listVoices(): Map<String, Any> = mapOf("voices" to aiService.listVoicePresets())

    @PostMapping("/projects/{id}/tts")
    fun synthesizeSpeech(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, Any?> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("分集编号格式无效")
        val row = body.orEmpty()
        val text = InputNormalizer.asString(row["text"], 5000).trim().ifEmpty {
            throw ApiException.badRequest("请输入需要合成配音的台词内容")
        }
        return aiService.synthesizeSpeech(
            workspaceId = WorkspaceContextHolder.currentWorkspaceId(),
            projectId = id,
            name = InputNormalizer.asString(row["name"], 80),
            text = text,
            voiceId = InputNormalizer.asString(row["voiceId"], 80).trim().ifEmpty { "female-yujie" },
            speed = InputNormalizer.asDouble(row["speed"], 1.0),
            emotion = InputNormalizer.asString(row["emotion"], 40).trim().ifEmpty { "neutral" },
            appendToTimeline = row["appendToTimeline"] != false,
        )
    }

    @PostMapping("/director/chat")
    fun directorChat(@RequestBody(required = false) body: Map<String, Any?>?): Map<String, Any?> {
        WorkspaceContextHolder.requireWritePermission()
        val row = body.orEmpty()
        val history = (row["history"] as? List<*>)
            ?.mapNotNull { item ->
                val map = item as? Map<*, *> ?: return@mapNotNull null
                val role = InputNormalizer.asString(map["role"], 20).trim()
                val content = InputNormalizer.asString(map["content"], 4000).trim()
                if (role.isNotEmpty() && content.isNotEmpty()) {
                    MiniMaxMultimodalClient.DirectorChatMessage(role, content)
                } else {
                    null
                }
            }
            .orEmpty()
        return aiService.chatDirectorPlan(
            workspaceId = WorkspaceContextHolder.currentWorkspaceId(),
            message = InputNormalizer.asString(row["message"], 50000),
            stylePrompt = InputNormalizer.asString(row["stylePrompt"], 2000),
            sourceScript = InputNormalizer.asString(row["sourceScript"], 50000),
            history = history,
            currentPlan = row["currentPlan"],
        )
    }

    @PostMapping("/projects/{id}/apply-plan")
    fun applyDirectorPlan(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, Any?> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("分集编号格式无效")
        val row = body.orEmpty()
        val directorScript = (row["directorScript"] as? String)?.let { InputNormalizer.asString(it, 50000) }
        return aiService.applyDirectorPlan(
            workspaceId = WorkspaceContextHolder.currentWorkspaceId(),
            projectId = id,
            directorScript = directorScript,
            planRaw = row["plan"],
            model = InputNormalizer.asString(row["model"], 120),
            replaceExistingEmptyShots = row["replaceExistingEmptyShots"] != false,
        )
    }

    @PostMapping("/projects/{id}/breakdown")
    fun breakdownScript(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, Any?> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("分集编号格式无效")
        return aiService.breakdownProjectScript(
            WorkspaceContextHolder.currentWorkspaceId(),
            id,
            InputNormalizer.asString(body?.get("script"), 20000),
            replaceVoiceover = false,
        )
    }

    @PostMapping("/projects/{id}/import-markdown")
    fun importMarkdown(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, Any?> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("分集编号格式无效")
        return aiService.importMarkdownAndBreakdown(
            WorkspaceContextHolder.currentWorkspaceId(),
            id,
            InputNormalizer.asString(body?.get("filename"), 200),
            InputNormalizer.asString(body?.get("content"), 50000),
        )
    }
}
