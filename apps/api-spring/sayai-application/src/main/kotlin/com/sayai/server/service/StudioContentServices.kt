package com.sayai.server.service

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper
import com.fasterxml.jackson.core.type.TypeReference
import com.sayai.server.common.DomainConstants
import com.sayai.server.common.exception.ApiException
import com.sayai.server.common.util.IdUtils
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.config.CacheFacade
import com.sayai.server.domain.dto.*
import com.sayai.server.domain.entity.*
import com.sayai.server.domain.mapper.*
import java.time.Duration
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

@Service
class SeriesService(
    private val seriesMapper: SeriesMapper,
    private val bootstrapService: WorkspaceBootstrapService,
) {
    fun listByWorkspace(workspaceId: String): List<SeriesView> =
        seriesMapper.selectList(
            QueryWrapper<SeriesEntity>().eq("workspace_id", workspaceId).orderByDesc("updated_at"),
        ).map { it.toView() }

    fun getInWorkspace(workspaceId: String, id: String?): SeriesView? {
        if (!IdUtils.isValidId(id)) return null
        val entity = seriesMapper.selectById(id) ?: return null
        return if (entity.workspaceId == workspaceId) entity.toView() else null
    }

    fun getOrDefault(workspaceId: String, seriesId: String?): SeriesView {
        if (seriesId != null) {
            getInWorkspace(workspaceId, seriesId)?.let { return it }
        }
        val first = seriesMapper.selectOne(
            QueryWrapper<SeriesEntity>().eq("workspace_id", workspaceId).orderByAsc("created_at").last("LIMIT 1"),
        )
        if (first != null) return first.toView()
        return bootstrapService.seedWorkspaceTemplates(
            workspaceId,
            isDefaultLocal = workspaceId == DomainConstants.DEFAULT_WORKSPACE_ID,
        ).toView()
    }

    fun create(
        workspaceId: String,
        name: String?,
        logline: String?,
        stylePrompt: String?,
        delivery: DeliverySpec?,
    ): SeriesView {
        val now = System.currentTimeMillis()
        val entity = SeriesEntity(
            id = IdUtils.newId(),
            workspaceId = workspaceId,
            name = name?.trim()?.takeIf { it.isNotEmpty() } ?: "未命名剧目",
            logline = logline.orEmpty(),
            stylePrompt = stylePrompt.orEmpty(),
            defaultDeliveryJson = JsonUtils.toJson(delivery ?: DeliverySpec.defaults()),
            createdAt = now,
            updatedAt = now,
        )
        seriesMapper.insert(entity)
        return entity.toView()
    }

    fun update(
        workspaceId: String,
        id: String?,
        name: String?,
        logline: String?,
        stylePrompt: String?,
        delivery: DeliverySpec?,
    ): SeriesView {
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("剧目编号格式无效")
        val existing = seriesMapper.selectById(id)
        if (existing == null || existing.workspaceId != workspaceId) {
            throw ApiException.notFound("剧目不存在")
        }
        if (!name.isNullOrBlank()) existing.name = name.trim()
        if (logline != null) existing.logline = logline
        if (stylePrompt != null) existing.stylePrompt = stylePrompt
        if (delivery != null) existing.defaultDeliveryJson = JsonUtils.toJson(delivery)
        existing.updatedAt = System.currentTimeMillis()
        seriesMapper.updateById(existing)
        return existing.toView()
    }
}

@Service
class AssetService(private val assetMapper: AssetMapper) {

    fun list(workspaceId: String, seriesId: String?): List<AssetView> {
        val rows = if (IdUtils.isValidId(seriesId)) {
            assetMapper.listByWorkspaceAndSeries(workspaceId, seriesId!!)
        } else {
            assetMapper.selectList(
                QueryWrapper<AssetEntity>().eq("workspace_id", workspaceId).orderByDesc("updated_at"),
            )
        }
        return rows.map { it.toView() }
    }

    fun get(workspaceId: String?, assetId: String?): AssetView? {
        if (!IdUtils.isValidId(assetId)) return null
        val entity = assetMapper.selectById(assetId) ?: return null
        if (workspaceId != null && entity.workspaceId != workspaceId) return null
        return entity.toView()
    }

    fun create(
        id: String?,
        workspaceId: String,
        seriesId: String?,
        kind: String,
        name: String,
        description: String?,
        angles: List<Angle>,
        variants: List<AssetVariant>,
        voice: VoiceProfile?,
        sceneMeta: SceneMeta?,
    ): AssetView {
        val now = System.currentTimeMillis()
        val entity = AssetEntity(
            id = id ?: IdUtils.newId(),
            workspaceId = workspaceId,
            seriesId = seriesId,
            kind = kind,
            name = name,
            description = description.orEmpty(),
            anglesJson = JsonUtils.toJson(angles),
            variantsJson = JsonUtils.toJson(variants),
            voiceJson = voice?.let { JsonUtils.toJson(it) },
            sceneMetaJson = sceneMeta?.let { JsonUtils.toJson(it) },
            createdAt = now,
            updatedAt = now,
        )
        assetMapper.insert(entity)
        return entity.toView()
    }

