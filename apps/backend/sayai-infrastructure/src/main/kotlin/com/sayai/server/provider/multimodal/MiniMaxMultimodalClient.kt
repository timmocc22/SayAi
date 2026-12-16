package com.sayai.server.provider.multimodal

import com.fasterxml.jackson.databind.JsonNode
import com.sayai.server.common.DomainConstants
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.provider.ProviderHttpClient
import com.sayai.server.provider.ResolvedProviderRuntime
import java.time.Duration
import java.util.Base64
import java.util.HexFormat
import org.slf4j.LoggerFactory
import org.springframework.core.env.Environment
import org.springframework.stereotype.Component

@Component
class MiniMaxMultimodalClient(
    private val httpClient: ProviderHttpClient,
    private val environment: Environment,
) {
    private val log = LoggerFactory.getLogger(MiniMaxMultimodalClient::class.java)

    private data class OpenAiTextEndpoint(
        val label: String,
        val url: String,
        val key: String,
        val model: String,
    )

    data class VoicePreset(val id: String, val label: String, val style: String)
    data class BinaryResult(val ok: Boolean, val mime: String? = null, val data: ByteArray? = null, val model: String? = null, val message: String? = null)
    data class ParsedCharacter(val name: String, val description: String, val voiceId: String, val voiceSuggestion: String, val voiceSpeed: Double)
    data class ParsedScene(val name: String, val description: String, val timeOfDay: String, val lighting: String, val ambience: String)
    data class ParsedProp(val name: String, val description: String)
    data class ParsedShot(
        val title: String,
        val prompt: String,
        val durationSec: Int,
        val motionMode: String,
        val cameraMove: String?,
        val cameraSpeed: String,
        val cameraAmplitude: String,
        val characters: List<String>,
        val sceneName: String?,
        val props: List<String>,
        val dialogue: String,
        val dialogueSpeaker: String,
        val dialogueEmotion: String,
        val sketchSvg: String = "",
    )
    data class BreakdownResult(
        val ok: Boolean,
        val model: String? = null,
        val message: String? = null,
        val characters: List<ParsedCharacter> = emptyList(),
        val scenes: List<ParsedScene> = emptyList(),
        val props: List<ParsedProp> = emptyList(),
        val shots: List<ParsedShot> = emptyList(),
    )
    data class DirectorChatMessage(val role: String, val content: String)
    data class DirectorPlan(
        val title: String,
        val characters: List<ParsedCharacter> = emptyList(),
        val scenes: List<ParsedScene> = emptyList(),
        val props: List<ParsedProp> = emptyList(),
        val shots: List<ParsedShot> = emptyList(),
    )
    data class DirectorChatResult(
        val ok: Boolean,
        val reply: String = "",
        val plan: DirectorPlan? = null,
        val model: String? = null,
        val message: String? = null,
    )

    fun generateImage(
        runtime: ResolvedProviderRuntime,
        prompt: String,
        aspectRatio: String,
        subjectRefDataUrl: String?,
    ): BinaryResult {
        val key = runtime.key ?: return BinaryResult(false, message = "MiniMax 尚未配置密钥或接口地址")
        val origin = runtime.origin ?: return BinaryResult(false, message = "MiniMax 尚未配置密钥或接口地址")
        val model = "image-01"
        val body = linkedMapOf<String, Any>(
            "model" to model,
            "prompt" to prompt.take(1500),
            "aspect_ratio" to if (aspectRatio in SUPPORTED_RATIOS) aspectRatio else "16:9",
            "response_format" to "base64",
            "n" to 1,
            "prompt_optimizer" to false,
        )
        if (!subjectRefDataUrl.isNullOrBlank()) {
            body["subject_reference"] = listOf(mapOf("type" to "character", "image_file" to subjectRefDataUrl))
        }

        return try {
            val res = httpClient.postJson("$origin/v1/image_generation", key, body, timeout = Duration.ofSeconds(90))
            if (res.status !in 200..299) {
                val raw = ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key)
                return BinaryResult(false, message = formatFriendlyError(raw, "MiniMax 图像服务"))
            }
            val statusCode = res.json?.path("base_resp")?.path("status_code")?.asInt(0) ?: 0
            if (statusCode != 0) {
                val raw = ProviderHttpClient.scrubSecret(res.json?.path("base_resp")?.path("status_msg")?.asText("图像生成失败"), key)
                return BinaryResult(false, message = formatFriendlyError(raw, "MiniMax 图像服务", statusCode))
            }
            val b64Arr = res.json?.path("data")?.path("image_base64")
            if (b64Arr != null && b64Arr.isArray && !b64Arr.isEmpty) {
                return BinaryResult(true, "image/jpeg", Base64.getDecoder().decode(b64Arr.get(0).asText()), model)
            }
            val urlArr = res.json?.path("data")?.path("image_urls")
            if (urlArr != null && urlArr.isArray && !urlArr.isEmpty) {
                return BinaryResult(true, "image/jpeg", httpClient.downloadBinary(urlArr.get(0).asText(), Duration.ofSeconds(60)), model)
            }
            BinaryResult(false, message = "图片生成未返回有效内容，请稍后重试")
        } catch (ex: Exception) {
            BinaryResult(false, message = formatFriendlyError(ProviderHttpClient.scrubSecret(ex.message, key), "MiniMax 图像服务"))
        }
    }

    fun synthesizeSpeech(
        runtime: ResolvedProviderRuntime,
        text: String,
        voiceId: String,
        speed: Double,
        emotion: String,
    ): BinaryResult {
        val key = runtime.key ?: return BinaryResult(false, message = "MiniMax 尚未配置密钥或接口地址")
        val origin = runtime.origin ?: return BinaryResult(false, message = "MiniMax 尚未配置密钥或接口地址")
        val cleanText = text.trim().take(5000)
        if (cleanText.isEmpty()) return BinaryResult(false, message = "请输入需要合成的台词文本")

        val model = "speech-02-turbo"
        val voiceSetting = linkedMapOf<String, Any>(
            "voice_id" to voiceId.ifBlank { "female-yujie" },
            "speed" to speed.coerceIn(0.5, 2.0),
            "vol" to 1,
            "pitch" to 0,
        )
        if (emotion.isNotBlank() && emotion != "neutral") {
            voiceSetting["emotion"] = emotion
        }

        val body = mapOf(
            "model" to model,
            "text" to cleanText,
            "stream" to false,
            "output_format" to "hex",
            "voice_setting" to voiceSetting,
            "audio_setting" to mapOf("sample_rate" to 32000, "bitrate" to 128000, "format" to "mp3", "channel" to 1),
        )
        return try {
            val res = httpClient.postJson("$origin/v1/t2a_v2", key, body, timeout = Duration.ofSeconds(60))
            if (res.status !in 200..299) {
                val raw = ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key)
                return BinaryResult(false, message = formatFriendlyError(raw, "MiniMax 语音服务"))
            }
            val statusCode = res.json?.path("base_resp")?.path("status_code")?.asInt(0) ?: 0
            if (statusCode != 0) {
                val raw = ProviderHttpClient.scrubSecret(res.json?.path("base_resp")?.path("status_msg")?.asText("语音合成失败"), key)
                return BinaryResult(false, message = formatFriendlyError(raw, "MiniMax 语音服务", statusCode))
            }
            val hex = res.json?.path("data")?.path("audio")?.asText("").orEmpty()
            if (hex.isBlank()) return BinaryResult(false, message = "语音合成未返回音频内容，请稍后重试")
            val audioBytes = HexFormat.of().parseHex(hex)
            if (audioBytes.size < 64) BinaryResult(false, message = "生成的音频文件异常，请稍后重试")
            else BinaryResult(true, "audio/mpeg", audioBytes, model)
        } catch (ex: Exception) {
            BinaryResult(false, message = formatFriendlyError(ProviderHttpClient.scrubSecret(ex.message, key), "MiniMax 语音服务"))
        }
    }

    fun breakdownScript(runtime: ResolvedProviderRuntime, script: String, stylePrompt: String?): BreakdownResult {
        val cleanScript = script.trim()
        if (cleanScript.isEmpty()) return BreakdownResult(false, message = "请先输入剧本或故事内容")

        val systemPrompt = "你是漫剧分镜导演。请将剧本拆解为紧凑合法 JSON（仅输出 JSON 对象，包含 characters、scenes、props、shots 四个数组）。" +
            "shots 每项含 title, prompt, durationSec(4-6), motionMode(video或ken_burns), cameraMove, cameraSpeed, cameraAmplitude, characters, sceneName, props, dialogueSpeaker, dialogueEmotion, dialogue。"
        val prefix = stylePrompt?.trim()?.takeIf { it.isNotEmpty() }?.let { "剧目全局画风：$it\n\n" }.orEmpty()
        val userContent = "${prefix}请拆解以下分集剧本（3至12镜）：\n${cleanScript.take(12000)}"
        val messages = listOf(
            mapOf("role" to "system", "content" to systemPrompt),
            mapOf("role" to "user", "content" to userContent),
        )

        return executeTextCompletion(
            runtime = runtime,
            messages = messages,
            temperature = 0.3,
            defaultError = "剧本拆镜暂时没有成功，请稍后再试",
            parser = { content, model -> parseBreakdownResponse(content, model) },
            onFailure = { msg -> BreakdownResult(false, message = msg) },
        )
    }

    fun chatDirectorPlan(
        runtime: ResolvedProviderRuntime,
        message: String,
        stylePrompt: String?,
        sourceScript: String?,
        history: List<DirectorChatMessage>,
        currentPlanJson: String?,
    ): DirectorChatResult {
        val cleanMessage = message.trim()
        if (cleanMessage.isEmpty()) return DirectorChatResult(false, message = "请输入故事内容或调整意见")

        val fallbackTitle = (sourceScript?.trim()?.ifEmpty { null } ?: cleanMessage)
            .split(Regex("[\n。！？!?]"))
            .firstOrNull()
            ?.trim()
            ?.take(18)
            ?.ifEmpty { null }
            ?: "新剧目"

        val voiceList = VOICE_PRESETS.joinToString("、") { "${it.id}（${it.label}）" }
        val systemPrompt = buildString {
            appendLine("你是 SayAi 的专业漫剧与短片分镜导演 Agent。用户会先给你一段故事创意或分场剧本，你先输出完整的角色、场景、道具与可拍分镜方案；随后用户可能会通过多轮对话要求修改（增删镜头、调整景别/运镜/时长/情绪/台词/画风/2.5D与AI视频模式、增改角色场景等）。")
            appendLine("你必须严格只返回合法的 JSON 对象（不要输出 Markdown 代码块标记，不要输出 JSON 以外的文字），结构必须包含：")
            appendLine("""{"reply":"2到4句简洁中文导演说明（首轮概述拆镜思路；后续轮次说明本次按要求改了哪些内容）","title":"18字以内剧名或分集标题","characters":[{"name":"","description":"","voiceId":"","voiceSuggestion":"","voiceSpeed":1.0}],"scenes":[{"name":"","description":"","timeOfDay":"","lighting":"","ambience":""}],"props":[{"name":"","description":""}],"shots":[{"title":"","prompt":"适合AI视频与首帧生成的中文画面提示词，包含景别、动作、构图、光影与氛围","durationSec":5,"motionMode":"video或ken_burns","cameraMove":"static|push|pull|pan_left|pan_right|tilt_up|tilt_down|truck_left|truck_right|orbit","cameraSpeed":"slow|medium|fast","cameraAmplitude":"small|medium|large","characters":[""],"sceneName":"","props":[""],"dialogueSpeaker":"","dialogueEmotion":"neutral|happy|sad|angry|fearful|surprised","dialogue":"","sketchSvg":"<svg viewBox='0 0 320 180'>...</svg>"}]}""")
            appendLine("可选预设 voiceId：$voiceList。")
            appendLine("要求：1. 每次都返回修改后的完整方案（包含完整 characters、scenes、props、shots），未要求改动的部分保持原样不要丢失；2. 镜头一般 3-12 镜，单镜时长优先 4-5 秒（除非用户另有要求）；3. 空镜/静物/弱动态镜头填 ken_burns，大幅动作或明显表情变化填 video；4. 每个分镜都必须生成对应的 sketchSvg 手绘分镜构图草图：严格使用 viewBox='0 0 320 180'，所有属性必须用单引号（不要出现双引号以免破坏 JSON），用 8 到 18 个简洁几何图形（path/rect/circle/ellipse/line/polygon）画出该镜头的真实景别构图（前景/人物剪影姿态/背景建筑地平线/光束雨雪或核心道具），线条用炭笔色 #1e293b，阴影灰阶用 #94a3b8/#cbd5e1，高光点缀可用 #f59e0b 或 #38bdf8；5. 内部思考极度简短，直接输出紧凑合法 JSON。")
        }

        val recentHistory = history
            .filter { (it.role == "user" || it.role == "assistant") && it.content.isNotBlank() }
            .takeLast(10)
            .map { mapOf("role" to it.role, "content" to it.content.trim().take(1600)) }

        val userTurn = buildList {
            stylePrompt?.trim()?.takeIf { it.isNotEmpty() }?.let { add("剧目全局画风：$it") }
            if (!currentPlanJson.isNullOrBlank()) {
                sourceScript?.trim()?.takeIf { it.isNotEmpty() }?.let { add("原始故事/剧本参考：\n${it.take(4000)}") }
                add("当前分镜方案 JSON：\n${currentPlanJson.take(36000)}")
                add("请按以下调整意见修改上述方案（被调整镜头的 sketchSvg 同步重绘，未改动镜头保持原样），并在 reply 中简要说明调整了哪些内容，直接输出完整紧凑 JSON：\n${cleanMessage.take(4000)}")
            } else {
                add("请拆解以下故事/剧本为可拍分镜方案并为每镜绘制 sketchSvg 构图手稿（直接输出完整紧凑 JSON，思考过程尽量简短，单镜画面提示词保持在 100 字以内）：\n${cleanMessage.take(12000)}")
            }
        }.joinToString("\n\n")

        val messages = buildList {
            add(mapOf("role" to "system", "content" to systemPrompt))
            addAll(recentHistory)
            add(mapOf("role" to "user", "content" to userTurn))
        }

        return executeTextCompletion(
            runtime = runtime,
            messages = messages,
            temperature = 0.35,
            defaultError = "分镜方案生成失败，请稍后重试",
            parser = { content, model -> parseDirectorPlanResponse(content, model, fallbackTitle) },
            onFailure = { msg -> DirectorChatResult(false, message = msg) },
        )
    }

    private fun <T> executeTextCompletion(
        runtime: ResolvedProviderRuntime,
        messages: List<Map<String, String>>,
        temperature: Double,
        defaultError: String,
        parser: (content: String, model: String) -> T?,
        onFailure: (String) -> T,
    ): T {
        val openAiFallbacks = resolveOpenAiTextEndpoints()
        val hasMiniMax = !runtime.key.isNullOrBlank() && !runtime.origin.isNullOrBlank()
        if (!hasMiniMax && openAiFallbacks.isEmpty()) {
            return onFailure("还没有配置可用的 AI 文案模型密钥，请先在右上角「设置」中配置后再试")
        }

        var lastFriendlyError: String? = null

        if (hasMiniMax) {
            val key = runtime.key!!
            val origin = runtime.origin!!
            for (model in MINIMAX_TEXT_MODELS) {
                val body = mapOf(
                    "model" to model,
                    "messages" to messages,
                    "temperature" to temperature,
                    "max_tokens" to 16384,
                )
                try {
                    val res = httpClient.postJson("$origin/v1/text/chatcompletion_v2", key, body, timeout = Duration.ofSeconds(180))
                    if (res.status !in 200..299) {
                        val raw = ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key)
                        lastFriendlyError = formatFriendlyError(raw, "MiniMax")
                        log.warn("MiniMax 文本模型 {} 调用失败: HTTP {} - {}", model, res.status, raw)
                        if (isModelUnavailable(raw)) continue else break
                    }
                    val statusCode = res.json?.path("base_resp")?.path("status_code")?.asInt(0) ?: 0
                    if (statusCode != 0) {
                        val raw = ProviderHttpClient.scrubSecret(res.json?.path("base_resp")?.path("status_msg")?.asText("请求失败"), key)
                        lastFriendlyError = formatFriendlyError(raw, "MiniMax", statusCode)
                        log.warn("MiniMax 文本模型 {} 返回错误码 {}: {}", model, statusCode, raw)
                        if (isModelUnavailable(raw, statusCode)) continue else break
                    }
                    val content = res.json?.path("choices")?.path(0)?.path("message")?.path("content")?.asText("").orEmpty()
                    parser(content, model)?.let { return it }
                    lastFriendlyError = "模型返回的分镜格式不完整，请重新尝试一次"
                    break
                } catch (ex: Exception) {
                    val raw = ProviderHttpClient.scrubSecret(ex.message, key)
                    lastFriendlyError = formatFriendlyError(raw, "MiniMax")
                    log.warn("MiniMax 文本模型 {} 请求异常: {}", model, raw)
                    break
                }
            }
        }

        for (endpoint in openAiFallbacks) {
            val body = linkedMapOf<String, Any>(
                "model" to endpoint.model,
                "messages" to messages,
                "temperature" to temperature,
                "max_tokens" to 8192,
                "response_format" to mapOf("type" to "json_object"),
            )
            try {
                val res = httpClient.postJson(endpoint.url, endpoint.key, body, timeout = Duration.ofSeconds(120))
                if (res.status !in 200..299) {
                    val raw = ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, endpoint.key)
                    log.warn("{} 文本模型 {} 调用失败: HTTP {} - {}", endpoint.label, endpoint.model, res.status, raw)
                    if (lastFriendlyError == null) {
                        lastFriendlyError = formatFriendlyError(raw, endpoint.label)
                    }
                    continue
                }
                val content = res.json?.path("choices")?.path(0)?.path("message")?.path("content")?.asText("").orEmpty()
                parser(content, endpoint.model)?.let { return it }
                log.warn("{} 文本模型 {} 返回内容无法解析为分镜方案", endpoint.label, endpoint.model)
                if (lastFriendlyError == null) {
                    lastFriendlyError = "模型返回的分镜格式不完整，请重新尝试一次"
                }
            } catch (ex: Exception) {
                val raw = ProviderHttpClient.scrubSecret(ex.message, endpoint.key)
                log.warn("{} 文本模型 {} 请求异常: {}", endpoint.label, endpoint.model, raw)
                if (lastFriendlyError == null) {
                    lastFriendlyError = formatFriendlyError(raw, endpoint.label)
                }
            }
        }

        return onFailure(lastFriendlyError ?: defaultError)
    }

    private fun resolveOpenAiTextEndpoints(): List<OpenAiTextEndpoint> {
        val endpoints = mutableListOf<OpenAiTextEndpoint>()

        val dsKey = envTrim("DEEPSEEK_API_KEY")
        if (!dsKey.isNullOrBlank()) {
            val dsBase = (envTrim("DEEPSEEK_BASE_URL") ?: "https://api.deepseek.com").trimEnd('/')
            val dsUrl = if (dsBase.endsWith("/v1", ignoreCase = true)) "$dsBase/chat/completions" else "$dsBase/v1/chat/completions"
            val dsModel = envTrim("DEEPSEEK_MODEL") ?: "deepseek-chat"
            endpoints += OpenAiTextEndpoint("DeepSeek", dsUrl, dsKey, dsModel)
        }

        val hwKey = envTrim("HAPPYWAN_API_KEY")
        val hwBase = envTrim("HAPPYWAN_BASE_URL")?.trimEnd('/')
        if (!hwKey.isNullOrBlank() && !hwBase.isNullOrBlank() && hwBase.contains("compatible-mode", ignoreCase = true)) {
            val qwenModel = envTrim("QWEN_TEXT_MODEL") ?: "qwen-plus"
            endpoints += OpenAiTextEndpoint("通义千问", "$hwBase/chat/completions", hwKey, qwenModel)
        }

        return endpoints
    }

    private fun envTrim(key: String): String? =
        (environment.getProperty(key) ?: System.getenv(key))?.trim()?.ifEmpty { null }

    companion object {
        val VOICE_PRESETS = listOf(
            VoicePreset("male-qn-qingse", "青涩青年男声", "少年/男主"),
            VoicePreset("male-qn-jingying", "沉稳精英男声", "成熟/反派"),
            VoicePreset("male-qn-badao", "低沉霸道男声", "强气场/武侠"),
            VoicePreset("female-shaonv", "清甜少女音", "少女/女主"),
            VoicePreset("female-yujie", "冷静御姐音", "高冷/悬疑女主"),
            VoicePreset("female-chengshu", "温柔成熟女声", "旁白/知性"),
            VoicePreset("presenter_male", "悬疑解说男旁白", "旁白/叙事"),
            VoicePreset("presenter_female", "故事感女旁白", "旁白/情感"),
        )

        private val MINIMAX_TEXT_MODELS = listOf("MiniMax-M3.1-Flash", "MiniMax-M3", "MiniMax-M1")
        private val SUPPORTED_RATIOS = setOf("16:9", "9:16", "1:1", "4:3", "3:4", "21:9")
        private val VALID_EMOTIONS = setOf("neutral", "happy", "sad", "angry", "fearful", "surprised")
        private val THINK_BLOCK = Regex("<think>.*?</think>", setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE))
        private val CODE_FENCE = Regex("```(?:json)?\\s*(.*?)\\s*```", setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE))
        private val CHINESE_CHAR = Regex("[\\u4e00-\\u9fa5]")

        fun isModelUnavailable(rawMessage: String?, statusCode: Int = 0): Boolean {
            if (statusCode == 2069) return true
            val text = rawMessage.orEmpty()
            return Regex("no longer available|model.*not found|invalid model|unsupported model|not exist", RegexOption.IGNORE_CASE)
                .containsMatchIn(text)
        }

        fun formatFriendlyError(rawMessage: String?, providerLabel: String = "AI 服务", statusCode: Int = 0): String {
            val raw = rawMessage?.trim().orEmpty()
            val lower = raw.lowercase()
            return when {
                statusCode == 1008 || lower.contains("insufficient balance") || lower.contains("quota") || lower.contains("arrears") || lower.contains("余额不足") ->
                    "${providerLabel}账号余额或额度不足，请充值后再试，或切换其他可用模型"
                statusCode == 1004 || lower.contains("invalid api key") || lower.contains("invalid_api_key") || lower.contains("authentication") || lower.contains("unauthorized") || lower.contains("http 401") ->
                    "${providerLabel}密钥无效或已过期，请在右上角「设置」中重新检查配置"
                statusCode == 1002 || lower.contains("rate limit") || lower.contains("too many requests") || lower.contains("http 429") ->
                    "当前请求过于频繁，请稍等几秒后再试"
                isModelUnavailable(raw, statusCode) ->
                    "当前所选 AI 模型暂不可用，请稍后重试或切换其他模型"
                statusCode == 1026 || statusCode == 1027 || lower.contains("sensitive") || lower.contains("content_filter") || lower.contains("inappropriate") ->
                    "输入内容触发了模型安全限制，请调整措辞后再试"
                lower.contains("timeout") || lower.contains("timed out") || raw.contains("超时") ->
                    "AI 生成等待时间过长已超时，建议精简内容或减少分镜数后重试"
                lower.contains("connection refused") || lower.contains("unknownhost") || lower.contains("connect") || lower.contains("ssl") || lower.contains("eof") || lower.contains("reset") ->
                    "无法连接到 AI 服务，请检查当前网络或代理设置后重试"
                CHINESE_CHAR.containsMatchIn(raw) && !lower.contains("exception") && !lower.contains("http ") && raw.length <= 120 ->
                    raw
                else ->
                    "${providerLabel}暂时返回异常，请稍后再试"
            }
        }

        fun parseBreakdownResponse(rawText: String?, model: String): BreakdownResult? {
            if (rawText.isNullOrBlank()) return null
            var cleaned = THINK_BLOCK.replace(rawText, "").trim()
            CODE_FENCE.find(cleaned)?.groupValues?.getOrNull(1)?.takeIf { "{" in it }?.let { cleaned = it.trim() }
            val start = cleaned.indexOf('{')
            val end = cleaned.lastIndexOf('}')
            if (start < 0 || end <= start) return null
            val candidate = cleaned.substring(start, end + 1).replace(Regex(",\\s*([}\\]])"), "$1")

            return runCatching {
                val root = JsonUtils.mapper.readTree(candidate)
                val rawShots = if (root.has("shots")) root.get("shots") else root.path("storyboard")
                if (!rawShots.isArray || rawShots.isEmpty) return null

                val shots = rawShots.mapIndexedNotNull { idx, s ->
                    val prompt = listOf("prompt", "visualPrompt", "visual_prompt", "description")
                        .firstNotNullOfOrNull { f -> s.path(f).asText("").trim().ifEmpty { null } }
                        ?: return@mapIndexedNotNull null
                    val title = s.path("title").asText("").trim().ifEmpty { "分镜 ${idx + 1}" }.take(60)
                    val dur = s.path("durationSec").asInt(s.path("duration_sec").asInt(5)).coerceIn(2, 15)
                    val moveRaw = s.path("cameraMove").asText(s.path("camera_move").asText("")).trim()
                    val move = moveRaw.takeIf { m -> DomainConstants.CAMERA_MOVES.any { it.id == m } }
                    val speed = s.path("cameraSpeed").asText("medium").trim().takeIf { it in DomainConstants.CAMERA_SPEEDS } ?: "medium"
                    val amp = s.path("cameraAmplitude").asText("medium").trim().takeIf { it in DomainConstants.CAMERA_AMPLITUDES } ?: "medium"
                    val motionRaw = s.path("motionMode").asText("video").trim().lowercase()
                    val motionMode = if (motionRaw == "ken_burns" || motionRaw == "static") "ken_burns" else "video"
                    val emotion = s.path("dialogueEmotion").asText("neutral").trim().lowercase()
                        .takeIf { it in VALID_EMOTIONS } ?: "neutral"

                    ParsedShot(
                        title = title,
                        prompt = prompt.take(2000),
                        durationSec = dur,
                        motionMode = motionMode,
                        cameraMove = move,
                        cameraSpeed = speed,
                        cameraAmplitude = amp,
                        characters = readStringArray(s.get("characters")),
                        sceneName = s.path("sceneName").asText("").trim().ifEmpty { null },
                        props = readStringArray(s.get("props")),
                        dialogue = s.path("dialogue").asText("").trim(),
                        dialogueSpeaker = s.path("dialogueSpeaker").asText("").trim(),
                        dialogueEmotion = emotion,
                        sketchSvg = s.path("sketchSvg").asText(s.path("sketch_svg").asText("")).trim().take(6000),
                    )
                }.take(30)
                if (shots.isEmpty()) return null

                val chars = root.path("characters").takeIf { it.isArray }?.mapNotNull { c ->
                    val name = c.path("name").asText("").trim().ifEmpty { return@mapNotNull null }
                    val vid = c.path("voiceId").asText("female-yujie").trim()
                    ParsedCharacter(
                        name = name,
                        description = c.path("description").asText("").trim(),
                        voiceId = if (VOICE_PRESETS.any { it.id == vid }) vid else "female-yujie",
                        voiceSuggestion = c.path("voiceSuggestion").asText("").trim(),
                        voiceSpeed = c.path("voiceSpeed").asDouble(1.0).coerceIn(0.7, 1.5),
                    )
                }?.take(12).orEmpty()

                val scenes = root.path("scenes").takeIf { it.isArray }?.mapNotNull { sc ->
                    val name = sc.path("name").asText("").trim().ifEmpty { return@mapNotNull null }
                    ParsedScene(
                        name = name,
                        description = sc.path("description").asText("").trim(),
                        timeOfDay = sc.path("timeOfDay").asText("").trim(),
                        lighting = sc.path("lighting").asText("").trim(),
                        ambience = sc.path("ambience").asText("").trim(),
                    )
                }?.take(12).orEmpty()

                val props = root.path("props").takeIf { it.isArray }?.mapNotNull { p ->
                    val name = p.path("name").asText("").trim().ifEmpty { return@mapNotNull null }
                    ParsedProp(name, p.path("description").asText("").trim())
                }?.take(16).orEmpty()

                BreakdownResult(true, model, null, chars, scenes, props, shots)
            }.getOrNull()
        }

        fun parseDirectorPlanResponse(rawText: String?, model: String, fallbackTitle: String = "新剧目"): DirectorChatResult? {
            val breakdown = parseBreakdownResponse(rawText, model) ?: return null
            if (rawText.isNullOrBlank()) return null
            var cleaned = THINK_BLOCK.replace(rawText, "").trim()
            CODE_FENCE.find(cleaned)?.groupValues?.getOrNull(1)?.takeIf { "{" in it }?.let { cleaned = it.trim() }
            val start = cleaned.indexOf('{')
            val end = cleaned.lastIndexOf('}')
            val root = if (start >= 0 && end > start) {
                val candidate = cleaned.substring(start, end + 1).replace(Regex(",\\s*([}\\]])"), "$1")
                runCatching { JsonUtils.mapper.readTree(candidate) }.getOrNull()
            } else {
                null
            }
            val title = root?.path("title")?.asText("")?.trim()?.ifEmpty { null }?.take(40)
                ?: fallbackTitle.trim().take(40).ifEmpty { "新剧目" }
            val totalSec = breakdown.shots.sumOf { it.durationSec }
            val defaultReply = "已规划 ${breakdown.shots.size} 个分镜（约 ${totalSec}s）、${breakdown.characters.size} 个角色与 ${breakdown.scenes.size} 个场景。你可以继续提出调整意见，确认无误后点击「生成分镜」。"
            val reply = root?.path("reply")?.asText("")?.trim()?.ifEmpty { null }?.take(1200) ?: defaultReply
            return DirectorChatResult(
                ok = true,
                reply = reply,
                plan = DirectorPlan(
                    title = title,
                    characters = breakdown.characters,
                    scenes = breakdown.scenes,
                    props = breakdown.props,
                    shots = breakdown.shots,
                ),
                model = model,
            )
        }

        private fun readStringArray(arr: JsonNode?): List<String> =
            if (arr != null && arr.isArray) arr.mapNotNull { it.asText("").trim().ifEmpty { null } } else emptyList()
    }
}
