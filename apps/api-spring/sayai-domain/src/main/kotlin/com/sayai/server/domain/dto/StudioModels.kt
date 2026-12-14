package com.sayai.server.domain.dto

import com.fasterxml.jackson.core.type.TypeReference
import com.sayai.server.common.DomainConstants
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.domain.entity.*

data class CameraPath(val move: String, val speed: String, val amplitude: String)

data class Degradation(val code: String, val field: String, val message: String)

data class SceneDef(
    val id: String,
    val name: String,
    val description: String,
    val timeOfDay: String,
    val lighting: String,
)

data class DeliverySpec(val width: Int, val height: Int, val fps: Int) {
    companion object {
        fun defaults() = DeliverySpec(
            DomainConstants.DEFAULT_WIDTH,
            DomainConstants.DEFAULT_HEIGHT,
            DomainConstants.DEFAULT_FPS,
        )
    }
}

data class Angle(val label: String, val path: String)

data class AssetVariant(val id: String, val name: String, val description: String, val angles: List<Angle>)

data class VoiceProfile(val provider: String, val voiceId: String, val label: String, val speed: Double?)

data class SceneMeta(val timeOfDay: String, val lighting: String, val ambience: String)

data class ShotAssetRef(val assetId: String, val variantId: String?)

data class TimelineVideoClip(
    val id: String,
    val shotId: String,
    val generationId: String?,
    val trimStartSec: Double,
    val trimEndSec: Double?,
    val volume: Double,
    val muted: Boolean,
    val transition: String,
)

data class TimelineAudioClip(
    val id: String,
    val audioId: String,
    val track: String,
    val startSec: Double,
    val volume: Double,
    val muted: Boolean,
)

data class TimelineConfig(
    val clips: List<TimelineVideoClip> = emptyList(),
    val audioClips: List<TimelineAudioClip> = emptyList(),
) {
    companion object {
        fun empty() = TimelineConfig()
    }
}

data class WorkspaceView(
    val id: String,
    val name: String,
    val slug: String,
    val role: String,
    val createdAt: Long,
    val updatedAt: Long,
)

data class SeriesView(
    val id: String,
    val workspaceId: String,
    val name: String,
    val logline: String,
    val stylePrompt: String,
    val defaultDelivery: DeliverySpec,
    val createdAt: Long,
    val updatedAt: Long,
)

data class EpisodeSummaryView(
    val id: String,
    val workspaceId: String,
    val seriesId: String,
    val episodeNumber: Int,
    val name: String,
    val freePrompt: String,
    val directorScript: String,
    val voiceoverScript: String,
    val scenes: List<SceneDef>,
    val camera: CameraPath?,
    val delivery: DeliverySpec,
    val timeline: TimelineConfig,
    val draftSavedAt: Long?,
    val createdAt: Long,
    val updatedAt: Long,
    val shotCount: Int,
    val masterCount: Int,
    val latestMasterPath: String?,
    val previewImagePath: String?,
    val previewVideoPath: String?,
)

data class SeriesWithEpisodesView(
    val id: String,
    val workspaceId: String,
    val name: String,
    val logline: String,
    val stylePrompt: String,
    val defaultDelivery: DeliverySpec,
    val createdAt: Long,
    val updatedAt: Long,
    val episodes: List<EpisodeSummaryView>,
)

data class ProjectView(
    val id: String,
    val workspaceId: String,
    val seriesId: String,
    val episodeNumber: Int,
    val name: String,
    val freePrompt: String,
    val directorScript: String,
    val voiceoverScript: String,
    val scenes: List<SceneDef>,
    val camera: CameraPath?,
    val delivery: DeliverySpec,
    val timeline: TimelineConfig,
    val draftSavedAt: Long?,
    val createdAt: Long,
    val updatedAt: Long,
)

data class ShotView(
    val id: String,
    val projectId: String,
    val orderIndex: Int,
    val title: String,
    val prompt: String,
    val note: String,
    val durationSec: Double,
    val camera: CameraPath?,
    val sceneId: String?,
    val assetIds: List<String>,
    val assetRefs: List<ShotAssetRef>,
    val motionMode: String,
    val keyframePath: String?,
    val selectedGenerationId: String?,
    val createdAt: Long,
    val updatedAt: Long,
)

