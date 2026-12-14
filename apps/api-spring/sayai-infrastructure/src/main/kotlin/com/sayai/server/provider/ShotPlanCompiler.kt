package com.sayai.server.provider

import com.sayai.server.common.DomainConstants
import com.sayai.server.domain.dto.CameraPath
import com.sayai.server.domain.dto.Degradation
import com.sayai.server.domain.dto.DeliverySpec
import com.sayai.server.domain.dto.SceneDef
import java.nio.file.Path
import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.roundToInt

object ShotPlanCompiler {

    private const val MAX_INLINE_IMAGE_BYTES = 6L * 1024L * 1024L
    private val SPEED_TEXT = mapOf("slow" to "缓慢", "medium" to "中速", "fast" to "较快")
    private val AMP_TEXT = mapOf("small" to "小幅度", "medium" to "中等幅度", "large" to "大幅度")

    data class PlanRequest(
        val adapter: ProviderAdapter,
        val model: String,
        val freePrompt: String,
        val shotPrompt: String,
        val directorScript: String,
        val shotNote: String,
        val voiceoverScript: String,
        val sceneText: String?,
        val styleText: String?,
        val camera: CameraPath?,
        val durationSec: Double,
        val delivery: DeliverySpec,
        val refs: List<RefImage>,
        val keyframePath: Path?,
        val continuation: ContinuationDecision?,
        val hasVoiceAudio: Boolean,
        val transport: String,
    )

    fun nearestRatio(width: Int, height: Int): String {
        if (width <= 0 || height <= 0) return "16:9"
        val target = width.toDouble() / height.toDouble()
        val options = listOf(
            "21:9" to 21.0 / 9.0,
            "16:9" to 16.0 / 9.0,
            "4:3" to 4.0 / 3.0,
            "1:1" to 1.0,
            "3:4" to 3.0 / 4.0,
            "9:16" to 9.0 / 16.0,
        )
        return options.minBy { (_, ratio) -> abs(ln(target) - ln(ratio)) }.first
    }

    fun decideContinuation(
        adapter: ProviderAdapter?,
        remoteVideoUrl: String?,
        hasLocalVideo: Boolean,
        ffmpegAvailable: Boolean,
    ): ContinuationDecision {
        val supportsNative = adapter?.capabilities?.supportsNativeExtend == true
        if (supportsNative && remoteVideoUrl != null && remoteVideoUrl.matches(Regex("(?i)^https?://.+"))) {
            return ContinuationDecision("native", remoteVideoUrl, null, adapter!!.nativeExtendReason)
        }
        if (!hasLocalVideo) {
            return ContinuationDecision("blocked", null, null, "上一段还没有本地成片，不能续作")
        }
        if (!ffmpegAvailable) {
            val msg = if (supportsNative) {
                "没有可拉取的上一段视频地址，且未找到 ffmpeg，无法抽取尾帧"
            } else {
                "${adapter?.label ?: "当前供应商"} 没有视频延长接口，且未找到 ffmpeg，无法抽取尾帧"
            }
            return ContinuationDecision("blocked", null, null, msg)
        }
        val reason = if (supportsNative) {
            "没有可拉取的上一段视频地址，已用 ffmpeg 抽取尾帧，作为下一镜的首帧"
        } else {
            "${adapter?.label ?: "当前供应商"} 没有视频延长接口，已用 ffmpeg 抽取上一段尾帧，作为下一镜的首帧"
        }
        return ContinuationDecision("tail_frame", null, null, reason)
    }