    fun addAngle(workspaceId: String, assetId: String, angle: Angle): AssetView? {
        val existing = get(workspaceId, assetId) ?: return null
        val entity = assetMapper.selectById(assetId) ?: return null
        entity.anglesJson = JsonUtils.toJson(existing.angles + angle)
        entity.updatedAt = System.currentTimeMillis()
        assetMapper.updateById(entity)
        return entity.toView()
    }

    fun addVariant(workspaceId: String, assetId: String, variant: AssetVariant): AssetView? {
        val existing = get(workspaceId, assetId) ?: return null
        val entity = assetMapper.selectById(assetId) ?: return null
        entity.variantsJson = JsonUtils.toJson(existing.variants + variant)
        entity.updatedAt = System.currentTimeMillis()
        assetMapper.updateById(entity)
        return entity.toView()
    }

    fun update(workspaceId: String, assetId: String, name: String?, description: String?): AssetView? {
        if (get(workspaceId, assetId) == null) return null
        val entity = assetMapper.selectById(assetId) ?: return null
        if (name != null) entity.name = name
        if (description != null) entity.description = description
        entity.updatedAt = System.currentTimeMillis()
        assetMapper.updateById(entity)
        return entity.toView()
    }

    fun delete(workspaceId: String, assetId: String): AssetView? {
        val existing = get(workspaceId, assetId) ?: return null
        assetMapper.deleteById(assetId)
        return existing
    }
}

@Service
class PresetService(
    private val promptPresetMapper: PromptPresetMapper,
    private val cameraPresetMapper: CameraPresetMapper,
    private val cacheFacade: CacheFacade,
) {
    fun listPromptPresets(workspaceId: String): List<PromptPresetView> =
        cacheFacade.getOrLoad("presets:prompts:$workspaceId", PROMPT_LIST_TYPE, CACHE_TTL) {
            promptPresetMapper.selectList(
                QueryWrapper<PromptPresetEntity>().eq("workspace_id", workspaceId).orderByDesc("updated_at"),
            ).map { it.toView() }
        }

    fun createPromptPreset(workspaceId: String, name: String, category: String, content: String, description: String?): PromptPresetView {
        val now = System.currentTimeMillis()
        val entity = PromptPresetEntity(
            id = IdUtils.newId(),
            workspaceId = workspaceId,
            name = name,
            category = category,
            content = content,
            description = description.orEmpty(),
            createdAt = now,
            updatedAt = now,
        )
        promptPresetMapper.insert(entity)
        cacheFacade.evict("presets:prompts:$workspaceId")
        return entity.toView()
    }

    fun updatePromptPreset(
        workspaceId: String,
        id: String,
        name: String?,
        category: String?,
        content: String?,
        description: String?,
    ): PromptPresetView? {
        val existing = promptPresetMapper.selectById(id) ?: return null
        if (existing.workspaceId != workspaceId) return null
        if (name != null) existing.name = name
        if (category != null) existing.category = category
        if (content != null) existing.content = content
        if (description != null) existing.description = description
        existing.updatedAt = System.currentTimeMillis()
        promptPresetMapper.updateById(existing)
        cacheFacade.evict("presets:prompts:$workspaceId")
        return existing.toView()
    }

    fun deletePromptPreset(workspaceId: String, id: String): PromptPresetView? {
        val existing = promptPresetMapper.selectById(id) ?: return null
        if (existing.workspaceId != workspaceId) return null
        promptPresetMapper.deleteById(id)
        cacheFacade.evict("presets:prompts:$workspaceId")
        return existing.toView()
    }

    fun listCameraPresets(workspaceId: String): List<CameraPresetView> =
        cacheFacade.getOrLoad("presets:cameras:$workspaceId", CAMERA_LIST_TYPE, CACHE_TTL) {
            cameraPresetMapper.selectList(
                QueryWrapper<CameraPresetEntity>().eq("workspace_id", workspaceId).orderByDesc("updated_at"),
            ).map { it.toView() }
        }

    fun createCameraPreset(
        workspaceId: String,
        name: String,
        move: String,
        speed: String,
        amplitude: String,
        promptSuffix: String?,
        description: String?,
    ): CameraPresetView {
        val now = System.currentTimeMillis()
        val entity = CameraPresetEntity(
            id = IdUtils.newId(),
            workspaceId = workspaceId,
            name = name,
            move = move,
            speed = speed,
            amplitude = amplitude,
            promptSuffix = promptSuffix.orEmpty(),
            description = description.orEmpty(),
            createdAt = now,
            updatedAt = now,
        )
        cameraPresetMapper.insert(entity)
        cacheFacade.evict("presets:cameras:$workspaceId")
        return entity.toView()
    }

    fun updateCameraPreset(
        workspaceId: String,
        id: String,
        name: String?,
        move: String?,
        speed: String?,
        amplitude: String?,
        promptSuffix: String?,
        description: String?,
    ): CameraPresetView? {
        val existing = cameraPresetMapper.selectById(id) ?: return null
        if (existing.workspaceId != workspaceId) return null
        if (name != null) existing.name = name
        if (move != null) existing.move = move
        if (speed != null) existing.speed = speed
        if (amplitude != null) existing.amplitude = amplitude
        if (promptSuffix != null) existing.promptSuffix = promptSuffix
        if (description != null) existing.description = description
        existing.updatedAt = System.currentTimeMillis()
        cameraPresetMapper.updateById(existing)
        cacheFacade.evict("presets:cameras:$workspaceId")
        return existing.toView()
    }

    fun deleteCameraPreset(workspaceId: String, id: String): CameraPresetView? {
        val existing = cameraPresetMapper.selectById(id) ?: return null
        if (existing.workspaceId != workspaceId) return null
        cameraPresetMapper.deleteById(id)
        cacheFacade.evict("presets:cameras:$workspaceId")
        return existing.toView()
    }

    companion object {
        private val CACHE_TTL = Duration.ofMinutes(15)
        private val PROMPT_LIST_TYPE = object : TypeReference<List<PromptPresetView>>() {}
        private val CAMERA_LIST_TYPE = object : TypeReference<List<CameraPresetView>>() {}
    }
}

