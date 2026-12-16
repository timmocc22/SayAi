package com.sayai.server.provider

import com.fasterxml.jackson.databind.JsonNode
import com.sayai.server.domain.dto.Degradation
import java.nio.file.Path

data class ModelSpec(val id: String, val label: String, val durationRange: List<Int>)

data class ProviderCapabilities(
    val modalities: List<String>,
    val models: List<ModelSpec>,
    val defaultModel: String,
    val resolutions: List<String>,
    val ratios: List<String>,
    val maxReferenceImages: Int,
    val supportsNativeExtend: Boolean,
    val supportsFirstFrame: Boolean,
    val supportsReferenceAndFirstFrameTogether: Boolean,
    val supportsAudioGeneration: Boolean,
    val supportsWebhook: Boolean,
    val supportsCameraFixedParam: Boolean,
    val cameraPromptTokens: Boolean,
    val requiresWorkspaceOrigin: Boolean,
)

data class ProviderStatusView(
    val id: String,
    val label: String,
    val description: String,
    val configured: Boolean,
    val enabled: Boolean,
    val source: String,
    val detail: String,
    val mode: String,
    val effective: String,
    val model: String,
    val baseUrl: String,
    val workspaceId: String,
    val region: String,
    val hasApiKey: Boolean,
    val maskedKey: String,
    val capabilities: ProviderCapabilities,
)

data class ProviderSettingsInput(
    val apiKey: String?,
    val hasApiKeyField: Boolean,
    val clearApiKey: Boolean,
    val baseUrl: String?,
    val hasBaseUrlField: Boolean,
    val model: String?,
    val hasModelField: Boolean,
    val workspaceId: String?,
    val hasWorkspaceIdField: Boolean,
    val region: String?,
    val hasRegionField: Boolean,
    val enabled: Boolean?,
)

data class ResolvedProviderRuntime(
    val id: String,
    val label: String,
    val key: String?,
    val keyEnvName: String,
    val model: String,
    val origin: String?,
    val workspaceId: String,
    val region: String,
    val enabled: Boolean,
    val source: String,
    val mode: String,
)

data class RefImage(val path: Path, val label: String, val description: String, val bytes: Long)

data class PlannedImage(val role: String, val path: Path, val label: String)

data class ContinuationDecision(
    val mode: String,
    val remoteVideoUrl: String?,
    val tailFramePath: Path?,
    val reason: String,
)

data class ShotPlan(
    val prompt: String,
    val duration: Int,
    val ratio: String,
    val resolution: String,
    val generateAudio: Boolean,
    val cameraFixed: Boolean?,
    val continuationMode: String,
    val continuationReason: String?,
    val remoteVideoUrl: String?,
    val images: List<PlannedImage>,
    val referenceTaskType: String,
    val degradations: List<Degradation>,
    val blocking: String?,
)

data class CreateTaskResult(
    val ok: Boolean,
    val transientError: Boolean,
    val taskId: String?,
    val message: String?,
) {
    companion object {
        fun success(taskId: String) = CreateTaskResult(true, false, taskId, null)
        fun failure(transientError: Boolean, message: String) = CreateTaskResult(false, transientError, null, message)
    }
}

data class RemoteTaskView(
    val kind: String,
    val videoUrl: String? = null,
    val lastFrameUrl: String? = null,
    val message: String? = null,
) {
    companion object {
        fun pending() = RemoteTaskView("pending")
        fun ignored() = RemoteTaskView("ignored")
        fun succeeded(videoUrl: String, lastFrameUrl: String?) = RemoteTaskView("succeeded", videoUrl, lastFrameUrl)
        fun failed(message: String) = RemoteTaskView("failed", message = message)
        fun transientError(message: String) = RemoteTaskView("transient", message = message)
    }
}

interface ProviderAdapter {
    val id: String
    val label: String
    val description: String
    val keyEnvName: String
    val defaultBaseUrl: String?
    val defaultRegion: String get() = "ap-southeast-1"
    val mode: String
    val maxPromptLength: Int
    val nativeExtendPromptPrefix: String get() = "延长参考视频，从结尾继续，保持角色、场景和光线连续。"
    val nativeExtendReason: String get() = "$label 使用原生视频延长接口从上一段结尾继续"
    val capabilities: ProviderCapabilities

    fun resolveOrigin(baseUrl: String?, workspaceId: String?, region: String?): String?
    fun resolveDurationRange(model: String): IntRange
    fun resolveResolution(shortSideHeight: Int, degradations: MutableList<Degradation>): String
    fun supportsCameraFixed(model: String): Boolean
    fun createTask(runtime: ResolvedProviderRuntime, plan: ShotPlan, callbackUrl: String?): CreateTaskResult
    fun pollTask(runtime: ResolvedProviderRuntime, taskId: String): RemoteTaskView
    fun parsePayload(payload: JsonNode?): RemoteTaskView
    fun extractTaskId(payload: JsonNode?): String?
    fun handleCallbackChallenge(payload: JsonNode?): Map<String, Any>? = null
}
