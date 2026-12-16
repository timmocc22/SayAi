package com.sayai.server.domain.entity

import com.baomidou.mybatisplus.annotation.IdType
import com.baomidou.mybatisplus.annotation.TableId
import com.baomidou.mybatisplus.annotation.TableName

@TableName("users")
class UserEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var email: String? = null,
    var username: String? = null,
    var passwordHash: String? = null,
    var defaultWorkspaceId: String? = null,
    var status: String? = null,
    var createdAt: Long? = null,
    var updatedAt: Long? = null,
)

@TableName("workspaces")
class WorkspaceEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var name: String? = null,
    var slug: String? = null,
    var ownerUserId: String? = null,
    var createdAt: Long? = null,
    var updatedAt: Long? = null,
)

@TableName("workspace_members")
class WorkspaceMemberEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var workspaceId: String? = null,
    var userId: String? = null,
    var role: String? = null,
    var createdAt: Long? = null,
)

@TableName("provider_settings")
class ProviderSettingEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var workspaceId: String? = null,
    var providerId: String? = null,
    var encryptedApiKey: String? = null,
    var baseUrl: String? = null,
    var model: String? = null,
    var providerWorkspaceId: String? = null,
    var region: String? = null,
    var enabled: Boolean? = null,
    var updatedAt: Long? = null,
)

@TableName("series")
class SeriesEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var workspaceId: String? = null,
    var name: String? = null,
    var logline: String? = null,
    var stylePrompt: String? = null,
    var defaultDeliveryJson: String? = null,
    var createdAt: Long? = null,
    var updatedAt: Long? = null,
)

@TableName("projects")
class ProjectEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var workspaceId: String? = null,
    var seriesId: String? = null,
    var episodeNumber: Int? = null,
    var name: String? = null,
    var freePrompt: String? = null,
    var directorScript: String? = null,
    var voiceoverScript: String? = null,
    var scenesJson: String? = null,
    var cameraJson: String? = null,
    var deliveryJson: String? = null,
    var timelineJson: String? = null,
    var draftSavedAt: Long? = null,
    var createdAt: Long? = null,
    var updatedAt: Long? = null,
)

@TableName("shots")
class ShotEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var projectId: String? = null,
    var orderIndex: Int? = null,
    var title: String? = null,
    var prompt: String? = null,
    var note: String? = null,
    var durationSec: Double? = null,
    var cameraJson: String? = null,
    var sceneId: String? = null,
    var assetIdsJson: String? = null,
    var assetRefsJson: String? = null,
    var motionMode: String? = null,
    var keyframePath: String? = null,
    var selectedGenerationId: String? = null,
    var deletedAt: Long? = null,
    var createdAt: Long? = null,
    var updatedAt: Long? = null,
)

@TableName("assets")
class AssetEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var workspaceId: String? = null,
    var seriesId: String? = null,
    var kind: String? = null,
    var name: String? = null,
    var description: String? = null,
    var anglesJson: String? = null,
    var variantsJson: String? = null,
    var voiceJson: String? = null,
    var sceneMetaJson: String? = null,
    var createdAt: Long? = null,
    var updatedAt: Long? = null,
)

@TableName("generations")
class GenerationEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var projectId: String? = null,
    var shotId: String? = null,
    var provider: String? = null,
    var model: String? = null,
    var versionIndex: Int? = null,
    var videoPath: String? = null,
    var lastFramePath: String? = null,
    var remoteVideoUrl: String? = null,
    var upscaledPath: String? = null,
    var interpolatedPath: String? = null,
    var deliveryPath: String? = null,
    var promptSent: String? = null,
    var degradationsJson: String? = null,
    var requestJson: String? = null,
    var status: String? = null,
    var createdAt: Long? = null,
)

@TableName("jobs")
class JobEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var workspaceId: String? = null,
    var projectId: String? = null,
    var shotId: String? = null,
    var generationId: String? = null,
    var provider: String? = null,
    var kind: String? = null,
    var state: String? = null,
    var attempt: Int? = null,
    var maxAttempts: Int? = null,
    var nextRunAt: Long? = null,
    var timeoutAt: Long? = null,
    var pollAfter: Long? = null,
    var providerTaskId: String? = null,
    var fallbackPolled: Boolean? = null,
    var requestJson: String? = null,
    var degradationsJson: String? = null,
    var error: String? = null,
    var outputPath: String? = null,
    var createdAt: Long? = null,
    var updatedAt: Long? = null,
)

@TableName("audio_tracks")
class AudioTrackEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var projectId: String? = null,
    var name: String? = null,
    var path: String? = null,
    var createdAt: Long? = null,
)

@TableName("masters")
class MasterEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var projectId: String? = null,
    var path: String? = null,
    var generationIdsJson: String? = null,
    var audioId: String? = null,
    var createdAt: Long? = null,
)

@TableName("draft_history")
class DraftHistoryEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var projectId: String? = null,
    var savedAt: Long? = null,
    var summary: String? = null,
    var draftJson: String? = null,
)

@TableName("reusable_clips")
class ReusableClipEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var workspaceId: String? = null,
    var seriesId: String? = null,
    var title: String? = null,
    var tagsJson: String? = null,
    var videoPath: String? = null,
    var thumbPath: String? = null,
    var durationSec: Double? = null,
    var provider: String? = null,
    var sourceGenerationId: String? = null,
    var createdAt: Long? = null,
)

@TableName("prompt_presets")
class PromptPresetEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var workspaceId: String? = null,
    var name: String? = null,
    var category: String? = null,
    var content: String? = null,
    var description: String? = null,
    var createdAt: Long? = null,
    var updatedAt: Long? = null,
)

@TableName("camera_presets")
class CameraPresetEntity(
    @TableId(type = IdType.INPUT) var id: String? = null,
    var workspaceId: String? = null,
    var name: String? = null,
    var move: String? = null,
    var speed: String? = null,
    var amplitude: String? = null,
    var promptSuffix: String? = null,
    var description: String? = null,
    var createdAt: Long? = null,
    var updatedAt: Long? = null,
)