@Service
class ClipService(
    private val clipMapper: ReusableClipMapper,
    private val generationMapper: GenerationMapper,
    private val shotMapper: ShotMapper,
) {
    fun listBySeries(workspaceId: String, seriesId: String): List<ReusableClipView> =
        clipMapper.selectList(
            QueryWrapper<ReusableClipEntity>()
                .eq("workspace_id", workspaceId)
                .eq("series_id", seriesId)
                .orderByDesc("created_at"),
        ).map { it.toView() }

    fun get(workspaceId: String, id: String?): ReusableClipView? {
        if (!IdUtils.isValidId(id)) return null
        val entity = clipMapper.selectById(id) ?: return null
        return if (entity.workspaceId == workspaceId) entity.toView() else null
    }

    fun create(
        workspaceId: String,
        seriesId: String,
        title: String,
        tags: List<String>,
        videoPath: String,
        thumbPath: String?,
        durationSec: Double,
        provider: String?,
        sourceGenerationId: String?,
    ): ReusableClipView {
        val entity = ReusableClipEntity(
            id = IdUtils.newId(),
            workspaceId = workspaceId,
            seriesId = seriesId,
            title = title,
            tagsJson = JsonUtils.toJson(tags),
            videoPath = videoPath,
            thumbPath = thumbPath,
            durationSec = durationSec,
            provider = provider ?: "local",
            sourceGenerationId = sourceGenerationId,
            createdAt = System.currentTimeMillis(),
        )
        clipMapper.insert(entity)
        return entity.toView()
    }

    fun delete(workspaceId: String, id: String): ReusableClipView? {
        val existing = get(workspaceId, id) ?: return null
        clipMapper.deleteById(id)
        return existing
    }

    @Transactional
    fun attachClipToShot(projectId: String, shotId: String, clip: ReusableClipView): GenerationView {
        val now = System.currentTimeMillis()
        val versionIndex = (generationMapper.findMaxVersionIndex(shotId) ?: 0) + 1
        val gen = GenerationEntity(
            id = IdUtils.newId(),
            projectId = projectId,
            shotId = shotId,
            provider = "library",
            model = "reused-clip",
            versionIndex = versionIndex,
            videoPath = clip.videoPath,
            lastFramePath = clip.thumbPath,
            promptSent = "复用剧目片段：${clip.title}",
            degradationsJson = "[]",
            requestJson = JsonUtils.toJson(mapOf("reusedClipId" to clip.id)),
            status = "succeeded",
            createdAt = now,
        )
        generationMapper.insert(gen)

        shotMapper.selectById(shotId)?.let { shot ->
            shot.selectedGenerationId = gen.id
            shot.updatedAt = now
            shotMapper.updateById(shot)
        }
        return gen.toView()
    }
}