data class AssetView(
    val id: String,
    val workspaceId: String,
    val seriesId: String?,
    val kind: String,
    val name: String,
    val description: String,
    val angles: List<Angle>,
    val variants: List<AssetVariant>,
    val voice: VoiceProfile?,
    val sceneMeta: SceneMeta?,
    val createdAt: Long,
    val updatedAt: Long,
)

data class GenerationView(
    val id: String,
    val projectId: String,
    val shotId: String,
    val provider: String,
    val model: String?,
    val versionIndex: Int,
    val videoPath: String?,
    val lastFramePath: String?,
    val remoteVideoUrl: String?,
    val upscaledPath: String?,
    val interpolatedPath: String?,
    val deliveryPath: String?,
    val promptSent: String,
    val degradations: List<Degradation>,
    val request: Any?,
    val status: String,
    val createdAt: Long,
)

data class JobView(
    val id: String,
    val workspaceId: String,
    val projectId: String?,
    val shotId: String?,
    val generationId: String?,
    val provider: String,
    val kind: String,
    val state: String,
    val attempt: Int,
    val maxAttempts: Int,
    val nextRunAt: Long,
    val timeoutAt: Long,
    val pollAfter: Long,
    val providerTaskId: String?,
    val fallbackPolled: Boolean,
    val request: Any?,
    val degradations: List<Degradation>,
    val error: String?,
    val outputPath: String?,
    val createdAt: Long,
    val updatedAt: Long,
)

data class AudioTrackView(
    val id: String,
    val projectId: String,
    val name: String,
    val path: String,
    val createdAt: Long,
)

data class MasterView(
    val id: String,
    val projectId: String,
    val path: String,
    val generationIds: List<String>,
    val audioId: String?,
    val createdAt: Long,
)

data class ReusableClipView(
    val id: String,
    val workspaceId: String,
    val seriesId: String,
    val title: String,
    val tags: List<String>,
    val videoPath: String,
    val thumbPath: String?,
    val durationSec: Double,
    val provider: String,
    val sourceGenerationId: String?,
    val createdAt: Long,
)

data class PromptPresetView(
    val id: String,
    val workspaceId: String,
    val name: String,
    val category: String,
    val content: String,
    val description: String,
    val createdAt: Long,
    val updatedAt: Long,
)

data class CameraPresetView(
    val id: String,
    val workspaceId: String,
    val name: String,
    val move: String,
    val speed: String,
    val amplitude: String,
    val promptSuffix: String,
    val description: String,
    val createdAt: Long,
    val updatedAt: Long,
)

data class DraftShot(
    val id: String,
    val title: String,
    val prompt: String,
    val note: String,
    val durationSec: Double,
    val camera: CameraPath?,
    val sceneId: String?,
    val assetIds: List<String>,
    val assetRefs: List<ShotAssetRef>?,
    val motionMode: String?,
    val orderIndex: Int,
)

data class DraftInput(
    val name: String,
    val freePrompt: String,
    val directorScript: String,
    val voiceoverScript: String,
    val scenes: List<SceneDef>,
    val camera: CameraPath?,
    val delivery: DeliverySpec,
    val timeline: TimelineConfig?,
    val shots: List<DraftShot>,
)

data class DraftHistoryEntryView(val id: String, val savedAt: Long, val summary: String)

data class ProjectBundleView(
    val series: SeriesView,
    val episodes: List<ProjectView>,
    val project: ProjectView,
    val shots: List<ShotView>,
    val generations: List<GenerationView>,
    val jobs: List<JobView>,
    val audio: List<AudioTrackView>,
    val masters: List<MasterView>,
    val assets: List<AssetView>,
    val clips: List<ReusableClipView>,
    val history: List<DraftHistoryEntryView>,
)

private val SCENE_LIST_TYPE = object : TypeReference<List<SceneDef>>() {}
private val STRING_LIST_TYPE = object : TypeReference<List<String>>() {}
private val ASSET_REF_LIST_TYPE = object : TypeReference<List<ShotAssetRef>>() {}
private val ANGLE_LIST_TYPE = object : TypeReference<List<Angle>>() {}
private val VARIANT_LIST_TYPE = object : TypeReference<List<AssetVariant>>() {}
private val DEGRADATION_LIST_TYPE = object : TypeReference<List<Degradation>>() {}

