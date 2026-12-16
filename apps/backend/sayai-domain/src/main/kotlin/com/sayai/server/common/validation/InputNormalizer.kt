package com.sayai.server.common.validation

import com.sayai.server.common.DomainConstants
import com.sayai.server.common.util.IdUtils
import com.sayai.server.domain.dto.*
import kotlin.math.roundToInt

object InputNormalizer {

    fun asString(value: Any?, maxLen: Int): String =
        (value as? String)?.let { IdUtils.trimToMax(it, maxLen) } ?: ""

    fun asDouble(value: Any?, fallback: Double): Double = when (value) {
        is Number -> value.toDouble().takeIf { it.isFinite() } ?: fallback
        is String -> value.trim().toDoubleOrNull()?.takeIf { it.isFinite() } ?: fallback
        else -> fallback
    }

    fun asCamera(value: Any?): CameraPath? {
        val map = value as? Map<*, *> ?: return null
        val move = asString(map["move"], 40)
        if (DomainConstants.CAMERA_MOVES.none { it.id == move }) return null
        val rawSpeed = asString(map["speed"], 20)
        val speed = if (rawSpeed == "slow" || rawSpeed == "fast") rawSpeed else "medium"
        val rawAmp = asString(map["amplitude"], 20)
        val amp = if (rawAmp == "small" || rawAmp == "large") rawAmp else "medium"
        return CameraPath(move, speed, amp)
    }

    fun asDelivery(value: Any?): DeliverySpec {
        val map = value as? Map<*, *> ?: return DeliverySpec.defaults()
        val width = DomainConstants.evenDim(toIntOrNull(map["width"]), DomainConstants.DEFAULT_WIDTH)
        val height = DomainConstants.evenDim(toIntOrNull(map["height"]), DomainConstants.DEFAULT_HEIGHT)
        val fps = toIntOrNull(map["fps"])?.coerceIn(1, 120) ?: DomainConstants.DEFAULT_FPS
        return DeliverySpec(width, height, fps)
    }

    fun asVoiceProfile(value: Any?): VoiceProfile? {
        val map = value as? Map<*, *> ?: return null
        val voiceId = asString(map["voiceId"], 120).trim()
        val label = asString(map["label"], 80).trim()
        if (voiceId.isEmpty() && label.isEmpty()) return null
        val provider = asString(map["provider"], 60).trim().ifEmpty { "default" }
        val speed = asDouble(map["speed"], 1.0).coerceIn(0.5, 2.0)
        return VoiceProfile(provider, voiceId.ifEmpty { label }, label.ifEmpty { voiceId }, speed)
    }

    fun asSceneMeta(value: Any?): SceneMeta? {
        val map = value as? Map<*, *> ?: return null
        val timeOfDay = asString(map["timeOfDay"], 80).trim()
        val lighting = asString(map["lighting"], 200).trim()
        val ambience = asString(map["ambience"], 200).trim()
        if (timeOfDay.isEmpty() && lighting.isEmpty() && ambience.isEmpty()) return null
        return SceneMeta(timeOfDay, lighting, ambience)
    }

    fun asShotAssetRefs(value: Any?, fallbackAssetIds: List<String>): List<ShotAssetRef> {
        if (value is List<*>) {
            val refs = value.take(40).mapNotNull { item ->
                val row = item as? Map<*, *> ?: return@mapNotNull null
                val assetId = asString(row["assetId"], 80)
                if (!IdUtils.isValidId(assetId)) return@mapNotNull null
                val variantRaw = asString(row["variantId"], 80)
                ShotAssetRef(assetId, variantRaw.takeIf { IdUtils.isValidId(it) })
            }
            if (refs.isNotEmpty()) return refs
        }
        return fallbackAssetIds.filter { IdUtils.isValidId(it) }.map { ShotAssetRef(it, null) }
    }

    fun asScenes(value: Any?): List<SceneDef> {
        val list = value as? List<*> ?: return emptyList()
        return list.take(80).map { item ->
            val row = item as? Map<*, *> ?: emptyMap<Any?, Any?>()
            val idRaw = asString(row["id"], 80)
            SceneDef(
                id = idRaw.takeIf { IdUtils.isValidId(it) } ?: IdUtils.newId(),
                name = asString(row["name"], 80),
                description = asString(row["description"], 4000),
                timeOfDay = asString(row["timeOfDay"], 80),
                lighting = asString(row["lighting"], 200),
            )
        }
    }

