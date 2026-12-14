package com.sayai.server.service

import com.fasterxml.jackson.databind.JsonNode
import com.sayai.server.common.DomainConstants
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.config.DistributedLockService
import com.sayai.server.config.SayAiProperties
import com.sayai.server.domain.dto.*
import com.sayai.server.event.EventBus
import com.sayai.server.event.StudioEvent
import com.sayai.server.media.MediaProcessorService
import com.sayai.server.media.MediaProcessorService.AudioClipInput
import com.sayai.server.media.MediaProcessorService.VideoClipInput
import com.sayai.server.provider.*
import com.sayai.server.storage.StorageService
import jakarta.annotation.PostConstruct
import jakarta.annotation.PreDestroy
import java.nio.file.Files
import java.nio.file.Path
import java.time.Duration
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import kotlin.math.abs
import org.slf4j.LoggerFactory
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Service

@Service
class JobSchedulerService(
    private val properties: SayAiProperties,
    private val projectService: ProjectService,
    private val seriesService: SeriesService,
    private val assetService: AssetService,
    private val jobService: JobService,
    private val providerRuntime: ProviderRuntimeService,
    private val httpClient: ProviderHttpClient,
    private val mediaProcessor: MediaProcessorService,
    private val storageService: StorageService,
    private val lockService: DistributedLockService,
    private val eventBus: EventBus,
) {
    private val log = LoggerFactory.getLogger(JobSchedulerService::class.java)
    private val activeRemote: MutableSet<String> = ConcurrentHashMap.newKeySet()
    private val activeLocal: MutableSet<String> = ConcurrentHashMap.newKeySet()
    private val workerPool = Executors.newCachedThreadPool()

    @Volatile
    private var stopped = false

    @PostConstruct
    fun init() {
        jobService.resetInterrupted()
    }

    @PreDestroy
    fun shutdown() {
        stopped = true
        workerPool.shutdownNow()
    }

    @Scheduled(fixedDelayString = "\${sayai.scheduler.dispatch-interval-ms:400}")
    fun dispatchTick() {
        if (stopped || !properties.scheduler.enabled) return
        val now = System.currentTimeMillis()
        for (job in jobService.listDueJobs(40)) {
            if (stopped || DomainConstants.isTerminalState(job.state)) continue
            if (job.id in activeRemote || job.id in activeLocal) continue

            val isLocal = job.provider == "local"
            val pool = if (isLocal) activeLocal else activeRemote
            val limit = if (isLocal) properties.scheduler.maxLocalConcurrency else properties.scheduler.maxRemoteConcurrency
            if (pool.size >= limit) continue

            if (now >= job.timeoutAt && job.state != "queued" && job.state != "retry") {
                launchInPool(pool, job.id) { handleTimeout(job) }
                continue
            }

            if ((job.state == "queued" || job.state == "retry") && job.nextRunAt <= now) {
                if (isWaitingForPreviousShot(job)) continue
                val lockToken = lockService.tryLock("job:claim:${job.id}", Duration.ofSeconds(15)) ?: continue
                try {
                    val timeout = if (isLocal) LOCAL_TIMEOUT_MS else PROVIDER_TIMEOUT_MS
                    val claimed = jobService.claimRun(job.id, timeout)
                    if (claimed != null) {
                        notifyJob(claimed)
                        launchInPool(pool, claimed.id) { executeJob(claimed) }
                    }
                } finally {
                    lockService.unlock("job:claim:${job.id}", lockToken)
                }
                continue
            }

            if (job.state == "polling" && job.providerTaskId != null && job.pollAfter <= now) {
                if (jobService.claimPoll(job.id, POLL_INTERVAL_MS)) {
                    launchInPool(pool, job.id) { pollJob(job, finalAttempt = false) }
                }
            }
        }
    }

    fun ingestCallback(providerId: String, payload: JsonNode?) {
        val adapter = providerRuntime.getAdapter(providerId) ?: return
        val taskId = adapter.extractTaskId(payload) ?: return
        val lockKey = "callback:$providerId:$taskId"
        val token = lockService.tryLock(lockKey, Duration.ofSeconds(30)) ?: return
        try {
            val job = jobService.findJobByProviderTask(providerId, taskId) ?: return
            applyRemoteView(job, adapter.parsePayload(payload), finalAttempt = false)
        } finally {
            lockService.unlock(lockKey, token)
        }
    }

    private fun isWaitingForPreviousShot(job: JobView): Boolean {
        if (job.kind != "continue" || job.projectId == null || job.shotId == null) return false
        val shots = projectService.listShots(job.projectId!!)
        val index = shots.indexOfFirst { it.id == job.shotId }
        if (index <= 0) return false
        val prevShot = shots[index - 1]
        if (jobService.latestVideoForShot(prevShot.id) != null) return false
        val projectJobs = jobService.listJobsByProject(job.projectId!!)
        return projectJobs.any { it.shotId == prevShot.id && !DomainConstants.isTerminalState(it.state) }
    }

    private fun launchInPool(pool: MutableSet<String>, jobId: String, action: () -> Unit) {
        pool += jobId
        workerPool.submit {
            try {
                action()
            } catch (ex: Exception) {
                log.error("后台任务执行异常 jobId={}", jobId, ex)
            } finally {
                pool -= jobId
            }
        }
    }

    private fun notifyJob(job: JobView?) {
        if (job == null) return
        eventBus.publish(StudioEvent.jobUpdated(job.workspaceId, job.projectId, job.id, job.state))
        if (job.projectId != null) {
            eventBus.publish(StudioEvent.projectUpdated(job.workspaceId, job.projectId!!))
        }
    }

    private fun handleTimeout(job: JobView) {
        if (!job.fallbackPolled && job.providerTaskId != null) {
            jobService.markFallback(job.id)
            val refreshed = jobService.getJob(null, job.id)
            if (refreshed?.providerTaskId != null) {
                pollJob(refreshed, finalAttempt = true)
            }
            return
        }
        jobService.complete(job.id, job.generationId, "timeout", "本地等待超时，已停止查询。供应商任务可能仍在运行。")
        notifyJob(jobService.getJob(null, job.id))
    }

    private fun executeJob(job: JobView) {
        if (!job.providerTaskId.isNullOrBlank()) {
            jobService.markProviderTask(job.id, job.providerTaskId!!, "polling")
            notifyJob(jobService.getJob(null, job.id))
            pollJob(job, finalAttempt = false)
            return
        }
        when (job.kind) {
            "generate", "continue" -> executeProviderGeneration(job)
            "ken_burns" -> executeKenBurns(job)
            "deliver" -> executeDeliver(job)
            "mux" -> executeMux(job)
            else -> {
                jobService.complete(job.id, job.generationId, "failed", "未知任务类型：${job.kind}")
                notifyJob(jobService.getJob(null, job.id))
            }
        }
    }

    private fun executeProviderGeneration(job: JobView) {
        val workspaceId = job.workspaceId
        val adapter = providerRuntime.getAdapter(job.provider)
        if (adapter == null) {
            jobService.complete(job.id, job.generationId, "failed", "未注册的供应商：${job.provider}")
            notifyJob(jobService.getJob(null, job.id))
            return
        }
        val shot = job.shotId?.let { projectService.getShot(workspaceId, it) }
        val project = job.projectId?.let { projectService.getProject(workspaceId, it) }
        if (shot == null || project == null) {
            jobService.complete(job.id, job.generationId, "failed", "分镜或项目已不存在")
            notifyJob(jobService.getJob(null, job.id))
            return
        }

        val modelOverride = (job.request as? Map<*, *>)?.get("model") as? String
        val runtime = providerRuntime.resolveRuntime(workspaceId, job.provider, modelOverride)

        var continuation: ContinuationDecision? = null
        if (job.kind == "continue") {
            val shots = projectService.listShots(project.id)
            val index = shots.indexOfFirst { it.id == shot.id }
            if (index <= 0) {
                jobService.complete(job.id, job.generationId, "failed", "没有上一段，不能续作")
                notifyJob(jobService.getJob(null, job.id))
                return
            }
            val prev = jobService.latestVideoForShot(shots[index - 1].id)
            val localPrev = prev?.let { resolveBestVideoPath(it) }
            var remoteUrl = prev?.remoteVideoUrl
            val pubBase = properties.normalizedPublicBase()
            if (remoteUrl.isNullOrBlank() && localPrev != null && pubBase != null && properties.isCallbackReachable()) {
                remoteUrl = storageService.publicUrl(pubBase, localPrev)
            }
            val decision = ShotPlanCompiler.decideContinuation(
                adapter,
                remoteUrl,
                localPrev != null,
                mediaProcessor.detectFfmpeg().available,
            )
            if (decision.mode == "blocked") {
                val prevTitle = shots[index - 1].title
                val msg = if (localPrev == null && remoteUrl.isNullOrBlank()) {
                    "上一镜「$prevTitle」尚未生成成片，无法续帧（可修复上一镜后重试，或单镜独立生成）"
                } else {
                    decision.reason
                }
                jobService.complete(job.id, job.generationId, "failed", msg)
                notifyJob(jobService.getJob(null, job.id))
                return
            }
            continuation = if (decision.mode == "tail_frame") {
                val frameAbs = storageService.rootDir.resolve("projects/${project.id}/frames/${job.id}.png")
                try {
                    mediaProcessor.extractTailFrame(localPrev!!, frameAbs)
                } catch (ex: Exception) {
                    jobService.complete(job.id, job.generationId, "failed", ex.message ?: "抽取尾帧失败")
                    notifyJob(jobService.getJob(null, job.id))
                    return
                }
                ContinuationDecision("tail_frame", null, frameAbs, decision.reason)
            } else {
                decision
            }
        }

        val ctx = gatherShotContext(project, shot)
        val validKeyframe = shot.keyframePath?.let { storageService.absFrom(it) }?.takeIf { Files.exists(it) }
        val transport = providerRuntime.effectiveTransport(job.provider)

        val plan = ShotPlanCompiler.compile(
            ShotPlanCompiler.PlanRequest(
                adapter = adapter,
                model = runtime.model,
                freePrompt = project.freePrompt,
                shotPrompt = shot.prompt,
                directorScript = project.directorScript,
                shotNote = shot.note,
                voiceoverScript = project.voiceoverScript,
                sceneText = ctx.sceneText,
                styleText = ctx.styleText,
                camera = shot.camera ?: project.camera,
                durationSec = shot.durationSec,
                delivery = project.delivery,
                refs = ctx.refs,
                keyframePath = validKeyframe,
                continuation = continuation,
                hasVoiceAudio = projectService.listAudio(project.id).isNotEmpty(),
                transport = transport,
            ),
        )

        jobService.savePlan(job.id, job.generationId, toStoredRequest(plan, runtime.model), plan.degradations, plan.prompt, runtime.model)

        if (plan.blocking != null) {
            jobService.complete(job.id, job.generationId, "failed", plan.blocking)
            notifyJob(jobService.getJob(null, job.id))
            return
        }

        val ready = providerRuntime.readiness(workspaceId, job.provider)
        if (!ready.configured) {
            val msg = if (ready.detail == "未配置") {
                "${runtime.keyEnvName} 未配置，没有向供应商发送请求"
            } else {
                "${ready.detail}，没有向供应商发送请求"
            }
            jobService.complete(job.id, job.generationId, "failed", msg)
            notifyJob(jobService.getJob(null, job.id))
            return
        }

        val pubBase = properties.normalizedPublicBase()
        val callbackUrl = if (transport == "webhook" && pubBase != null) "$pubBase/api/callbacks/${job.provider}" else null

        val created = adapter.createTask(runtime, plan, callbackUrl)
        if (!created.ok) {
            if (created.transientError && job.attempt < job.maxAttempts) {
                jobService.scheduleRetry(job.id, System.currentTimeMillis() + backoffMs(job.attempt), created.message)
            } else {
                jobService.complete(job.id, job.generationId, "failed", created.message)
            }
            notifyJob(jobService.getJob(null, job.id))
            return
        }

        jobService.markProviderTask(job.id, created.taskId!!, if (transport == "webhook") "awaiting_callback" else "polling")
        notifyJob(jobService.getJob(null, job.id))
    }

    private fun pollJob(job: JobView, finalAttempt: Boolean) {
        val taskId = job.providerTaskId ?: return
        val adapter = providerRuntime.getAdapter(job.provider) ?: return
        val runtime = providerRuntime.resolveRuntime(job.workspaceId, job.provider)
        applyRemoteView(job, adapter.pollTask(runtime, taskId), finalAttempt)
    }

    private fun applyRemoteView(job: JobView, view: RemoteTaskView, finalAttempt: Boolean) {
        val current = jobService.getJob(null, job.id) ?: return
        if (DomainConstants.isTerminalState(current.state)) return
        when {
            view.kind == "succeeded" -> downloadAndCompleteVideo(current, view.videoUrl!!, view.lastFrameUrl)
            view.kind == "failed" -> {
                jobService.complete(current.id, current.generationId, "failed", view.message)
                notifyJob(jobService.getJob(null, current.id))
            }
            finalAttempt -> {
                jobService.complete(current.id, current.generationId, "timeout", "本地等待超时，已停止查询。供应商任务可能仍在运行。")
                notifyJob(jobService.getJob(null, current.id))
            }
            view.kind == "transient" -> {
                if (current.attempt < current.maxAttempts) {
                    jobService.scheduleRetry(current.id, System.currentTimeMillis() + backoffMs(current.attempt), view.message)
                } else {
                    jobService.complete(current.id, current.generationId, "failed", view.message)
                }
                notifyJob(jobService.getJob(null, current.id))
            }
        }
    }

    private fun downloadAndCompleteVideo(job: JobView, videoUrl: String, lastFrameUrl: String?) {
        val projectId = job.projectId
        val shotId = job.shotId
        val genId = job.generationId
        if (projectId == null || shotId == null || genId == null) {
            jobService.complete(job.id, genId, "failed", "任务缺少项目或分镜关联")
            notifyJob(jobService.getJob(null, job.id))
            return
        }
        val videoRel = "projects/$projectId/clips/$genId.mp4"
        try {
            val bytes = httpClient.downloadBinary(videoUrl, Duration.ofSeconds(180))
            check(bytes.size >= 128) { "下载到的视频文件为空或已损坏" }
            storageService.writeBytes(videoRel, bytes)
        } catch (ex: Exception) {
            jobService.complete(job.id, genId, "failed", ex.message ?: "下载成片失败")
            notifyJob(jobService.getJob(null, job.id))
            return
        }

        var lastFrameRel: String? = null
        val frameRel = "projects/$projectId/frames/$genId-last.png"
        if (!lastFrameUrl.isNullOrBlank()) {
            runCatching {
                val frameBytes = httpClient.downloadBinary(lastFrameUrl, Duration.ofSeconds(60))
                if (frameBytes.size >= 32) {
                    storageService.writeBytes(frameRel, frameBytes)
                    lastFrameRel = frameRel
                }
            }
        }
        if (lastFrameRel == null && mediaProcessor.detectFfmpeg().available) {
            runCatching {
                mediaProcessor.extractTailFrame(storageService.absFrom(videoRel)!!, storageService.rootDir.resolve(frameRel))
                lastFrameRel = frameRel
            }
        }

        jobService.completeGenerationVideo(job.id, genId, shotId, videoRel, lastFrameRel, videoUrl)
        notifyJob(jobService.getJob(null, job.id))
    }

    private fun executeKenBurns(job: JobView) {
        val shot = job.shotId?.let { projectService.getShot(job.workspaceId, it) }
        val project = job.projectId?.let { projectService.getProject(job.workspaceId, it) }
        val genId = job.generationId
        if (shot == null || project == null || genId == null) {
            jobService.complete(job.id, genId, "failed", "分镜或项目已不存在")
            notifyJob(jobService.getJob(null, job.id))
            return
        }
        val keyframeAbs = storageService.absFrom(shot.keyframePath)
        if (keyframeAbs == null || !Files.exists(keyframeAbs)) {
            jobService.complete(job.id, genId, "failed", "缺少首帧定妆图，无法渲染 2.5D 静态运镜")
            notifyJob(jobService.getJob(null, job.id))
            return
        }

        val move = shot.camera?.move ?: project.camera?.move ?: "push"
        val videoRel = "projects/${project.id}/clips/$genId.mp4"
        val videoAbs = storageService.rootDir.resolve(videoRel)

        jobService.savePlan(
            job.id,
            genId,
            mapOf("mode" to "ken_burns", "move" to move, "duration" to shot.durationSec, "keyframePath" to shot.keyframePath),
            emptyList(),
            "2.5D 本地静态运镜（$move，${shot.durationSec}s）",
            "ken-burns-2.5d",
        )

        try {
            mediaProcessor.renderKenBurnsClip(
                imagePath = keyframeAbs,
                output = videoAbs,
                width = DomainConstants.evenDim(project.delivery.width, 1920),
                height = DomainConstants.evenDim(project.delivery.height, 1080),
                fps = if (project.delivery.fps > 0) project.delivery.fps else 30,
                durationSec = if (shot.durationSec > 0) shot.durationSec else 5.0,
                move = move,
            )
            jobService.completeGenerationVideo(job.id, genId, shot.id, videoRel, shot.keyframePath, null)
            notifyJob(jobService.getJob(null, job.id))
        } catch (ex: Exception) {
            jobService.complete(job.id, genId, "failed", ex.message ?: "2.5D 运镜渲染失败")
            notifyJob(jobService.getJob(null, job.id))
        }
    }

    private fun executeDeliver(job: JobView) {
        val gen = job.generationId?.let { jobService.getGeneration(job.workspaceId, it) }
        val project = job.projectId?.let { projectService.getProject(job.workspaceId, it) }
        if (gen == null || project == null) {
            jobService.complete(job.id, job.generationId, "failed", "成片或项目已不存在")
            notifyJob(jobService.getJob(null, job.id))
            return
        }
        val inputAbs = storageService.absFrom(gen.videoPath)
        if (inputAbs == null || !Files.exists(inputAbs)) {
            jobService.complete(job.id, job.generationId, "failed", "没有本地源视频，无法交付处理")
            notifyJob(jobService.getJob(null, job.id))
            return
        }
        val reqMap = job.request as? Map<*, *>
        val scale = reqMap?.get("scale") != false
        val interpolate = reqMap?.get("interpolate") != false
        val outRel = "projects/${project.id}/deliveries/${gen.id}-${System.currentTimeMillis()}.mp4"

        try {
            val degradations = mediaProcessor.renderDelivery(
                input = inputAbs,
                output = storageService.rootDir.resolve(outRel),
                width = DomainConstants.evenDim(project.delivery.width, 1920),
                height = DomainConstants.evenDim(project.delivery.height, 1080),
                targetFps = if (project.delivery.fps > 0) project.delivery.fps else 30,
                scale = scale,
                interpolate = interpolate,
            )
            jobService.setDeliveryOutput(gen.id, outRel, degradations)
            jobService.complete(job.id, null, "succeeded", null, outRel, degradations)
            notifyJob(jobService.getJob(null, job.id))
        } catch (ex: Exception) {
            jobService.complete(job.id, null, "failed", ex.message ?: "交付处理失败")
            notifyJob(jobService.getJob(null, job.id))
        }
    }

    private fun executeMux(job: JobView) {
        val project = job.projectId?.let { projectService.getProject(job.workspaceId, it) }
        if (project == null) {
            jobService.complete(job.id, null, "failed", "项目已不存在")
            notifyJob(jobService.getJob(null, job.id))
            return
        }

        val videoInputs = mutableListOf<VideoClipInput>()
        val audioInputs = mutableListOf<AudioClipInput>()
        val usedGenIds = mutableListOf<String>()
        var primaryAudioId: String? = null

        val reqMap = job.request as? Map<*, *> ?: emptyMap<Any?, Any?>()
        val timelineReq = reqMap["timeline"]?.let {
            JsonUtils.fromJson(JsonUtils.toJson(it), TimelineConfig::class.java, null)
        }

        if (timelineReq != null && timelineReq.clips.isNotEmpty()) {
            for (clip in timelineReq.clips) {
                val genId = clip.generationId ?: projectService.getShot(job.workspaceId, clip.shotId)?.selectedGenerationId ?: continue
                val gen = jobService.getGeneration(job.workspaceId, genId) ?: continue
                val abs = resolveBestVideoPath(gen) ?: continue
                usedGenIds += gen.id
                videoInputs += VideoClipInput(abs, clip.trimStartSec, clip.trimEndSec)
            }
            for (aClip in timelineReq.audioClips) {
                val track = projectService.getAudio(job.workspaceId, aClip.audioId) ?: continue
                val abs = storageService.absFrom(track.path)?.takeIf { Files.exists(it) } ?: continue
                if (primaryAudioId == null) primaryAudioId = track.id
                audioInputs += AudioClipInput(abs, aClip.startSec, aClip.volume, aClip.muted)
            }
        } else {
            (reqMap["generationIds"] as? List<*>)?.filterIsInstance<String>()?.forEach { gid ->
                val gen = jobService.getGeneration(job.workspaceId, gid) ?: return@forEach
                val abs = resolveBestVideoPath(gen) ?: return@forEach
                usedGenIds += gen.id
                videoInputs += VideoClipInput(abs)
            }
            (reqMap["audioId"] as? String)?.let { aid ->
                val track = projectService.getAudio(job.workspaceId, aid)
                val abs = track?.let { storageService.absFrom(it.path) }?.takeIf { Files.exists(it) }
                if (track != null && abs != null) {
                    primaryAudioId = track.id
                    audioInputs += AudioClipInput(abs, 0.0, 1.0, false)
                }
            }
        }

        if (videoInputs.isEmpty()) {
            jobService.complete(job.id, null, "failed", "选中的分镜还没有本地成片，无法合成母版")
            notifyJob(jobService.getJob(null, job.id))
            return
        }

        val degradations = mutableListOf<Degradation>()
        val targetFps = if (project.delivery.fps > 0) project.delivery.fps else 30
        val misaligned = videoInputs.any { v ->
            runCatching { mediaProcessor.probeVideo(v.path).fps }.getOrDefault(0.0)
                .let { fps -> fps > 0 && abs(fps - targetFps) > 0.5 }
        }
        if (misaligned) {
            degradations += Degradation(
                "mux_fps_align",
                "fps",
                "各段帧率与交付规格 $targetFps fps 不一致，合成时使用 fps 滤镜对齐（非运动插帧）",
            )
        }

        val outRel = "projects/${project.id}/masters/master-${System.currentTimeMillis()}.mp4"
        try {
            mediaProcessor.renderTimelineMaster(
                videos = videoInputs,
                audios = audioInputs,
                output = storageService.rootDir.resolve(outRel),
                width = DomainConstants.evenDim(project.delivery.width, 1920),
                height = DomainConstants.evenDim(project.delivery.height, 1080),
                fps = targetFps,
            )
            projectService.addMaster(project.id, outRel, usedGenIds, primaryAudioId)
            jobService.complete(job.id, null, "succeeded", null, outRel, degradations)
            notifyJob(jobService.getJob(null, job.id))
        } catch (ex: Exception) {
            jobService.complete(job.id, null, "failed", ex.message ?: "母版合成失败")
            notifyJob(jobService.getJob(null, job.id))
        }
    }

    private data class GatheredContext(val refs: List<RefImage>, val sceneText: String?, val styleText: String?)

    private fun gatherShotContext(project: ProjectView, shot: ShotView): GatheredContext {
        val series = seriesService.getOrDefault(project.workspaceId, project.seriesId)
        val assets = assetService.list(project.workspaceId, series.id)
        val refs = mutableListOf<RefImage>()
        val styles = mutableListOf<String>()
        val props = mutableListOf<String>()
        val scenes = mutableListOf<String>()

        if (series.stylePrompt.isNotBlank()) styles += series.stylePrompt.trim()
        val shotRefs = shot.assetRefs.ifEmpty { shot.assetIds.map { ShotAssetRef(it, null) } }

        for (ref in shotRefs) {
            val asset = assets.firstOrNull { it.id == ref.assetId } ?: continue
            val variant = ref.variantId?.let { vid -> asset.variants.firstOrNull { it.id == vid } }
            val desc = listOfNotNull(
                asset.description.takeIf { it.isNotBlank() },
                variant?.takeIf { it.description.isNotBlank() }?.let { "装束/状态（${it.name}）：${it.description}" },
            ).joinToString("；")
            val blurb = if (desc.isBlank()) asset.name else "${asset.name}：$desc"

            when (asset.kind) {
                "style" -> styles += blurb
                "prop" -> props += blurb
                "scene" -> scenes += blurb
            }
            if (variant != null && variant.angles.isNotEmpty()) {
                appendAngles(refs, variant.angles, "${asset.name}(${variant.name})", desc)
            }
            appendAngles(refs, asset.angles, asset.name, desc)
        }

        val definedScene = shot.sceneId?.let { sid -> project.scenes.firstOrNull { it.id == sid } }
        val sceneParts = listOfNotNull(
            ShotPlanCompiler.formatSceneLine(definedScene),
            scenes.takeIf { it.isNotEmpty() }?.joinToString("；"),
            props.takeIf { it.isNotEmpty() }?.let { "道具：${it.joinToString("；")}" },
        )
        return GatheredContext(
            refs = refs,
            sceneText = sceneParts.takeIf { it.isNotEmpty() }?.joinToString("。"),
            styleText = styles.takeIf { it.isNotEmpty() }?.joinToString("；"),
        )
    }

    private fun appendAngles(out: MutableList<RefImage>, angles: List<Angle>, prefix: String, desc: String) {
        for (angle in angles) {
            val abs = storageService.absFrom(angle.path)
            val bytes = if (abs != null && Files.isRegularFile(abs)) runCatching { Files.size(abs) }.getOrDefault(-1L) else -1L
            out += RefImage(abs ?: Path.of(angle.path), "$prefix·${angle.label}", desc, bytes)
        }
    }

    private fun resolveBestVideoPath(gen: GenerationView): Path? =
        listOf(gen.deliveryPath, gen.upscaledPath, gen.interpolatedPath, gen.videoPath)
            .firstNotNullOfOrNull { rel -> storageService.absFrom(rel)?.takeIf { Files.exists(it) } }

    private fun toStoredRequest(plan: ShotPlan, model: String): Map<String, Any?> = linkedMapOf(
        "model" to model,
        "prompt" to plan.prompt,
        "duration" to plan.duration,
        "ratio" to plan.ratio,
        "resolution" to plan.resolution,
        "generateAudio" to plan.generateAudio,
        "cameraFixed" to plan.cameraFixed,
        "continuationMode" to plan.continuationMode,
        "continuationReason" to plan.continuationReason,
        "remoteVideoUrl" to plan.remoteVideoUrl,
        "referenceTaskType" to plan.referenceTaskType,
        "images" to plan.images.map { img ->
            mapOf(
                "role" to img.role,
                "label" to img.label,
                "path" to if (img.path.isAbsolute) storageService.relFrom(img.path) else img.path.toString(),
            )
        },
    )

    companion object {
        const val PROVIDER_TIMEOUT_MS = 30L * 60L * 1000L
        const val LOCAL_TIMEOUT_MS = 20L * 60L * 1000L
        private const val POLL_INTERVAL_MS = 10_000L

        private fun backoffMs(attempt: Int): Long {
            val exp = (attempt - 1).coerceIn(0, 10)
            return minOf(60_000L, 2000L * (1L shl exp))
        }
    }
}
