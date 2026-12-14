package com.sayai.server.provider.multimodal

import com.fasterxml.jackson.databind.JsonNode
import com.sayai.server.common.DomainConstants
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.provider.ProviderHttpClient
import com.sayai.server.provider.ResolvedProviderRuntime
import java.time.Duration
import java.util.Base64
import java.util.HexFormat
import org.springframework.stereotype.Component

@Component
class MiniMaxMultimodalClient(private val httpClient: ProviderHttpClient) {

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
                return BinaryResult(false, message = ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
            }
            if (res.json != null && res.json.path("base_resp").path("status_code").asInt(0) != 0) {
                return BinaryResult(false, message = ProviderHttpClient.scrubSecret(res.json.path("base_resp").path("status_msg").asText("图像生成失败"), key))
            }
            val b64Arr = res.json?.path("data")?.path("image_base64")
            if (b64Arr != null && b64Arr.isArray && !b64Arr.isEmpty) {
                return BinaryResult(true, "image/jpeg", Base64.getDecoder().decode(b64Arr.get(0).asText()), model)
            }
            val urlArr = res.json?.path("data")?.path("image_urls")
            if (urlArr != null && urlArr.isArray && !urlArr.isEmpty) {
                return BinaryResult(true, "image/jpeg", httpClient.downloadBinary(urlArr.get(0).asText(), Duration.ofSeconds(60)), model)
            }
            BinaryResult(false, message = "MiniMax 图像接口未返回图片数据")
        } catch (ex: Exception) {
            BinaryResult(false, message = ProviderHttpClient.scrubSecret(ex.message, key))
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
                return BinaryResult(false, message = ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key))
            }
            if (res.json != null && res.json.path("base_resp").path("status_code").asInt(0) != 0) {
                return BinaryResult(false, message = ProviderHttpClient.scrubSecret(res.json.path("base_resp").path("status_msg").asText("语音合成失败"), key))
            }
            val hex = res.json?.path("data")?.path("audio")?.asText("").orEmpty()
            if (hex.isBlank()) return BinaryResult(false, message = "MiniMax 语音接口未返回音频数据")
            val audioBytes = HexFormat.of().parseHex(hex)
            if (audioBytes.size < 64) BinaryResult(false, message = "生成的音频数据为空或损坏")
            else BinaryResult(true, "audio/mpeg", audioBytes, model)
        } catch (ex: Exception) {
            BinaryResult(false, message = ProviderHttpClient.scrubSecret(ex.message, key))
        }
    }

    fun breakdownScript(runtime: ResolvedProviderRuntime, script: String, stylePrompt: String?): BreakdownResult {
        val key = runtime.key ?: return BreakdownResult(false, message = "MiniMax 尚未配置密钥或接口地址")
        val origin = runtime.origin ?: return BreakdownResult(false, message = "MiniMax 尚未配置密钥或接口地址")
        val cleanScript = script.trim()
        if (cleanScript.isEmpty()) return BreakdownResult(false, message = "请先输入剧本或故事内容")

        val systemPrompt = "你是漫剧分镜导演。请将剧本拆解为紧凑合法 JSON（仅输出 JSON 对象，包含 characters、scenes、props、shots 四个数组）。" +
            "shots 每项含 title, prompt, durationSec(4-6), motionMode(video或ken_burns), cameraMove, cameraSpeed, cameraAmplitude, characters, sceneName, props, dialogueSpeaker, dialogueEmotion, dialogue。"
        val prefix = stylePrompt?.trim()?.takeIf { it.isNotEmpty() }?.let { "剧目全局画风：$it\n\n" }.orEmpty()
        val userContent = "${prefix}请拆解以下分集剧本（3至12镜）：\n${cleanScript.take(12000)}"

        var lastErr = "剧本拆镜请求失败"
        for (model in listOf("MiniMax-M3.1-Flash", "MiniMax-M3", "MiniMax-M1")) {
            val body = mapOf(
                "model" to model,
                "messages" to listOf(
                    mapOf("role" to "system", "content" to systemPrompt),
                    mapOf("role" to "user", "content" to userContent),
                ),
                "temperature" to 0.3,
                "max_tokens" to 16384,
            )
            try {
                val res = httpClient.postJson("$origin/v1/text/chatcompletion_v2", key, body, timeout = Duration.ofSeconds(180))
                if (res.status !in 200..299) {
                    lastErr = ProviderHttpClient.extractErrorMessage(res.json, res.scrubbedText, res.status, key)
                    continue
                }
                if (res.json != null && res.json.path("base_resp").path("status_code").asInt(0) != 0) {
                    lastErr = ProviderHttpClient.scrubSecret(res.json.path("base_resp").path("status_msg").asText("请求失败"), key)
                    continue
                }
                val content = res.json?.path("choices")?.path(0)?.path("message")?.path("content")?.asText("").orEmpty()
                parseBreakdownResponse(content, model)?.let { return it }
                lastErr = "模型（$model）返回的分镜结构无法解析，请稍后重试"
            } catch (ex: Exception) {
                return BreakdownResult(false, message = ProviderHttpClient.scrubSecret(ex.message, key))
            }
        }
        return BreakdownResult(false, message = lastErr)
    }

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

        private val SUPPORTED_RATIOS = setOf("16:9", "9:16", "1:1", "4:3", "3:4", "21:9")
        private val VALID_EMOTIONS = setOf("neutral", "happy", "sad", "angry", "fearful", "surprised")
        private val THINK_BLOCK = Regex("<think>.*?</think>", setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE))
        private val CODE_FENCE = Regex("```(?:json)?\\s*(.*?)\\s*```", setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE))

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

        private fun readStringArray(arr: JsonNode?): List<String> =
            if (arr != null && arr.isArray) arr.mapNotNull { it.asText("").trim().ifEmpty { null } } else emptyList()
    }
}
