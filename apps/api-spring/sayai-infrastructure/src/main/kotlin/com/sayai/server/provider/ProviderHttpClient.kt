package com.sayai.server.provider

import com.fasterxml.jackson.databind.JsonNode
import com.sayai.server.common.util.JsonUtils
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.net.http.HttpTimeoutException
import java.time.Duration
import org.springframework.stereotype.Component

@Component
class ProviderHttpClient {

    data class JsonHttpResult(val status: Int, val json: JsonNode?, val scrubbedText: String)
    class TransientUpstreamException(message: String) : RuntimeException(message)

    private val httpClient: HttpClient = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(15))
        .followRedirects(HttpClient.Redirect.NORMAL)
        .build()

    fun postJson(
        url: String,
        bearerKey: String,
        bodyPayload: Any,
        extraHeaders: Map<String, String>? = null,
        timeout: Duration,
    ): JsonHttpResult {
        val builder = HttpRequest.newBuilder(URI.create(url))
            .timeout(timeout)
            .header("Authorization", "Bearer $bearerKey")
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(JsonUtils.toJson(bodyPayload).orEmpty()))
        extraHeaders?.forEach { (k, v) -> builder.header(k, v) }
        return executeJson(builder.build(), bearerKey, timeout)
    }

    fun getJson(url: String, bearerKey: String, timeout: Duration): JsonHttpResult {
        val req = HttpRequest.newBuilder(URI.create(url))
            .timeout(timeout)
            .header("Authorization", "Bearer $bearerKey")
            .GET()
            .build()
        return executeJson(req, bearerKey, timeout)
    }

    fun downloadBinary(url: String, timeout: Duration): ByteArray {
        val req = HttpRequest.newBuilder(URI.create(url)).timeout(timeout).GET().build()
        try {
            val res = httpClient.send(req, HttpResponse.BodyHandlers.ofByteArray())
            if (res.statusCode() !in 200..299) {
                throw IllegalStateException("下载媒体文件失败（HTTP ${res.statusCode()}）")
            }
            return res.body()
        } catch (ex: InterruptedException) {
            Thread.currentThread().interrupt()
            throw IllegalStateException("下载媒体文件中断", ex)
        } catch (ex: IOException) {
            throw IllegalStateException("下载媒体文件失败：${ex.message}", ex)
        }
    }

    private fun executeJson(request: HttpRequest, secretToScrub: String?, timeout: Duration): JsonHttpResult {
        try {
            val res = httpClient.send(request, HttpResponse.BodyHandlers.ofString())
            val body = res.body().orEmpty()
            val parsed = if (body.isNotBlank()) runCatching { JsonUtils.mapper.readTree(body) }.getOrNull() else null
            return JsonHttpResult(res.statusCode(), parsed, scrubSecret(body, secretToScrub))
        } catch (_: HttpTimeoutException) {
            throw TransientUpstreamException("上游接口请求超时（超过 ${timeout.toSeconds()} 秒未返回）")
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            throw TransientUpstreamException("请求上游接口时线程中断")
        } catch (ex: IOException) {
            throw TransientUpstreamException(scrubSecret(ex.message ?: "网络请求失败", secretToScrub))
        }
    }

    companion object {
        fun extractErrorMessage(json: JsonNode?, fallbackText: String?, status: Int, secret: String?): String {
            val candidate = when {
                json == null -> null
                json.hasNonNull("error") -> {
                    val err = json.get("error")
                    if (err.hasNonNull("message")) err.get("message").asText() else err.toString()
                }
                json.hasNonNull("message") -> json.get("message").asText()
                json.path("base_resp").hasNonNull("status_msg") -> json.path("base_resp").get("status_msg").asText()
                else -> null
            }
            val finalMsg = candidate?.takeIf { it.isNotBlank() }
                ?: fallbackText?.takeIf { it.isNotBlank() }
                ?: "HTTP $status"
            return scrubSecret(finalMsg, secret)
        }

        fun scrubSecret(text: String?, secret: String?): String {
            if (text == null) return ""
            val sanitized = if (secret != null && secret.length > 4) text.replace(secret, "[redacted]") else text
            return sanitized.take(800)
        }
    }
}
