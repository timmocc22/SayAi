package com.sayai.server.controller

import com.sayai.server.common.DomainConstants
import com.sayai.server.common.context.WorkspaceContextHolder
import com.sayai.server.common.exception.ApiException
import com.sayai.server.common.util.DataUrlUtils
import com.sayai.server.common.util.IdUtils
import com.sayai.server.common.validation.InputNormalizer
import com.sayai.server.domain.dto.*
import com.sayai.server.event.EventBus
import com.sayai.server.event.StudioEvent
import com.sayai.server.service.*
import com.sayai.server.storage.StorageService
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/api/assets")
class AssetController(
    private val assetService: AssetService,
    private val storageService: StorageService,
    private val eventBus: EventBus,
) {
    @GetMapping
    fun listAssets(@RequestParam(value = "seriesId", required = false) seriesId: String?): Map<String, List<AssetView>> {
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        return mapOf("assets" to assetService.list(wsId, seriesId?.takeIf { IdUtils.isValidId(it) }))
    }

    @PostMapping
    fun createAsset(@RequestBody(required = false) body: Map<String, Any?>?): Map<String, AssetView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val row = body.orEmpty()
        val kind = InputNormalizer.asString(row["kind"], 32)
        if (kind !in DomainConstants.ASSET_KINDS) {
            throw ApiException.badRequest("素材类型无效，可选 character、scene、prop、style")
        }
        val name = InputNormalizer.asString(row["name"], 80).trim()
        if (name.isEmpty()) throw ApiException.badRequest("请填写素材名称")

        val assetId = IdUtils.newId()
        val seriesId = InputNormalizer.asString(row["seriesId"], 80).takeIf { IdUtils.isValidId(it) }
        val angles = saveAngles(assetId, "", row["angles"])

        val created = assetService.create(
            id = assetId,
            workspaceId = wsId,
            seriesId = seriesId,
            kind = kind,
            name = name,
            description = InputNormalizer.asString(row["description"], 4000),
            angles = angles,
            variants = emptyList(),
            voice = if (kind == "character") InputNormalizer.asVoiceProfile(row["voice"]) else null,
            sceneMeta = if (kind == "scene") InputNormalizer.asSceneMeta(row["sceneMeta"]) else null,
        )
        eventBus.publish(StudioEvent.assetsUpdated(wsId, created.seriesId))
        return mapOf("asset" to created)
    }

    @PostMapping("/{id}/variants")
    fun addVariant(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, Any?> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("素材编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val existing = assetService.get(wsId, id) ?: throw ApiException.notFound("素材不存在")
        val row = body.orEmpty()
        val name = InputNormalizer.asString(row["name"], 60).trim()
        if (name.isEmpty()) throw ApiException.badRequest("请填写变体名称")

        val variantId = IdUtils.newId()
        val angles = saveAngles(id, "v-${variantId.take(8)}-", row["angles"])
        val variant = AssetVariant(variantId, name, InputNormalizer.asString(row["description"], 2000), angles)
        val updated = assetService.addVariant(wsId, id, variant)
        eventBus.publish(StudioEvent.assetsUpdated(wsId, existing.seriesId))
        return mapOf("asset" to updated, "variant" to variant)
    }

    @PutMapping("/{id}")
    fun updateAsset(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, AssetView?> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("素材编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        if (assetService.get(wsId, id) == null) throw ApiException.notFound("素材不存在")
        val row = body.orEmpty()
        val nextName = (row["name"] as? String)?.let {
            InputNormalizer.asString(it, 80).trim().ifEmpty { throw ApiException.badRequest("请填写素材名称") }
        }
        val nextDesc = (row["description"] as? String)?.let { InputNormalizer.asString(it, 4000) }
        val updated = assetService.update(wsId, id, nextName, nextDesc)
        eventBus.publish(StudioEvent.assetsUpdated(wsId, updated?.seriesId))
        return mapOf("asset" to updated)
    }

    @DeleteMapping("/{id}")
    fun deleteAsset(@PathVariable("id") id: String): Map<String, Boolean> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("素材编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val removed = assetService.delete(wsId, id) ?: throw ApiException.notFound("素材不存在")
        removed.angles.forEach { storageService.remove(it.path) }
        removed.variants.forEach { v -> v.angles.forEach { storageService.remove(it.path) } }
        eventBus.publish(StudioEvent.assetsUpdated(wsId, removed.seriesId))
        return mapOf("ok" to true)
    }

    private fun saveAngles(assetId: String, prefix: String, rawAngles: Any?): List<Angle> {
        val list = rawAngles as? List<*> ?: return emptyList()
        return list.take(8).mapIndexedNotNull { idx, item ->
            val map = item as? Map<*, *> ?: return@mapIndexedNotNull null
            val dataUrl = map["dataUrl"] as? String ?: return@mapIndexedNotNull null
            val decoded = DataUrlUtils.decode(dataUrl) ?: return@mapIndexedNotNull null
            if (!decoded.mime.startsWith("image/")) return@mapIndexedNotNull null
            if (decoded.bytes.size > 15 * 1024 * 1024) throw ApiException.payloadTooLarge("单张参考图大小不能超过 15MB")
            val relPath = "assets/$assetId/$prefix$idx${DataUrlUtils.extForMime(decoded.mime)}"
            storageService.writeBytes(relPath, decoded.bytes)
            val label = InputNormalizer.asString(map["label"], 40).ifBlank { "角度 ${idx + 1}" }
            Angle(label, relPath)
        }
    }
}

@RestController
@RequestMapping("/api/presets")
class PresetController(
    private val presetService: PresetService,
    private val eventBus: EventBus,
) {
    @GetMapping
    fun listAll(): Map<String, Any> {
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        return mapOf(
            "prompts" to presetService.listPromptPresets(wsId),
            "cameras" to presetService.listCameraPresets(wsId),
        )
    }

    @PostMapping("/prompts")
    fun createPrompt(@RequestBody(required = false) body: Map<String, Any?>?): Map<String, PromptPresetView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val row = body.orEmpty()
        val name = InputNormalizer.asString(row["name"], 80).trim().ifEmpty { throw ApiException.badRequest("请填写提示词模板名称") }
        val content = InputNormalizer.asString(row["content"], 4000).trim().ifEmpty { throw ApiException.badRequest("请填写提示词内容") }
        val created = presetService.createPromptPreset(
            wsId,
            name,
            normalizeCategory(row["category"]),
            content,
            InputNormalizer.asString(row["description"], 500).trim(),
        )
        eventBus.publish(StudioEvent.presetsUpdated(wsId))
        return mapOf("prompt" to created)
    }

    @PutMapping("/prompts/{id}")
    fun updatePrompt(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, PromptPresetView> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("提示词模板编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val row = body.orEmpty()
        val name = (row["name"] as? String)?.let {
            InputNormalizer.asString(it, 80).trim().ifEmpty { throw ApiException.badRequest("请填写提示词模板名称") }
        }
        val content = (row["content"] as? String)?.let {
            InputNormalizer.asString(it, 4000).trim().ifEmpty { throw ApiException.badRequest("请填写提示词内容") }
        }
        val category = if ("category" in row) normalizeCategory(row["category"]) else null
        val desc = (row["description"] as? String)?.let { InputNormalizer.asString(it, 500).trim() }
        val updated = presetService.updatePromptPreset(wsId, id, name, category, content, desc)
            ?: throw ApiException.notFound("提示词模板不存在")
        eventBus.publish(StudioEvent.presetsUpdated(wsId))
        return mapOf("prompt" to updated)
    }

    @DeleteMapping("/prompts/{id}")
    fun deletePrompt(@PathVariable("id") id: String): Map<String, Boolean> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("提示词模板编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        presetService.deletePromptPreset(wsId, id) ?: throw ApiException.notFound("提示词模板不存在")
        eventBus.publish(StudioEvent.presetsUpdated(wsId))
        return mapOf("ok" to true)
    }

    @PostMapping("/cameras")
    fun createCamera(@RequestBody(required = false) body: Map<String, Any?>?): Map<String, CameraPresetView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val row = body.orEmpty()
        val name = InputNormalizer.asString(row["name"], 80).trim().ifEmpty { throw ApiException.badRequest("请填写运镜预设名称") }
        val move = normalizeMove(row["move"]) ?: throw ApiException.badRequest("请选择有效的运镜方式")
        val created = presetService.createCameraPreset(
            wsId,
            name,
            move,
            normalizeSpeed(row["speed"]),
            normalizeAmplitude(row["amplitude"]),
            InputNormalizer.asString(row["promptSuffix"], 1000).trim(),
            InputNormalizer.asString(row["description"], 500).trim(),
        )
        eventBus.publish(StudioEvent.presetsUpdated(wsId))
        return mapOf("camera" to created)
    }

    @PutMapping("/cameras/{id}")
    fun updateCamera(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, CameraPresetView> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("运镜预设编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val row = body.orEmpty()
        val name = (row["name"] as? String)?.let {
            InputNormalizer.asString(it, 80).trim().ifEmpty { throw ApiException.badRequest("请填写运镜预设名称") }
        }
        val move = if ("move" in row) (normalizeMove(row["move"]) ?: throw ApiException.badRequest("请选择有效的运镜方式")) else null
        val speed = if ("speed" in row) normalizeSpeed(row["speed"]) else null
        val amp = if ("amplitude" in row) normalizeAmplitude(row["amplitude"]) else null
        val suffix = (row["promptSuffix"] as? String)?.let { InputNormalizer.asString(it, 1000).trim() }
        val desc = (row["description"] as? String)?.let { InputNormalizer.asString(it, 500).trim() }
        val updated = presetService.updateCameraPreset(wsId, id, name, move, speed, amp, suffix, desc)
            ?: throw ApiException.notFound("运镜预设不存在")
        eventBus.publish(StudioEvent.presetsUpdated(wsId))
        return mapOf("camera" to updated)
    }

    @DeleteMapping("/cameras/{id}")
    fun deleteCamera(@PathVariable("id") id: String): Map<String, Boolean> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("运镜预设编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        presetService.deleteCameraPreset(wsId, id) ?: throw ApiException.notFound("运镜预设不存在")
        eventBus.publish(StudioEvent.presetsUpdated(wsId))
        return mapOf("ok" to true)
    }

    private fun normalizeCategory(raw: Any?): String =
        InputNormalizer.asString(raw, 32).takeIf { it in DomainConstants.PROMPT_CATEGORIES } ?: "general"

    private fun normalizeMove(raw: Any?): String? =
        InputNormalizer.asString(raw, 32).takeIf { m -> DomainConstants.CAMERA_MOVES.any { it.id == m } }

    private fun normalizeSpeed(raw: Any?): String =
        InputNormalizer.asString(raw, 16).takeIf { it in DomainConstants.CAMERA_SPEEDS } ?: "medium"

    private fun normalizeAmplitude(raw: Any?): String =
        InputNormalizer.asString(raw, 16).takeIf { it in DomainConstants.CAMERA_AMPLITUDES } ?: "medium"
}

@RestController
@RequestMapping("/api")
class ClipController(
    private val clipService: ClipService,
    private val projectService: ProjectService,
    private val jobService: JobService,
    private val eventBus: EventBus,
) {
    @GetMapping("/series/{id}/clips")
    fun listSeriesClips(@PathVariable("id") id: String): Map<String, List<ReusableClipView>> {
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("剧目编号格式无效")
        return mapOf("clips" to clipService.listBySeries(WorkspaceContextHolder.currentWorkspaceId(), id))
    }

    @PostMapping("/generations/{id}/save-clip")
    fun saveGenerationToClip(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, ReusableClipView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val gen = jobService.getGeneration(wsId, id) ?: throw ApiException.notFound("成片版本不存在")
        val videoPath = listOf(gen.deliveryPath, gen.upscaledPath, gen.interpolatedPath, gen.videoPath)
            .firstOrNull { !it.isNullOrBlank() }
            ?: throw ApiException.badRequest("该版本尚无本地视频文件，无法收藏")
        val project = projectService.getProject(wsId, gen.projectId) ?: throw ApiException.notFound("所属分集不存在")
        val shot = projectService.getShot(wsId, gen.shotId)
        val rawTitle = InputNormalizer.asString(body?.get("title"), 80).trim()
        val title = rawTitle.ifEmpty { shot?.let { "${it.title} · V${gen.versionIndex}" } ?: "片段 V${gen.versionIndex}" }
        val tags = (body?.get("tags") as? List<*>).orEmpty()
            .map { InputNormalizer.asString(it, 24).trim() }
            .filter { it.isNotEmpty() }
            .take(8)
        val thumb = gen.lastFramePath?.takeIf { it.isNotBlank() } ?: shot?.keyframePath

        val clip = clipService.create(
            workspaceId = wsId,
            seriesId = project.seriesId,
            title = title,
            tags = tags,
            videoPath = videoPath,
            thumbPath = thumb,
            durationSec = shot?.durationSec ?: 5.0,
            provider = gen.provider,
            sourceGenerationId = gen.id,
        )
        eventBus.publish(StudioEvent.clipsUpdated(wsId, project.seriesId))
        eventBus.publish(StudioEvent.projectUpdated(wsId, project.id))
        return mapOf("clip" to clip)
    }

    @PostMapping("/shots/{id}/reuse-clip")
    fun reuseClip(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, GenerationView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val shot = projectService.getShot(wsId, id) ?: throw ApiException.notFound("分镜不存在")
        val clipId = InputNormalizer.asString(body?.get("clipId"), 80)
        val clip = clipService.get(wsId, clipId) ?: throw ApiException.notFound("片段库中未找到该视频片段")
        val gen = clipService.attachClipToShot(shot.projectId, shot.id, clip)
        eventBus.publish(StudioEvent.projectUpdated(wsId, shot.projectId))
        return mapOf("generation" to gen)
    }

    @DeleteMapping("/clips/{id}")
    fun deleteClip(@PathVariable("id") id: String): Map<String, Boolean> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("片段编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val removed = clipService.delete(wsId, id) ?: throw ApiException.notFound("片段不存在")
        eventBus.publish(StudioEvent.clipsUpdated(wsId, removed.seriesId))
        return mapOf("ok" to true)
    }
}