fun WorkspaceEntity.toView(role: String) = WorkspaceView(
    id = id.orEmpty(),
    name = name.orEmpty(),
    slug = slug.orEmpty(),
    role = role,
    createdAt = createdAt ?: 0L,
    updatedAt = updatedAt ?: 0L,
)

fun SeriesEntity.toView() = SeriesView(
    id = id.orEmpty(),
    workspaceId = workspaceId ?: DomainConstants.DEFAULT_WORKSPACE_ID,
    name = name.orEmpty(),
    logline = logline.orEmpty(),
    stylePrompt = stylePrompt.orEmpty(),
    defaultDelivery = JsonUtils.fromJson(defaultDeliveryJson, DeliverySpec::class.java, DeliverySpec.defaults()),
    createdAt = createdAt ?: 0L,
    updatedAt = updatedAt ?: 0L,
)

fun ProjectEntity.toView() = ProjectView(
    id = id.orEmpty(),
    workspaceId = workspaceId ?: DomainConstants.DEFAULT_WORKSPACE_ID,
    seriesId = seriesId ?: DomainConstants.DEFAULT_SERIES_ID,
    episodeNumber = episodeNumber ?: 1,
    name = name.orEmpty(),
    freePrompt = freePrompt.orEmpty(),
    directorScript = directorScript.orEmpty(),
    voiceoverScript = voiceoverScript.orEmpty(),
    scenes = JsonUtils.fromJson(scenesJson, SCENE_LIST_TYPE, emptyList()),
    camera = JsonUtils.fromJson(cameraJson, CameraPath::class.java, null),
    delivery = JsonUtils.fromJson(deliveryJson, DeliverySpec::class.java, DeliverySpec.defaults()),
    timeline = JsonUtils.fromJson(timelineJson, TimelineConfig::class.java, TimelineConfig.empty()),
    draftSavedAt = draftSavedAt,
    createdAt = createdAt ?: 0L,
    updatedAt = updatedAt ?: 0L,
)

fun ShotEntity.toView(): ShotView {
    val parsedIds = JsonUtils.fromJson(assetIdsJson, STRING_LIST_TYPE, emptyList())
    val rawRefs = JsonUtils.fromJson(assetRefsJson, ASSET_REF_LIST_TYPE, emptyList())
    val refs = rawRefs.ifEmpty { parsedIds.map { ShotAssetRef(it, null) } }
    return ShotView(
        id = id.orEmpty(),
        projectId = projectId.orEmpty(),
        orderIndex = orderIndex ?: 0,
        title = title.orEmpty(),
        prompt = prompt.orEmpty(),
        note = note.orEmpty(),
        durationSec = durationSec ?: 5.0,
        camera = JsonUtils.fromJson(cameraJson, CameraPath::class.java, null),
        sceneId = sceneId,
        assetIds = parsedIds,
        assetRefs = refs,
        motionMode = if (motionMode == "ken_burns") "ken_burns" else "video",
        keyframePath = keyframePath,
        selectedGenerationId = selectedGenerationId,
        createdAt = createdAt ?: 0L,
        updatedAt = updatedAt ?: 0L,
    )
}

fun AssetEntity.toView() = AssetView(
    id = id.orEmpty(),
    workspaceId = workspaceId ?: DomainConstants.DEFAULT_WORKSPACE_ID,
    seriesId = seriesId,
    kind = kind.orEmpty(),
    name = name.orEmpty(),
    description = description.orEmpty(),
    angles = JsonUtils.fromJson(anglesJson, ANGLE_LIST_TYPE, emptyList()),
    variants = JsonUtils.fromJson(variantsJson, VARIANT_LIST_TYPE, emptyList()),
    voice = JsonUtils.fromJson(voiceJson, VoiceProfile::class.java, null),
    sceneMeta = JsonUtils.fromJson(sceneMetaJson, SceneMeta::class.java, null),
    createdAt = createdAt ?: 0L,
    updatedAt = updatedAt ?: 0L,
)

