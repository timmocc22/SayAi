package com.sayai.server.provider.adapter

import com.fasterxml.jackson.databind.JsonNode
import com.sayai.server.common.util.DataUrlUtils
import com.sayai.server.domain.dto.Degradation
import com.sayai.server.provider.*
import com.sayai.server.provider.ProviderHttpClient.TransientUpstreamException
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.time.Duration
import org.springframework.core.annotation.Order
import org.springframework.stereotype.Component

@Component
@Order(1)
class SeedanceAdapter(private val httpClient: ProviderHttpClient) : ProviderAdapter {

    override val id = "seedance"
    override val label = "Seedance（火山方舟）"
    override val description = "字节跳动火山方舟视频生成服务，支持参考图、首帧、原生延长与回调通知。"
    override val keyEnvName = "SEEDANCE_API_KEY"
    override val defaultBaseUrl = "https://ark.cn-beijing.volces.com/api/v3"
    override val mode = "webhook"
    override val maxPromptLength = 8000
    override val nativeExtendReason = "Seedance 使用参考视频做延长，从上一段结尾继续"

    override val capabilities = ProviderCapabilities(
        modalities = listOf("video"),
        models = listOf(
            ModelSpec("doubao-seedance-2-0-260128", "Seedance 2.0", listOf(4, 15)),
            ModelSpec("doubao-seedance-1-0-pro-250528", "Seedance 1.0 Pro", listOf(2, 12)),
        ),
        defaultModel = "doubao-seedance-2-0-260128",
        resolutions = listOf("480p", "720p", "1080p"),
        ratios = listOf("21:9", "16:9", "4:3", "1:1", "3:4", "9:16"),
        maxReferenceImages = 9,
        supportsNativeExtend = true,
        supportsFirstFrame = true,
        supportsReferenceAndFirstFrameTogether = false,
        supportsAudioGeneration = true,
        supportsWebhook = true,
        supportsCameraFixedParam = true,
        cameraPromptTokens = false,
        requiresWorkspaceOrigin = false,
    )

    override fun resolveOrigin(baseUrl: String?, workspaceId: String?, region: String?): String =
        (baseUrl?.takeIf { it.isNotBlank() } ?: defaultBaseUrl).trim().trimEnd('/')

    override fun resolveDurationRange(model: String): IntRange =
        if (Regex("(?i)1[.-]0-pro").containsMatchIn(model)) 2..12 else 4..15

    override fun resolveResolution(shortSideHeight: Int, degradations: MutableList<Degradation>): String {
        if (shortSideHeight > 1080) {
            degradations += Degradation("resolution", "resolution", "Seedance 最高请求 1080p，更高的交付规格由本地 ffmpeg 完成后处理")
        }
        return when {
            shortSideHeight >= 900 -> "1080p"
            shortSideHeight >= 600 -> "720p"
            else -> "480p"
        }
    }

    override fun supportsCameraFixed(model: String): Boolean =
        Regex("(?i)seedance-1[.-]0-pro").containsMatchIn(model)

