package com.sayai.server.common.util

import com.fasterxml.jackson.core.type.TypeReference
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.registerKotlinModule
import com.sayai.server.config.SayAiProperties
import java.net.URLDecoder
import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.springframework.stereotype.Component

object IdUtils {
    private val ID_REGEX = Regex("^[A-Za-z0-9_-]{8,80}$")

    fun newId(): String = UUID.randomUUID().toString()

    fun isValidId(value: String?): Boolean = value != null && ID_REGEX.matches(value)

    fun trimToMax(value: String?, maxLength: Int): String {
        if (value == null) return ""
        return if (value.length <= maxLength) value else value.substring(0, maxLength)
    }
}

object JsonUtils {
    // 注册 Kotlin 模块以支持 data class 非空构造参数与默认属性值的序列化映射
    val mapper: ObjectMapper = ObjectMapper()
        .registerKotlinModule()
        .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false)

    fun toJson(value: Any?): String? {
        if (value == null) return null
        return mapper.writeValueAsString(value)
    }

    fun <T> fromJson(raw: String?, clazz: Class<out T & Any>, fallback: T): T {
        if (raw.isNullOrBlank()) return fallback
        return try {
            mapper.readValue(raw, clazz) ?: fallback
        } catch (_: Exception) {
            fallback
        }
    }

    fun <T> fromJson(raw: String?, typeRef: TypeReference<out T & Any>, fallback: T): T {
        if (raw.isNullOrBlank()) return fallback
        return try {
            mapper.readValue(raw, typeRef) ?: fallback
        } catch (_: Exception) {
            fallback
        }
    }
}

object DataUrlUtils {
    private val DATA_URL_REGEX = Regex("^data:([^;,]+)?(;base64)?,(.*)$", setOf(RegexOption.DOT_MATCHES_ALL))

    data class DecodedData(val mime: String, val bytes: ByteArray)

    fun decode(input: String?): DecodedData? {
        if (input == null) return null
        val match = DATA_URL_REGEX.matchEntire(input.trim()) ?: return null
        val mime = match.groupValues[1].ifBlank { "application/octet-stream" }.lowercase()
        val isBase64 = match.groupValues[2].isNotEmpty()
        val payload = match.groupValues[3]
        return try {
            val bytes = if (isBase64) {
                Base64.getDecoder().decode(payload.replace(Regex("\\s+"), ""))
            } else {
                URLDecoder.decode(payload, StandardCharsets.UTF_8).toByteArray(StandardCharsets.UTF_8)
            }
            if (bytes.isEmpty()) null else DecodedData(mime, bytes)
        } catch (_: Exception) {
            null
        }
    }

    fun extForMime(mime: String?): String {
        val lower = mime?.lowercase() ?: return ".bin"
        return when {
            "png" in lower -> ".png"
            "jpeg" in lower || "jpg" in lower -> ".jpg"
            "webp" in lower -> ".webp"
            "gif" in lower -> ".gif"
            "wav" in lower -> ".wav"
            "mpeg" in lower || "mp3" in lower -> ".mp3"
            "mp4" in lower || "m4a" in lower -> ".m4a"
            "aac" in lower -> ".aac"
            "webm" in lower -> ".webm"
            "ogg" in lower -> ".ogg"
            else -> ".bin"
        }
    }

    fun dataUriFromFile(file: Path): String {
        val name = file.fileName.toString().lowercase()
        val mime = when {
            name.endsWith(".jpg") || name.endsWith(".jpeg") -> "image/jpeg"
            name.endsWith(".webp") -> "image/webp"
            name.endsWith(".gif") -> "image/gif"
            else -> "image/png"
        }
        val bytes = Files.readAllBytes(file)
        return "data:$mime;base64,${Base64.getEncoder().encodeToString(bytes)}"
    }
}

@Component
class CredentialCryptoService(properties: SayAiProperties) {

    private val keySpec: SecretKeySpec = SecretKeySpec(
        MessageDigest.getInstance("SHA-256")
            .digest(properties.security.credentialSecret.toByteArray(StandardCharsets.UTF_8)),
        "AES",
    )
    private val secureRandom = SecureRandom()

    fun encrypt(plaintext: String?): String? {
        if (plaintext.isNullOrBlank()) return null
        val iv = ByteArray(IV_BYTES).also { secureRandom.nextBytes(it) }
        val cipher = Cipher.getInstance(ALGORITHM)
        cipher.init(Cipher.ENCRYPT_MODE, keySpec, GCMParameterSpec(TAG_BITS, iv))
        val encrypted = cipher.doFinal(plaintext.toByteArray(StandardCharsets.UTF_8))
        val combined = ByteBuffer.allocate(iv.size + encrypted.size)
            .put(iv)
            .put(encrypted)
            .array()
        return Base64.getEncoder().encodeToString(combined)
    }

    fun decrypt(ciphertext: String?): String? {
        if (ciphertext.isNullOrBlank()) return null
        return try {
            val combined = Base64.getDecoder().decode(ciphertext)
            if (combined.size <= IV_BYTES) return null
            val iv = combined.copyOfRange(0, IV_BYTES)
            val payload = combined.copyOfRange(IV_BYTES, combined.size)
            val cipher = Cipher.getInstance(ALGORITHM)
            cipher.init(Cipher.DECRYPT_MODE, keySpec, GCMParameterSpec(TAG_BITS, iv))
            String(cipher.doFinal(payload), StandardCharsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    companion object {
        private const val ALGORITHM = "AES/GCM/NoPadding"
        private const val IV_BYTES = 12
        private const val TAG_BITS = 128

        fun maskApiKey(key: String?): String {
            if (key.isNullOrBlank()) return ""
            if (key.length <= 8) return "••••"
            return "${key.take(4)}••••${key.takeLast(4)}"
        }
    }
}