    fun asTimeline(value: Any?): TimelineConfig {
        val map = value as? Map<*, *> ?: return TimelineConfig.empty()
        val clips = (map["clips"] as? List<*>).orEmpty().take(200).mapNotNull { item ->
            val row = item as? Map<*, *> ?: return@mapNotNull null
            val shotId = asString(row["shotId"], 80)
            if (!IdUtils.isValidId(shotId)) return@mapNotNull null
            val idRaw = asString(row["id"], 80)
            val genRaw = asString(row["generationId"], 80)
            val trimStart = asDouble(row["trimStartSec"], 0.0).coerceIn(0.0, 3600.0)
            val trimEnd = row["trimEndSec"]?.let { asDouble(it, -1.0) }
                ?.takeIf { it > 0.0 }
                ?.coerceAtMost(3600.0)
            TimelineVideoClip(
                id = idRaw.takeIf { IdUtils.isValidId(it) } ?: IdUtils.newId(),
                shotId = shotId,
                generationId = genRaw.takeIf { IdUtils.isValidId(it) },
                trimStartSec = trimStart,
                trimEndSec = trimEnd,
                volume = asDouble(row["volume"], 1.0).coerceIn(0.0, 2.0),
                muted = row["muted"] == true,
                transition = if (row["transition"] == "fade") "fade" else "cut",
            )
        }

        val audioClips = (map["audioClips"] as? List<*>).orEmpty().take(50).mapNotNull { item ->
            val row = item as? Map<*, *> ?: return@mapNotNull null
            val audioId = asString(row["audioId"], 80)
            if (!IdUtils.isValidId(audioId)) return@mapNotNull null
            val idRaw = asString(row["id"], 80)
            TimelineAudioClip(
                id = idRaw.takeIf { IdUtils.isValidId(it) } ?: IdUtils.newId(),
                audioId = audioId,
                track = if (row["track"] == "bgm") "bgm" else "voiceover",
                startSec = asDouble(row["startSec"], 0.0).coerceIn(0.0, 3600.0),
                volume = asDouble(row["volume"], 1.0).coerceIn(0.0, 2.0),
                muted = row["muted"] == true,
            )
        }
        return TimelineConfig(clips, audioClips)
    }

    fun asDraft(body: Map<String, Any?>?): DraftInput {
        val row = body.orEmpty()
        val name = asString(row["name"], 80).ifBlank { "未命名分集" }
        val timeline = row["timeline"]?.let { asTimeline(it) }
        val rawShots = (row["shots"] as? List<*>).orEmpty().take(200)
        val shots = rawShots.mapIndexedNotNull { index, item ->
            val shotRow = item as? Map<*, *> ?: return@mapIndexedNotNull null
            val id = asString(shotRow["id"], 80)
            if (!IdUtils.isValidId(id)) return@mapIndexedNotNull null
            val title = asString(shotRow["title"], 80).ifBlank { "分镜 ${index + 1}" }
            val duration = asDouble(shotRow["durationSec"], 5.0).coerceIn(1.0, 60.0)
            val sceneIdRaw = asString(shotRow["sceneId"], 80)
            val assetIds = (shotRow["assetIds"] as? List<*>).orEmpty()
                .map { asString(it, 80) }
                .filter { IdUtils.isValidId(it) }
            val assetRefs = asShotAssetRefs(shotRow["assetRefs"], assetIds)
            val mergedIds = (assetIds + assetRefs.map { it.assetId }).distinct()
            val motionMode = if (shotRow["motionMode"] == "ken_burns") "ken_burns" else "video"
            DraftShot(
                id = id,
                title = title,
                prompt = asString(shotRow["prompt"], 8000),
                note = asString(shotRow["note"], 4000),
                durationSec = duration,
                camera = asCamera(shotRow["camera"]),
                sceneId = sceneIdRaw.takeIf { IdUtils.isValidId(it) },
                assetIds = mergedIds,
                assetRefs = assetRefs,
                motionMode = motionMode,
                orderIndex = index,
            )
        }

        return DraftInput(
            name = name,
            freePrompt = asString(row["freePrompt"], 8000),
            directorScript = asString(row["directorScript"], 20000),
            voiceoverScript = asString(row["voiceoverScript"], 20000),
            scenes = asScenes(row["scenes"]),
            camera = asCamera(row["camera"]),
            delivery = asDelivery(row["delivery"]),
            timeline = timeline,
            shots = shots,
        )
    }

    private fun toIntOrNull(value: Any?): Int? = when (value) {
        is Number -> value.toDouble().roundToInt()
        is String -> value.trim().toDoubleOrNull()?.roundToInt()
        else -> null
    }
}
