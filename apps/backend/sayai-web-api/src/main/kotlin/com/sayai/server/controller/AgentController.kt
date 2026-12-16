package com.sayai.server.controller

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.sayai.server.common.context.WorkspaceContextHolder
import com.sayai.server.common.exception.ApiException
import com.sayai.server.config.SayAiProperties
import jakarta.servlet.http.HttpServletRequest
import java.net.ConnectException
import java.net.URI
import java.net.URLEncoder
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.net.http.HttpTimeoutException
import java.nio.charset.StandardCharsets
import java.time.Duration
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/agent")
class AgentController(
    private val properties: SayAiProperties,
    private val objectMapper: ObjectMapper,
) {
    private val httpClient: HttpClient = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(5))
        .build()

    @GetMapping("/health")
    fun health(request: HttpServletRequest): JsonNode =
        forward(method = "GET", path = "/agent-api/health", body = null, request = request)

    @PostMapping("/chat")
    fun chat(
        @RequestBody body: Map<String, Any?>,
        request: HttpServletRequest,
    ): JsonNode =
        forward(method = "POST", path = "/agent-api/chat", body = body, request = request)

    @PostMapping("/confirm")
    fun confirm(
        @RequestBody body: Map<String, Any?>,
        request: HttpServletRequest,
    ): JsonNode =
        forward(method = "POST", path = "/agent-api/confirm", body = body, request = request)

    @DeleteMapping("/sessions/{sessionId}")
    fun resetSession(
        @PathVariable("sessionId") sessionId: String,
        request: HttpServletRequest,
    ): JsonNode {
        val encoded = URLEncoder.encode(sessionId.trim(), StandardCharsets.UTF_8)
        return forward(method = "DELETE", path = "/agent-api/sessions/$encoded", body = null, request = request)
    }

    private fun forward(
        method: String,
        path: String,
        body: Map<String, Any?>?,
        request: HttpServletRequest,
    ): JsonNode {
        val baseUrl = properties.agent.baseUrl.trim().trimEnd('/')
        val timeout = Duration.ofSeconds(properties.agent.timeoutSeconds.coerceAtLeast(10))
        val targetUri = URI.create("$baseUrl$path")

        val builder = HttpRequest.newBuilder(targetUri)
            .timeout(timeout)
            .header("Accept", "application/json")

        // 透传已通过 Spring 安全过滤器校验的身份令牌与工作空间标识，供 Python 工具回查主后端
        val authHeader = request.getHeader("Authorization")?.trim().orEmpty()
        if (authHeader.isNotEmpty()) {
            builder.header("Authorization", authHeader)
        }
        val workspaceId = runCatching { WorkspaceContextHolder.currentWorkspaceId() }.getOrNull()
        if (!workspaceId.isNullOrBlank()) {
            builder.header("X-Workspace-Id", workspaceId)
        }

        if (body != null) {
            val payload = objectMapper.writeValueAsString(body)
            builder.header("Content-Type", "application/json")
            builder.method(method, HttpRequest.BodyPublishers.ofString(payload, StandardCharsets.UTF_8))
        } else {
            builder.method(method, HttpRequest.BodyPublishers.noBody())
        }

        val response = try {
            httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8))
        } catch (_: HttpTimeoutException) {
            throw ApiException(HttpStatus.GATEWAY_TIMEOUT, "制片助理响应超时，请稍后重试")
        } catch (ex: ConnectException) {
            throw ApiException(
                HttpStatus.BAD_GATEWAY,
                "制片助理服务未启动或无法连接（$baseUrl），请先启动 Python Agent 服务",
            )
        } catch (ex: Exception) {
            val rootMessage = ex.cause?.message ?: ex.message.orEmpty()
            if (rootMessage.contains("Connection refused", ignoreCase = true)) {
                throw ApiException(
                    HttpStatus.BAD_GATEWAY,
                    "制片助理服务未启动或无法连接（$baseUrl），请先启动 Python Agent 服务",
                )
            }
            throw ApiException(HttpStatus.BAD_GATEWAY, "调用制片助理服务失败，请稍后重试")
        }

        val rawBody = response.body().orEmpty().trim()
        val parsed = if (rawBody.isNotEmpty()) {
            runCatching { objectMapper.readTree(rawBody) }.getOrNull()
        } else {
            null
        }

        if (response.statusCode() !in 200..299) {
            val detail = parsed?.path("detail")?.asText()?.takeIf { it.isNotBlank() }
                ?: parsed?.path("error")?.asText()?.takeIf { it.isNotBlank() }
                ?: "制片助理服务返回异常状态（${response.statusCode()}）"
            val status = HttpStatus.resolve(response.statusCode()) ?: HttpStatus.BAD_GATEWAY
            throw ApiException(status, detail)
        }

        return parsed ?: objectMapper.createObjectNode()
    }
}