    fun compile(req: PlanRequest): ShotPlan {
        val adapter = req.adapter
        val degradations = mutableListOf<Degradation>()
        val lines = mutableListOf<String>()

        if (req.freePrompt.isNotBlank()) lines += req.freePrompt.trim()
        if (req.shotPrompt.isNotBlank()) lines += req.shotPrompt.trim()
        if (req.shotNote.isNotBlank()) lines += "分镜说明：${req.shotNote.trim()}"

        val director = clipText(req.directorScript, 2000, "director", "导播稿", degradations)
        if (director.isNotEmpty()) lines += "导播：$director"
        val voice = clipText(req.voiceoverScript, 800, "voiceover", "口播稿", degradations)
        if (voice.isNotEmpty()) lines += "口播：$voice"

        if (!req.sceneText.isNullOrBlank()) {
            lines += "场景：${req.sceneText}"
            degradations += Degradation("scene_to_prompt", "scene", "供应商没有场景或道具字段，已写入提示词")
        }
        if (!req.styleText.isNullOrBlank()) {
            lines += "风格：${req.styleText}"
            degradations += Degradation("style_to_prompt", "style", "供应商没有风格模板字段，已写入提示词")
        }

        var cameraFixed: Boolean? = null
        if (req.camera != null) {
            lines += "运镜：${buildCameraSentence(req.camera, adapter.capabilities.cameraPromptTokens)}"
            if (adapter.supportsCameraFixed(req.model) && req.camera.move == "static") {
                cameraFixed = true
                degradations += Degradation("camera_fixed", "camera", "固定镜头已传 camera_fixed=true")
            } else {
                degradations += Degradation("camera_to_prompt", "camera", "供应商没有这条运镜路径的独立参数，已写入提示词")
            }
        }

        val rawDur = if (req.durationSec.isFinite()) req.durationSec.roundToInt() else 5
        val range = adapter.resolveDurationRange(req.model)
        val duration = if (rawDur !in range) {
            val clamped = rawDur.coerceIn(range.first, range.last)
            degradations += Degradation(
                "duration_clamped",
                "duration",
                "时长 $rawDur 秒不在该供应商的 ${range.first}–${range.last} 秒内，已改为 $clamped",
            )
            clamped
        } else {
            rawDur
        }

        val shortSide = minOf(req.delivery.width, req.delivery.height)
        val resolution = adapter.resolveResolution(shortSide, degradations)
        var ratio = nearestRatio(req.delivery.width, req.delivery.height)

        val images = mutableListOf<PlannedImage>()
        val folded = mutableListOf<RefImage>()
        val cont = req.continuation

        when {
            cont?.mode == "native" -> {
                ratio = "adaptive"
                degradations += Degradation("ratio_adaptive", "ratio", "视频延长要求画幅 adaptive，未使用交付画幅")
                if (req.refs.isNotEmpty()) {
                    folded += req.refs
                    degradations += Degradation("ref_folded", "reference", "视频延长不能同时带参考图，参考图已改为提示词")
                }
                lines.add(0, adapter.nativeExtendPromptPrefix)
            }
            cont?.mode == "tail_frame" -> {
                ratio = "adaptive"
                degradations += Degradation("ratio_adaptive", "ratio", "首帧续作的画幅由供应商按首帧决定（adaptive），未使用交付画幅")
                val tailPath = cont.tailFramePath
                    ?: return ShotPlan(
                        prompt = req.shotPrompt,
                        duration = 5,
                        ratio = "16:9",
                        resolution = "720p",
                        generateAudio = false,
                        cameraFixed = null,
                        continuationMode = "tail_frame",
                        continuationReason = "尾帧文件没有生成",
                        remoteVideoUrl = null,
                        images = emptyList(),
                        referenceTaskType = "auto",
                        degradations = degradations,
                        blocking = "尾帧文件没有生成",
                    )
                images += PlannedImage("first_frame", tailPath, "上一段尾帧")
                if (!adapter.capabilities.supportsReferenceAndFirstFrameTogether && req.refs.isNotEmpty()) {
                    folded += req.refs
                    degradations += Degradation("ref_folded", "reference", "首帧和参考图不能同时传，参考图已改为提示词")
                }
                if (adapter.capabilities.supportsNativeExtend) {
                    degradations += Degradation("continuation_fallback", "continuation", cont.reason)
                }
                lines.add(0, "从给定的首帧接着拍，画面与上一段的结尾相接。")
            }
            req.keyframePath != null && adapter.capabilities.supportsFirstFrame -> {
                images += PlannedImage("first_frame", req.keyframePath, "分镜首帧定妆图")
                if (!adapter.capabilities.supportsReferenceAndFirstFrameTogether && req.refs.isNotEmpty()) {
                    folded += req.refs
                    degradations += Degradation("ref_folded", "reference", "已使用首帧定妆图驱动图生视频，其余资产说明已写入提示词")
                }
                lines.add(0, "严格以给定的首帧画面为起点展开动态镜头，保持人物造型、服装与画风高度一致。")
            }
            else -> {
                val cap = adapter.capabilities.maxReferenceImages
                val usable = mutableListOf<RefImage>()
                for (ref in req.refs) {
                    when {
                        ref.bytes < 0 -> {
                            degradations += Degradation("ref_missing", "reference", "参考图不在本地：${ref.label}")
                            folded += ref
                        }
                        ref.bytes > MAX_INLINE_IMAGE_BYTES -> {
                            degradations += Degradation("ref_too_large", "reference", "参考图超过 6MB，已把说明写入提示词：${ref.label}")
                            folded += ref
                        }
                        else -> usable += ref
                    }
                }
                usable.take(cap).forEach { images += PlannedImage("reference_image", it.path, it.label) }
                if (usable.size > cap) {
                    folded += usable.drop(cap)
                    degradations += Degradation("ref_truncated", "reference", "参考图超过 $cap 张，多出的已改为文字")
                }
            }
        }

        if (folded.isNotEmpty()) {
            val summary = folded.joinToString("；") { r ->
                if (r.description.isNotBlank()) "${r.label}，${r.description}" else r.label
            }
            lines += "参考素材：$summary"
        }

        val refImages = images.filter { it.role == "reference_image" }
        if (refImages.isNotEmpty()) {
            val tags = refImages.mapIndexed { idx, img -> "Image ${idx + 1}（${img.label}）" }.joinToString("，")
            lines += "请按这些参考图保持造型：$tags"
        }

        if (req.transport == "poll" && adapter.capabilities.supportsWebhook) {
            degradations += Degradation(
                "poll_instead_of_callback",
                "callback",
                "未配置可从公网访问的 SAYAI_PUBLIC_BASE，${adapter.label} 支持回调，这次改为轮询",
            )
        }

        var prompt = lines.filter { it.isNotBlank() }.joinToString("\n")
        if (prompt.isBlank()) {
            prompt = "一段连贯的电影画面"
            degradations += Degradation("empty_prompt", "prompt", "提示词是空的，已补了一句最短说明，否则供应商会直接拒绝")
        }
        if (prompt.length > adapter.maxPromptLength) {
            prompt = prompt.take(adapter.maxPromptLength)
            degradations += Degradation("prompt_clipped", "prompt", "提示词超过 ${adapter.maxPromptLength} 字，已截断")
        }

        val refTaskType = when {
            cont?.mode == "native" -> "extend"
            refImages.isNotEmpty() -> "reference"
            else -> "auto"
        }

        return ShotPlan(
            prompt = prompt,
            duration = duration,
            ratio = ratio,
            resolution = resolution,
            generateAudio = !req.hasVoiceAudio,
            cameraFixed = cameraFixed,
            continuationMode = cont?.mode ?: "none",
            continuationReason = cont?.reason,
            remoteVideoUrl = if (cont?.mode == "native") cont.remoteVideoUrl else null,
            images = images,
            referenceTaskType = refTaskType,
            degradations = degradations,
            blocking = null,
        )
    }

    fun formatSceneLine(scene: SceneDef?): String? {
        if (scene == null) return null
        val joined = listOf(scene.name, scene.timeOfDay, scene.lighting, scene.description)
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .joinToString("，")
        return joined.ifEmpty { null }
    }

    private fun clipText(raw: String, max: Int, field: String, label: String, degradations: MutableList<Degradation>): String {
        val trimmed = raw.trim()
        if (trimmed.length <= max) return trimmed
        degradations += Degradation("text_clipped", field, "${label}过长，写入提示词时保留前 $max 字")
        return trimmed.take(max)
    }

    private fun buildCameraSentence(camera: CameraPath, includeMinimaxToken: Boolean): String {
        val def = DomainConstants.CAMERA_MOVES.firstOrNull { it.id == camera.move }
        val base = def?.sentence ?: camera.move
        val token = if (includeMinimaxToken && def?.minimaxToken != null) " ${def.minimaxToken}" else ""
        return "${SPEED_TEXT[camera.speed].orEmpty()}${AMP_TEXT[camera.amplitude].orEmpty()}$base$token".trim()
    }
}