    override fun createTask(runtime: ResolvedProviderRuntime, plan: ShotPlan, callbackUrl: String?): CreateTaskResult {
        val key = runtime.key ?: return CreateTaskResult.failure(false, "供应商未配置")
        val origin = runtime.origin ?: return CreateTaskResult.failure(false, "供应商未配置")
        val content = buildList<Map<String, Any>> {
            add(mapOf("type" to "text", "text" to plan.prompt))
            for (img in plan.images) {
                add(mapOf("type" to "image_url", "image_url" to mapOf("url" to DataUrlUtils.dataUriFromFile(img.path)), "role" to img.role))
            }
            if (plan.remoteVideoUrl != null) {
                add(mapOf("type" to "video_url", "video_url" to mapOf("url" to plan.remoteVideoUrl!!), "role" to "reference_video"))
            }
        }
        val body = linkedMapOf<String, Any>(
            "model" to runtime.model,
            "content" to content,
            "duration" to plan.duration,
            "ratio" to plan.ratio,
            "resolution" to plan.resolution,
            "generate_audio" to plan.generateAudio,
            "watermark" to false,
            "return_last_frame" to true,
        )
        plan.cameraFixed?.let { body["camera_fixed"] = it }
        callbackUrl?.let { body["callback_url"] = it }

        return try {
            val res = httpClient.postJson("$origin/contents/generations/tasks", key, body, timeout = Duration.ofSeconds(60))
            when {
                res.status == 429 || res.status >= 500 ->
                    CreateTaskResult.failure(true, ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                res.status !in 200..299 ->
                    CreateTaskResult.failure(false, ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                else -> {
                    val taskId = res.json?.path("id")?.asText("").orEmpty()
                    if (taskId.isBlank()) CreateTaskResult.failure(false, "Seedance 响应缺少任务编号")
                    else CreateTaskResult.success(taskId)
                }
            }
        } catch (ex: TransientUpstreamException) {
            CreateTaskResult.failure(true, ex.message ?: "请求超时")
        } catch (ex: Exception) {
            CreateTaskResult.failure(false, ProviderHttpClient.scrubSecret(ex.message, key))
        }
    }

    override fun pollTask(runtime: ResolvedProviderRuntime, taskId: String): RemoteTaskView {
        val key = runtime.key ?: return RemoteTaskView.failed("供应商未配置")
        val origin = runtime.origin ?: return RemoteTaskView.failed("供应商未配置")
        val url = "$origin/contents/generations/tasks/${URLEncoder.encode(taskId, StandardCharsets.UTF_8)}"
        return try {
            val res = httpClient.getJson(url, key, Duration.ofSeconds(30))
            when {
                res.status == 429 || res.status >= 500 ->
                    RemoteTaskView.transientError(ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                res.status !in 200..299 ->
                    RemoteTaskView.failed(ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                else -> parsePayload(res.json)
            }
        } catch (ex: Exception) {
            RemoteTaskView.transientError(ProviderHttpClient.scrubSecret(ex.message, key))
        }
    }

    override fun parsePayload(payload: JsonNode?): RemoteTaskView {
        val status = payload?.path("status")?.asText("")?.trim()?.lowercase().orEmpty()
        if (status.isEmpty()) return RemoteTaskView.ignored()
        if (status == "queued" || status == "running") return RemoteTaskView.pending()
        if (status == "succeeded") {
            val videoUrl = payload!!.path("content").path("video_url").asText("")
            if (videoUrl.isBlank()) return RemoteTaskView.failed("Seedance 返回成功但缺少 video_url")
            val lastFrame = payload.path("content").path("last_frame_url").asText("").ifBlank { null }
            return RemoteTaskView.succeeded(videoUrl, lastFrame)
        }
        val err = payload!!.path("error").path("message").asText(payload.path("error").asText(status))
        return RemoteTaskView.failed("Seedance：$err")
    }

    override fun extractTaskId(payload: JsonNode?): String? =
        payload?.path("id")?.asText("")?.ifBlank { null }
}

@Component
@Order(2)
class MiniMaxAdapter(private val httpClient: ProviderHttpClient) : ProviderAdapter {

    override val id = "minimax"
    override val label = "MiniMax（海螺视频）"
    override val description = "MiniMax 视频生成服务，支持运镜标记词、2K 分辨率档位与回调质询校验。"
    override val keyEnvName = "MINIMAX_API_KEY"
    override val defaultBaseUrl = "https://api.minimax.io"
    override val mode = "webhook"
    override val maxPromptLength = 7000

    override val capabilities = ProviderCapabilities(
        modalities = listOf("video"),
        models = listOf(
            ModelSpec("MiniMax-H3", "MiniMax H3", listOf(4, 15)),
            ModelSpec("MiniMax-Hailuo-02", "MiniMax Hailuo 02", listOf(4, 10)),
        ),
        defaultModel = "MiniMax-H3",
        resolutions = listOf("480P", "768P", "2K"),
        ratios = listOf("21:9", "16:9", "4:3", "1:1", "3:4", "9:16"),
        maxReferenceImages = 9,
        supportsNativeExtend = false,
        supportsFirstFrame = true,
        supportsReferenceAndFirstFrameTogether = false,
        supportsAudioGeneration = true,
        supportsWebhook = true,
        supportsCameraFixedParam = false,
        cameraPromptTokens = true,
        requiresWorkspaceOrigin = false,
    )

    override fun resolveOrigin(baseUrl: String?, workspaceId: String?, region: String?): String =
        (baseUrl?.takeIf { it.isNotBlank() } ?: defaultBaseUrl)
            .trim()
            .trimEnd('/')
            .replace(Regex("/v[12]$", RegexOption.IGNORE_CASE), "")

    override fun resolveDurationRange(model: String): IntRange = 4..15

    override fun resolveResolution(shortSideHeight: Int, degradations: MutableList<Degradation>): String {
        if (shortSideHeight >= 900) {
            degradations += Degradation("resolution", "resolution", "MiniMax 没有 1080p 档，已请求 2K")
            return "2K"
        }
        return if (shortSideHeight >= 600) "768P" else "480P"
    }

    override fun supportsCameraFixed(model: String): Boolean = false

    override fun createTask(runtime: ResolvedProviderRuntime, plan: ShotPlan, callbackUrl: String?): CreateTaskResult {
        val key = runtime.key ?: return CreateTaskResult.failure(false, "供应商未配置")
        val origin = runtime.origin ?: return CreateTaskResult.failure(false, "供应商未配置")
        val content = buildList<Map<String, Any>> {
            add(mapOf("type" to "text", "text" to plan.prompt))
            for (img in plan.images) {
                add(mapOf("type" to "image_url", "image_url" to mapOf("url" to DataUrlUtils.dataUriFromFile(img.path)), "role" to img.role))
            }
        }
        val body = linkedMapOf<String, Any>(
            "model" to runtime.model,
            "content" to content,
            "resolution" to plan.resolution,
            "duration" to plan.duration,
            "ratio" to plan.ratio,
            "generate_audio" to plan.generateAudio,
            "response_format" to "task",
        )
        callbackUrl?.let { body["callback_url"] = it }

        return try {
            val res = httpClient.postJson("$origin/v2/video_generation", key, body, timeout = Duration.ofSeconds(60))
            when {
                res.status == 429 || res.status >= 500 ->
                    CreateTaskResult.failure(true, ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                res.status !in 200..299 ->
                    CreateTaskResult.failure(false, ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                res.json != null && res.json.path("base_resp").path("status_code").asInt(0) != 0 ->
                    CreateTaskResult.failure(
                        false,
                        ProviderHttpClient.scrubSecret(res.json.path("base_resp").path("status_msg").asText("MiniMax 拒绝了任务"), key),
                    )
                else -> {
                    val taskId = res.json?.path("task_id")?.asText("").orEmpty()
                    if (taskId.isBlank()) CreateTaskResult.failure(false, "MiniMax 响应缺少 task_id")
                    else CreateTaskResult.success(taskId)
                }
            }
        } catch (ex: TransientUpstreamException) {
            CreateTaskResult.failure(true, ex.message ?: "请求超时")
        } catch (ex: Exception) {
            CreateTaskResult.failure(false, ProviderHttpClient.scrubSecret(ex.message, key))
        }
    }

    override fun pollTask(runtime: ResolvedProviderRuntime, taskId: String): RemoteTaskView {
        val key = runtime.key ?: return RemoteTaskView.failed("供应商未配置")
        val origin = runtime.origin ?: return RemoteTaskView.failed("供应商未配置")
        val url = "$origin/v2/query/video_generation/${URLEncoder.encode(taskId, StandardCharsets.UTF_8)}"
        return try {
            val res = httpClient.getJson(url, key, Duration.ofSeconds(30))
            when {
                res.status == 429 || res.status >= 500 ->
                    RemoteTaskView.transientError(ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                res.status !in 200..299 ->
                    RemoteTaskView.failed(ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                else -> parsePayload(res.json)
            }
        } catch (ex: Exception) {
            RemoteTaskView.transientError(ProviderHttpClient.scrubSecret(ex.message, key))
        }
    }

    override fun parsePayload(payload: JsonNode?): RemoteTaskView {
        if (payload == null) return RemoteTaskView.ignored()
        if (payload.hasNonNull("challenge") && !payload.has("task") && !payload.has("status")) return RemoteTaskView.ignored()
        val taskNode = if (payload.has("task") && payload.get("task").isObject) payload.get("task") else payload
        val status = taskNode.path("status").asText("").trim().lowercase()
        if (status.isEmpty()) return RemoteTaskView.ignored()
        if (status == "queued" || status == "running") return RemoteTaskView.pending()
        if (status == "succeeded") {
            val url = taskNode.path("content").path("url").asText("")
            return if (url.isBlank()) RemoteTaskView.failed("MiniMax 返回成功但缺少视频地址")
            else RemoteTaskView.succeeded(url, null)
        }
        return RemoteTaskView.failed("MiniMax：${taskNode.path("error").path("message").asText(status)}")
    }

    override fun extractTaskId(payload: JsonNode?): String? {
        if (payload == null) return null
        return payload.path("task").path("id").asText("")
            .ifBlank { payload.path("id").asText("") }
            .ifBlank { payload.path("task_id").asText("") }
            .ifBlank { null }
    }

    override fun handleCallbackChallenge(payload: JsonNode?): Map<String, Any>? {
        if (payload != null && payload.hasNonNull("challenge") && !payload.has("task") && !payload.has("status")) {
            return mapOf("challenge" to payload.get("challenge").asText())
        }
        return null
    }
}

@Component
@Order(3)
class HappyWanAdapter(private val httpClient: ProviderHttpClient) : ProviderAdapter {

    override val id = "happywan"
    override val label = "HappyWan（阿里云百炼）"
    override val description = "阿里云百炼 Model Studio 视频合成服务，支持最高 45 秒镜头与最多 50 张参考图。"
    override val keyEnvName = "HAPPYWAN_API_KEY"
    override val defaultBaseUrl: String? = null
    override val mode = "poll"
    override val maxPromptLength = 25000
    override val nativeExtendPromptPrefix = "Extend Video 1 after its end. 从上一段视频的结尾继续，保持连贯。"
    override val nativeExtendReason = "HappyWan 使用 reference_task_type=extend 延长上一段视频"

    override val capabilities = ProviderCapabilities(
        modalities = listOf("video"),
        models = listOf(
            ModelSpec("happywan", "HappyWan 标准版", listOf(2, 45)),
            ModelSpec("happywan-prime", "HappyWan Prime（高速）", listOf(2, 45)),
        ),
        defaultModel = "happywan",
        resolutions = listOf("480P", "720P", "1080P"),
        ratios = listOf("21:9", "16:9", "4:3", "1:1", "3:4", "9:16"),
        maxReferenceImages = 50,
        supportsNativeExtend = true,
        supportsFirstFrame = true,
        supportsReferenceAndFirstFrameTogether = false,
        supportsAudioGeneration = true,
        supportsWebhook = false,
        supportsCameraFixedParam = false,
        cameraPromptTokens = false,
        requiresWorkspaceOrigin = true,
    )

    override fun resolveOrigin(baseUrl: String?, workspaceId: String?, region: String?): String? {
        if (!baseUrl.isNullOrBlank()) return baseUrl.trim().trimEnd('/')
        if (!workspaceId.isNullOrBlank()) {
            val reg = region?.takeIf { it.isNotBlank() }?.trim() ?: defaultRegion
            return "https://${workspaceId.trim()}.$reg.maas.aliyuncs.com"
        }
        return null
    }

    override fun resolveDurationRange(model: String): IntRange = 2..45

    override fun resolveResolution(shortSideHeight: Int, degradations: MutableList<Degradation>): String {
        if (shortSideHeight > 1080) {
            degradations += Degradation("resolution", "resolution", "HappyWan 最高请求 1080P，更高的交付规格由本地 ffmpeg 完成后处理")
        }
        return when {
            shortSideHeight >= 900 -> "1080P"
            shortSideHeight >= 600 -> "720P"
            else -> "480P"
        }
    }

    override fun supportsCameraFixed(model: String): Boolean = false

    override fun createTask(runtime: ResolvedProviderRuntime, plan: ShotPlan, callbackUrl: String?): CreateTaskResult {
        val key = runtime.key ?: return CreateTaskResult.failure(false, "供应商未配置")
        val origin = runtime.origin ?: return CreateTaskResult.failure(false, "供应商未配置")
        val media = buildList<Map<String, String>> {
            plan.images.forEach { add(mapOf("type" to it.role, "url" to DataUrlUtils.dataUriFromFile(it.path))) }
            plan.remoteVideoUrl?.let { add(mapOf("type" to "reference_video", "url" to it)) }
        }
        val input = linkedMapOf<String, Any>("prompt" to plan.prompt)
        if (media.isNotEmpty()) input["media"] = media

        val body = mapOf(
            "model" to runtime.model,
            "input" to input,
            "parameters" to mapOf(
                "reference_task_type" to plan.referenceTaskType,
                "resolution" to plan.resolution,
                "ratio" to plan.ratio,
                "duration" to plan.duration,
                "audio" to plan.generateAudio,
                "watermark" to false,
                "return_last_frame" to true,
            ),
        )
        return try {
            val res = httpClient.postJson(
                "$origin/api/v1/services/aigc/video-generation/video-synthesis",
                key,
                body,
                mapOf("X-DashScope-Async" to "enable"),
                Duration.ofSeconds(60),
            )
            when {
                res.status == 429 || res.status >= 500 ->
                    CreateTaskResult.failure(true, ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                res.status !in 200..299 ->
                    CreateTaskResult.failure(false, ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                res.json != null && res.json.hasNonNull("code") && res.json.path("output").path("task_id").asText("").isBlank() ->
                    CreateTaskResult.failure(false, ProviderHttpClient.scrubSecret(res.json.path("message").asText("调用失败"), key))
                else -> {
                    val taskId = res.json?.path("output")?.path("task_id")?.asText("").orEmpty()
                    if (taskId.isBlank()) CreateTaskResult.failure(false, "HappyWan 响应缺少 task_id")
                    else CreateTaskResult.success(taskId)
                }
            }
        } catch (ex: TransientUpstreamException) {
            CreateTaskResult.failure(true, ex.message ?: "请求超时")
        } catch (ex: Exception) {
            CreateTaskResult.failure(false, ProviderHttpClient.scrubSecret(ex.message, key))
        }
    }

    override fun pollTask(runtime: ResolvedProviderRuntime, taskId: String): RemoteTaskView {
        val key = runtime.key ?: return RemoteTaskView.failed("供应商未配置")
        val origin = runtime.origin ?: return RemoteTaskView.failed("供应商未配置")
        val url = "$origin/api/v1/tasks/${URLEncoder.encode(taskId, StandardCharsets.UTF_8)}"
        return try {
            val res = httpClient.getJson(url, key, Duration.ofSeconds(30))
            when {
                res.status == 429 || res.status >= 500 ->
                    RemoteTaskView.transientError(ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                res.status !in 200..299 ->
                    RemoteTaskView.failed(ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                else -> parsePayload(res.json)
            }
        } catch (ex: Exception) {
            RemoteTaskView.transientError(ProviderHttpClient.scrubSecret(ex.message, key))
        }
    }

    override fun parsePayload(payload: JsonNode?): RemoteTaskView {
        if (payload == null) return RemoteTaskView.ignored()
        if (payload.hasNonNull("code") && !payload.has("output")) {
            return RemoteTaskView.failed("HappyWan：${payload.path("message").asText(payload.path("code").asText())}")
        }
        val out = if (payload.has("output") && payload.get("output").isObject) payload.get("output") else payload
        return when (val status = out.path("task_status").asText("").trim().uppercase()) {
            "" -> RemoteTaskView.ignored()
            "PENDING", "RUNNING" -> RemoteTaskView.pending()
            "SUCCEEDED" -> {
                val url = out.path("video_url").asText("")
                if (url.isBlank()) RemoteTaskView.failed("HappyWan 返回成功但缺少 video_url")
                else RemoteTaskView.succeeded(url, out.path("last_frame_url").asText("").ifBlank { null })
            }
            else -> RemoteTaskView.failed("HappyWan：${out.path("message").asText(status)}")
        }
    }

    override fun extractTaskId(payload: JsonNode?): String? =
        payload?.path("output")?.path("task_id")?.asText("")
            ?.ifBlank { payload.path("task_id").asText("") }
            ?.ifBlank { null }
}

@Component
@Order(4)
class CustomGatewayAdapter(private val httpClient: ProviderHttpClient) : ProviderAdapter {

    override val id = "custom-gateway"
    override val label = "自定义视频网关（通用协议）"
    override val description = "通过标准 Bearer 鉴权接入自建聚合网关或第三方异步视频接口。"
    override val keyEnvName = "CUSTOM_VIDEO_API_KEY"
    override val defaultBaseUrl: String? = null
    override val mode = "poll"
    override val maxPromptLength = 8000

    override val capabilities = ProviderCapabilities(
        modalities = listOf("video"),
        models = listOf(
            ModelSpec("sora-2", "Sora 2（网关透传）", listOf(4, 20)),
            ModelSpec("veo-3", "Veo 3（网关透传）", listOf(4, 16)),
            ModelSpec("kling-v2", "Kling v2（网关透传）", listOf(5, 10)),
        ),
        defaultModel = "veo-3",
        resolutions = listOf("720p", "1080p"),
        ratios = listOf("16:9", "9:16", "1:1", "4:3", "3:4"),
        maxReferenceImages = 4,
        supportsNativeExtend = false,
        supportsFirstFrame = true,
        supportsReferenceAndFirstFrameTogether = false,
        supportsAudioGeneration = true,
        supportsWebhook = false,
        supportsCameraFixedParam = false,
        cameraPromptTokens = false,
        requiresWorkspaceOrigin = false,
    )

    override fun resolveOrigin(baseUrl: String?, workspaceId: String?, region: String?): String? =
        baseUrl?.takeIf { it.isNotBlank() }?.trim()?.trimEnd('/')

    override fun resolveDurationRange(model: String): IntRange = 4..20

    override fun resolveResolution(shortSideHeight: Int, degradations: MutableList<Degradation>): String {
        if (shortSideHeight > 1080) {
            degradations += Degradation("resolution", "resolution", "自定义网关最高请求 1080p，更高的交付规格由本地 ffmpeg 完成后处理")
        }
        return if (shortSideHeight >= 900) "1080p" else "720p"
    }

    override fun supportsCameraFixed(model: String): Boolean = false

    override fun createTask(runtime: ResolvedProviderRuntime, plan: ShotPlan, callbackUrl: String?): CreateTaskResult {
        val key = runtime.key ?: return CreateTaskResult.failure(false, "自定义视频网关未配置地址或密钥")
        val origin = runtime.origin ?: return CreateTaskResult.failure(false, "自定义视频网关未配置地址或密钥")
        val body = mapOf(
            "model" to runtime.model,
            "prompt" to plan.prompt,
            "duration" to plan.duration,
            "ratio" to plan.ratio,
            "resolution" to plan.resolution,
            "generate_audio" to plan.generateAudio,
            "images" to plan.images.map { mapOf("role" to it.role, "url" to DataUrlUtils.dataUriFromFile(it.path)) },
        )
        return try {
            val res = httpClient.postJson("$origin/v1/videos", key, body, timeout = Duration.ofSeconds(60))
            when {
                res.status == 429 || res.status >= 500 ->
                    CreateTaskResult.failure(true, ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                res.status !in 200..299 ->
                    CreateTaskResult.failure(false, ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                else -> {
                    val taskId = res.json?.path("id")?.asText("")?.ifBlank { res.json.path("task_id").asText("") }.orEmpty()
                    if (taskId.isBlank()) CreateTaskResult.failure(false, "自定义网关响应缺少任务编号")
                    else CreateTaskResult.success(taskId)
                }
            }
        } catch (ex: TransientUpstreamException) {
            CreateTaskResult.failure(true, ex.message ?: "请求超时")
        } catch (ex: Exception) {
            CreateTaskResult.failure(false, ProviderHttpClient.scrubSecret(ex.message, key))
        }
    }

    override fun pollTask(runtime: ResolvedProviderRuntime, taskId: String): RemoteTaskView {
        val key = runtime.key ?: return RemoteTaskView.failed("自定义视频网关未配置")
        val origin = runtime.origin ?: return RemoteTaskView.failed("自定义视频网关未配置")
        val url = "$origin/v1/videos/${URLEncoder.encode(taskId, StandardCharsets.UTF_8)}"
        return try {
            val res = httpClient.getJson(url, key, Duration.ofSeconds(30))
            when {
                res.status == 429 || res.status >= 500 ->
                    RemoteTaskView.transientError(ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                res.status !in 200..299 ->
                    RemoteTaskView.failed(ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
                else -> parsePayload(res.json)
            }
        } catch (ex: Exception) {
            RemoteTaskView.transientError(ProviderHttpClient.scrubSecret(ex.message, key))
        }
    }

    override fun parsePayload(payload: JsonNode?): RemoteTaskView {
        if (payload == null) return RemoteTaskView.ignored()
        return when (val status = payload.path("status").asText("").trim().lowercase()) {
            "" -> RemoteTaskView.ignored()
            "queued", "running", "in_progress", "pending" -> RemoteTaskView.pending()
            "succeeded", "completed" -> {
                val url = payload.path("video_url").asText("")
                    .ifBlank { payload.path("url").asText("") }
                    .ifBlank { payload.path("output").path("video_url").asText("") }
                if (url.isBlank()) RemoteTaskView.failed("自定义网关返回成功但缺少视频地址")
                else RemoteTaskView.succeeded(url, payload.path("last_frame_url").asText("").ifBlank { null })
            }
            else -> RemoteTaskView.failed("自定义网关：${payload.path("error").path("message").asText(status)}")
        }
    }

    override fun extractTaskId(payload: JsonNode?): String? =
        payload?.path("id")?.asText("")?.ifBlank { payload.path("task_id").asText("") }?.ifBlank { null }
}