fun GenerationEntity.toView() = GenerationView(
    id = id.orEmpty(),
    projectId = projectId.orEmpty(),
    shotId = shotId.orEmpty(),
    provider = provider.orEmpty(),
    model = model,
    versionIndex = versionIndex ?: 1,
    videoPath = videoPath,
    lastFramePath = lastFramePath,
    remoteVideoUrl = remoteVideoUrl,
    upscaledPath = upscaledPath,
    interpolatedPath = interpolatedPath,
    deliveryPath = deliveryPath,
    promptSent = promptSent.orEmpty(),
    degradations = JsonUtils.fromJson(degradationsJson, DEGRADATION_LIST_TYPE, emptyList()),
    request = JsonUtils.fromJson(requestJson, Any::class.java, null),
    status = status.orEmpty(),
    createdAt = createdAt ?: 0L,
)

fun JobEntity.toView() = JobView(
    id = id.orEmpty(),
    workspaceId = workspaceId ?: DomainConstants.DEFAULT_WORKSPACE_ID,
    projectId = projectId,
    shotId = shotId,
    generationId = generationId,
    provider = provider.orEmpty(),
    kind = kind.orEmpty(),
    state = state.orEmpty(),
    attempt = attempt ?: 0,
    maxAttempts = maxAttempts ?: 5,
    nextRunAt = nextRunAt ?: 0L,
    timeoutAt = timeoutAt ?: 0L,
    pollAfter = pollAfter ?: 0L,
    providerTaskId = providerTaskId,
    fallbackPolled = fallbackPolled == true,
    request = JsonUtils.fromJson(requestJson, Any::class.java, null),
    degradations = JsonUtils.fromJson(degradationsJson, DEGRADATION_LIST_TYPE, emptyList()),
    error = error,
    outputPath = outputPath,
    createdAt = createdAt ?: 0L,
    updatedAt = updatedAt ?: 0L,
)

fun AudioTrackEntity.toView() = AudioTrackView(
    id = id.orEmpty(),
    projectId = projectId.orEmpty(),
    name = name.orEmpty(),
    path = path.orEmpty(),
    createdAt = createdAt ?: 0L,
)

fun MasterEntity.toView() = MasterView(
    id = id.orEmpty(),
    projectId = projectId.orEmpty(),
    path = path.orEmpty(),
    generationIds = JsonUtils.fromJson(generationIdsJson, STRING_LIST_TYPE, emptyList()),
    audioId = audioId,
    createdAt = createdAt ?: 0L,
)

fun ReusableClipEntity.toView() = ReusableClipView(
    id = id.orEmpty(),
    workspaceId = workspaceId ?: DomainConstants.DEFAULT_WORKSPACE_ID,
    seriesId = seriesId.orEmpty(),
    title = title.orEmpty(),
    tags = JsonUtils.fromJson(tagsJson, STRING_LIST_TYPE, emptyList()),
    videoPath = videoPath.orEmpty(),
    thumbPath = thumbPath,
    durationSec = durationSec ?: 5.0,
    provider = provider ?: "local",
    sourceGenerationId = sourceGenerationId,
    createdAt = createdAt ?: 0L,
)

fun PromptPresetEntity.toView() = PromptPresetView(
    id = id.orEmpty(),
    workspaceId = workspaceId ?: DomainConstants.DEFAULT_WORKSPACE_ID,
    name = name.orEmpty(),
    category = category.orEmpty(),
    content = content.orEmpty(),
    description = description.orEmpty(),
    createdAt = createdAt ?: 0L,
    updatedAt = updatedAt ?: 0L,
)

fun CameraPresetEntity.toView() = CameraPresetView(
    id = id.orEmpty(),
    workspaceId = workspaceId ?: DomainConstants.DEFAULT_WORKSPACE_ID,
    name = name.orEmpty(),
    move = move.orEmpty(),
    speed = speed.orEmpty(),
    amplitude = amplitude.orEmpty(),
    promptSuffix = promptSuffix.orEmpty(),
    description = description.orEmpty(),
    createdAt = createdAt ?: 0L,
    updatedAt = updatedAt ?: 0L,
)
