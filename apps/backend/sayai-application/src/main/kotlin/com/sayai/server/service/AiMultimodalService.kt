package com.sayai.server.service

import com.sayai.server.common.exception.ApiException
import com.sayai.server.common.util.DataUrlUtils
import com.sayai.server.common.util.IdUtils
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.domain.dto.*
import com.sayai.server.event.EventBus
import com.sayai.server.event.StudioEvent
import com.sayai.server.provider.ProviderRuntimeService
import com.sayai.server.provider.ShotPlanCompiler
import com.sayai.server.provider.multimodal.MiniMaxMultimodalClient
import com.sayai.server.provider.multimodal.MiniMaxMultimodalClient.VoicePreset
import com.sayai.server.storage.StorageService
import java.nio.file.Files
import java.util.Collections
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import org.springframework.stereotype.Service

@Service
class AiMultimodalService(
    private val projectService: ProjectService,
    private val seriesService: SeriesService,
    private val assetService: AssetService,
    private val providerRuntime: ProviderRuntimeService,
    private val multimodalClient: MiniMaxMultimodalClient,
    private val storageService: StorageService,
    private val eventBus: EventBus,
) {
    private val batchImagePool = Executors.newFixedThreadPool(3)

    fun listVoicePresets(): List<VoicePreset> = MiniMaxMultimodalClient.VOICE_PRESETS

    fun generateShotKeyframe(workspaceId: String, shotId: String, customPrompt: String?): Map<String, Any?> {
        val shot = projectService.getShot(workspaceId, shotId) ?: throw ApiException.notFound("分镜不存在")
        val project = projectService.getProject(workspaceId, shot.projectId) ?: throw ApiException.notFound("分集不存在")
        val series = seriesService.getOrDefault(workspaceId, project.seriesId)
        val boundAssets = assetService.list(workspaceId, series.id).filter { it.id in shot.assetIds }

        val subjectRefDataUrl = boundAssets
            .firstOrNull { it.kind == "character" && it.angles.isNotEmpty() }
            ?.let { storageService.absFrom(it.angles.first().path) }
            ?.takeIf { Files.exists(it) }
            ?.let { DataUrlUtils.dataUriFromFile(it) }

        val shotText = customPrompt?.trim()?.takeIf { it.isNotEmpty() }
            ?: shot.prompt.ifBlank { shot.title }
        val finalPrompt = buildList {
            if (series.stylePrompt.isNotBlank()) add(series.stylePrompt)
            if (project.freePrompt.isNotBlank()) add(project.freePrompt)
            boundAssets.forEach { add("${it.name}（${it.description}）") }
            add(shotText)
        }.filter { it.isNotBlank() }.joinToString("，")

        val runtime = providerRuntime.resolveRuntime(workspaceId, "minimax")
        val ratio = ShotPlanCompiler.nearestRatio(project.delivery.width, project.delivery.height)
        val res = multimodalClient.generateImage(
            runtime,
            finalPrompt.ifBlank { "电影感分镜定妆画面" },
            ratio,
            subjectRefDataUrl,
        )
        if (!res.ok || res.data == null) throw ApiException.badRequest(res.message ?: "首帧生成失败")

        val relPath = "projects/${project.id}/keyframes/ai-${shot.id}-${System.currentTimeMillis()}${DataUrlUtils.extForMime(res.mime)}"
        storageService.writeBytes(relPath, res.data!!)
        storageService.remove(shot.keyframePath)
        val updated = projectService.setShotKeyframe(shot.id, relPath)
        eventBus.publish(StudioEvent.projectUpdated(workspaceId, project.id))
        return mapOf("shot" to updated, "model" to res.model)
    }

    fun generateProjectKeyframesBatch(
        workspaceId: String,
        projectId: String,
        onlyMissing: Boolean,
        filterShotIds: List<String>?,
    ): Map<String, Any> {
        val project = projectService.getProject(workspaceId, projectId) ?: throw ApiException.notFound("分集不存在")
        val allShots = projectService.listShots(project.id)
        val filterSet = filterShotIds?.takeIf { it.isNotEmpty() }?.toSet()
        val targets = if (filterSet != null) allShots.filter { it.id in filterSet } else allShots
        val queue = targets.filter { !(onlyMissing && !it.keyframePath.isNullOrBlank()) }
        val skipped = targets.size - queue.size
        if (queue.isEmpty()) {
            return mapOf("generated" to 0, "failed" to 0, "skipped" to skipped, "errors" to emptyList<Any>())
        }

        val generated = AtomicInteger(0)
        val errors = Collections.synchronizedList(mutableListOf<Map<String, String>>())
        val futures = queue.map { shot ->
            CompletableFuture.runAsync({
                try {
                    generateShotKeyframe(workspaceId, shot.id, null)
                    generated.incrementAndGet()
                } catch (ex: Exception) {
                    errors += mapOf("shotId" to shot.id, "title" to shot.title, "error" to (ex.message ?: "首帧生成失败"))
                }
            }, batchImagePool)
        }
        CompletableFuture.allOf(*futures.toTypedArray()).join()
        return mapOf("generated" to generated.get(), "failed" to errors.size, "skipped" to skipped, "errors" to errors)
    }

    fun generateAssetReference(workspaceId: String, assetId: String, angleLabel: String): Map<String, Any?> {
        val asset = assetService.get(workspaceId, assetId) ?: throw ApiException.notFound("资产不存在")
        val series = asset.seriesId?.let { seriesService.getInWorkspace(workspaceId, it) }
        val directive = when (asset.kind) {
            "character" -> "单人半身角色定妆特写，居中构图，清晰五官与服饰细节，干净氛围光影背景"
            "scene" -> "宏大场景空镜概念画，广角构图，纵深与氛围光影，画面中无人物"
            "prop" -> "精细道具概念特写图，突出外形结构与光影材质"
            else -> "单幅风格概念插画，展现核心画风、笔触与光影色调"
        }
        val meta = asset.sceneMeta?.let { listOf(it.timeOfDay, it.lighting).filter { s -> s.isNotBlank() }.joinToString("，") }.orEmpty()
        val prompt = listOf(series?.stylePrompt.orEmpty(), directive, "${asset.name}：${asset.description}", meta)
            .filter { it.isNotBlank() }
            .joinToString("，")

        val runtime = providerRuntime.resolveRuntime(workspaceId, "minimax")
        val ratio = if (asset.kind == "scene" || asset.kind == "style") "16:9" else "3:4"
        val res = multimodalClient.generateImage(runtime, prompt.ifBlank { asset.name }, ratio, null)
        if (!res.ok || res.data == null) throw ApiException.badRequest(res.message ?: "定妆图生成失败")

        val relPath = "assets/${asset.id}/ai-${System.currentTimeMillis()}${DataUrlUtils.extForMime(res.mime)}"
        storageService.writeBytes(relPath, res.data!!)
        val updated = assetService.addAngle(workspaceId, asset.id, Angle(angleLabel, relPath))
        eventBus.publish(StudioEvent.assetsUpdated(workspaceId, asset.seriesId))
        return mapOf("asset" to updated, "model" to res.model)
    }

    fun synthesizeSpeech(
        workspaceId: String,
        projectId: String,
        name: String?,
        text: String,
        voiceId: String,
        speed: Double,
        emotion: String,
        appendToTimeline: Boolean,
    ): Map<String, Any?> {
        val project = projectService.getProject(workspaceId, projectId) ?: throw ApiException.notFound("分集不存在")
        val runtime = providerRuntime.resolveRuntime(workspaceId, "minimax")
        val res = multimodalClient.synthesizeSpeech(runtime, text, voiceId, speed, emotion)
        if (!res.ok || res.data == null) throw ApiException.badRequest(res.message ?: "语音合成失败")

        val relPath = "projects/${project.id}/audio/tts-${System.currentTimeMillis()}.mp3"
        storageService.writeBytes(relPath, res.data!!)
        val trackName = name?.trim()?.takeIf { it.isNotEmpty() } ?: "AI 配音 · ${text.trim().take(14)}"
        val audio = projectService.addAudio(project.id, trackName, relPath)

        if (appendToTimeline) {
            val nextAudios = project.timeline.audioClips + TimelineAudioClip(IdUtils.newId(), audio.id, "voiceover", 0.0, 1.0, false)
            projectService.saveTimeline(workspaceId, project.id, TimelineConfig(project.timeline.clips, nextAudios))
        }
        eventBus.publish(StudioEvent.projectUpdated(workspaceId, project.id))
        return mapOf("audio" to audio, "model" to res.model)
    }

    fun importMarkdownAndBreakdown(workspaceId: String, projectId: String, filename: String?, content: String?): Map<String, Any?> {
        val cleanName = filename?.trim().orEmpty()
        if (!cleanName.lowercase().endsWith(".md") && !cleanName.lowercase().endsWith(".markdown")) {
            throw ApiException.badRequest("仅支持导入 .md 或 .markdown 格式的剧本文件")
        }
        val normalized = content?.replace("\uFEFF", "")?.trim().orEmpty()
        if (normalized.isEmpty()) throw ApiException.badRequest("导入的 Markdown 剧本内容为空")
        if (projectService.getProject(workspaceId, projectId) == null) throw ApiException.notFound("分集不存在")

        projectService.updateProjectScripts(projectId, directorScript = normalized)
        eventBus.publish(StudioEvent.projectUpdated(workspaceId, projectId))
        return breakdownProjectScript(workspaceId, projectId, normalized, replaceVoiceover = true)
    }

    fun chatDirectorPlan(
        workspaceId: String,
        message: String,
        stylePrompt: String?,
        sourceScript: String?,
        history: List<MiniMaxMultimodalClient.DirectorChatMessage>,
        currentPlan: Any?,
    ): Map<String, Any?> {
        val cleanMessage = message.trim()
        if (cleanMessage.isEmpty()) throw ApiException.badRequest("请输入故事内容或调整意见")
        val runtime = providerRuntime.resolveRuntime(workspaceId, "minimax")
        val currentPlanJson = currentPlan?.let { JsonUtils.toJson(it) }
        val res = multimodalClient.chatDirectorPlan(
            runtime = runtime,
            message = cleanMessage,
            stylePrompt = stylePrompt,
            sourceScript = sourceScript,
            history = history,
            currentPlanJson = currentPlanJson,
        )
        if (!res.ok || res.plan == null) throw ApiException.badRequest(res.message ?: "导演 Agent 规划失败")
        return mapOf(
            "reply" to res.reply,
            "plan" to res.plan,
            "model" to res.model,
        )
    }

    fun applyDirectorPlan(
        workspaceId: String,
        projectId: String,
        directorScript: String?,
        planRaw: Any?,
        model: String?,
        replaceExistingEmptyShots: Boolean,
    ): Map<String, Any?> {
        val project = projectService.getProject(workspaceId, projectId) ?: throw ApiException.notFound("分集不存在")
        val series = seriesService.getOrDefault(workspaceId, project.seriesId)
        if (planRaw == null) throw ApiException.badRequest("分镜方案为空，无法写入分集")

        val planJson = JsonUtils.toJson(planRaw)
        val normalized = MiniMaxMultimodalClient.parseBreakdownResponse(planJson, model?.takeIf { it.isNotBlank() } ?: "director-agent")
            ?: throw ApiException.badRequest("分镜方案格式无效，请重新生成")
        if (normalized.shots.isEmpty()) throw ApiException.badRequest("分镜方案为空，无法写入分集")

        val cleanScript = directorScript?.trim().orEmpty()
        if (cleanScript.isNotEmpty()) {
            projectService.updateProjectScripts(project.id, directorScript = cleanScript)
        }

        if (replaceExistingEmptyShots) {
            val existingShots = projectService.listShots(project.id)
            val allEmpty = existingShots.isNotEmpty() && existingShots.all {
                it.prompt.isBlank() && it.keyframePath.isNullOrBlank() && it.selectedGenerationId.isNullOrBlank()
            }
            if (allEmpty) {
                for (blank in existingShots) {
                    projectService.deleteShot(workspaceId, blank.id)
                }
            }
        }

        val latestProject = projectService.getProject(workspaceId, projectId) ?: project
        return persistBreakdownToProject(workspaceId, latestProject, series, normalized, replaceVoiceover = true)
    }

    fun breakdownProjectScript(
        workspaceId: String,
        projectId: String,
        scriptOverride: String?,
        replaceVoiceover: Boolean,
    ): Map<String, Any?> {
        val project = projectService.getProject(workspaceId, projectId) ?: throw ApiException.notFound("分集不存在")
        val series = seriesService.getOrDefault(workspaceId, project.seriesId)
        val script = scriptOverride?.trim()?.takeIf { it.isNotEmpty() }
            ?: project.directorScript.trim().ifEmpty { project.voiceoverScript.trim().ifEmpty { project.freePrompt.trim() } }
        if (script.isEmpty()) throw ApiException.badRequest("请先填写分集剧本或导入 Markdown 剧本")

        val runtime = providerRuntime.resolveRuntime(workspaceId, "minimax")
        val res = multimodalClient.breakdownScript(runtime, script, series.stylePrompt)
        if (!res.ok) throw ApiException.badRequest(res.message ?: "剧本拆解失败")

        return persistBreakdownToProject(workspaceId, project, series, res, replaceVoiceover)
    }

    private fun persistBreakdownToProject(
        workspaceId: String,
        project: ProjectView,
        series: SeriesView,
        res: MiniMaxMultimodalClient.BreakdownResult,
        replaceVoiceover: Boolean,
    ): Map<String, Any?> {

        val existing = assetService.list(workspaceId, series.id)
        var createdChars = 0
        var createdScenes = 0
        var createdProps = 0

        for (ch in res.characters) {
            if (existing.any { it.kind == "character" && it.name == ch.name }) continue
            val preset = MiniMaxMultimodalClient.VOICE_PRESETS.firstOrNull { it.id == ch.voiceId }
                ?: MiniMaxMultimodalClient.VOICE_PRESETS[4]
            val label = if (ch.voiceSuggestion.isNotEmpty()) "${preset.label}（${ch.voiceSuggestion}）" else preset.label
            assetService.create(
                id = IdUtils.newId(),
                workspaceId = workspaceId,
                seriesId = series.id,
                kind = "character",
                name = ch.name,
                description = ch.description,
                angles = emptyList(),
                variants = emptyList(),
                voice = VoiceProfile("minimax", preset.id, label, ch.voiceSpeed),
                sceneMeta = null,
            )
            createdChars++
        }

        for (sc in res.scenes) {
            if (existing.any { it.kind == "scene" && it.name == sc.name }) continue
            assetService.create(
                id = IdUtils.newId(),
                workspaceId = workspaceId,
                seriesId = series.id,
                kind = "scene",
                name = sc.name,
                description = sc.description,
                angles = emptyList(),
                variants = emptyList(),
                voice = null,
                sceneMeta = SceneMeta(sc.timeOfDay, sc.lighting, sc.ambience),
            )
            createdScenes++
        }

        for (pr in res.props) {
            if (existing.any { it.kind == "prop" && it.name == pr.name }) continue
            assetService.create(
                id = IdUtils.newId(),
                workspaceId = workspaceId,
                seriesId = series.id,
                kind = "prop",
                name = pr.name,
                description = pr.description,
                angles = emptyList(),
                variants = emptyList(),
                voice = null,
                sceneMeta = null,
            )
            createdProps++
        }

        val allAssets = assetService.list(workspaceId, series.id)
        val dialogueLines = mutableListOf<String>()
        var createdShots = 0

        res.shots.forEachIndexed { idx, item ->
            val matchedIds = linkedSetOf<String>()
            item.characters.forEach { cname ->
                allAssets.firstOrNull { it.kind == "character" && it.name == cname }?.let { matchedIds += it.id }
            }
            item.sceneName?.let { sname ->
                allAssets.firstOrNull { it.kind == "scene" && it.name == sname }?.let { matchedIds += it.id }
            }
            item.props.forEach { pname ->
                allAssets.firstOrNull { it.kind == "prop" && it.name == pname }?.let { matchedIds += it.id }
            }

            val cam = item.cameraMove?.let { CameraPath(it, item.cameraSpeed, item.cameraAmplitude) }
            var note = ""
            if (item.dialogue.isNotEmpty()) {
                val speaker = item.dialogueSpeaker.ifEmpty { item.characters.firstOrNull() ?: "旁白" }
                val speakerAsset = allAssets.firstOrNull { it.kind == "character" && it.name == speaker }
                val emo = EMOTION_LABELS[item.dialogueEmotion] ?: "自然平静"
                val hint = speakerAsset?.voice?.let { "${it.label} · $emo" } ?: emo
                note = "配音：$speaker（$hint）：「${item.dialogue}」"
                dialogueLines += "镜${idx + 1} $speaker（$hint）：${item.dialogue}"
            }
            val fullPrompt = if (item.dialogue.isNotEmpty()) "${item.prompt}\n台词：${item.dialogue}" else item.prompt
            projectService.addShot(
                projectId = project.id,
                title = item.title,
                prompt = fullPrompt,
                durationSec = item.durationSec.toDouble(),
                assetIds = matchedIds.toList(),
                note = note,
                camera = cam,
                sceneId = null,
                motionMode = item.motionMode,
            )
            createdShots++
        }

        if (dialogueLines.isNotEmpty()) {
            val nextVo = if (replaceVoiceover || project.voiceoverScript.isBlank()) {
                dialogueLines.joinToString("\n")
            } else {
                "${project.voiceoverScript.trim()}\n${dialogueLines.joinToString("\n")}"
            }
            projectService.updateProjectScripts(project.id, voiceoverScript = nextVo)
        }

        eventBus.publish(StudioEvent.assetsUpdated(workspaceId, series.id))
        eventBus.publish(StudioEvent.projectUpdated(workspaceId, project.id))
        return mapOf(
            "model" to res.model,
            "createdShotsCount" to createdShots,
            "createdCharactersCount" to createdChars,
            "createdScenesCount" to createdScenes,
            "createdPropsCount" to createdProps,
            "extractedDialoguesCount" to dialogueLines.size,
        )
    }

    companion object {
        private val EMOTION_LABELS = mapOf(
            "neutral" to "自然平静",
            "happy" to "愉快",
            "sad" to "低落",
            "angry" to "愤怒",
            "fearful" to "紧张",
            "surprised" to "惊讶",
        )
    }
}
