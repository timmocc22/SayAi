package com.sayai.server.config

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper
import com.sayai.server.common.DomainConstants
import com.sayai.server.common.context.UserPrincipal
import com.sayai.server.common.context.WorkspaceContext
import com.sayai.server.common.context.WorkspaceContextHolder
import com.sayai.server.common.context.WorkspaceRole
import com.sayai.server.common.exception.ApiException
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.domain.entity.WorkspaceMemberEntity
import com.sayai.server.domain.mapper.UserMapper
import com.sayai.server.domain.mapper.WorkspaceMemberMapper
import com.sayai.server.event.StudioEvent
import com.sayai.server.event.StudioEventListener
import com.sayai.server.security.JwtTokenProvider
import io.swagger.v3.oas.models.Components
import io.swagger.v3.oas.models.OpenAPI
import io.swagger.v3.oas.models.info.Info
import io.swagger.v3.oas.models.security.SecurityRequirement
import io.swagger.v3.oas.models.security.SecurityScheme
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import java.util.concurrent.CopyOnWriteArrayList
import org.slf4j.LoggerFactory
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.config.Customizer
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity
import org.springframework.security.config.http.SessionCreationPolicy
import org.springframework.security.core.authority.SimpleGrantedAuthority
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.web.SecurityFilterChain
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter
import org.springframework.stereotype.Component
import org.springframework.web.bind.MethodArgumentNotValidException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.cors.CorsConfiguration
import org.springframework.web.cors.CorsConfigurationSource
import org.springframework.web.cors.UrlBasedCorsConfigurationSource
import org.springframework.web.filter.OncePerRequestFilter
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter

@Configuration
class OpenApiConfig {
    @Bean
    fun sayAiOpenApi(): OpenAPI {
        val schemeName = "bearerAuth"
        return OpenAPI()
            .info(
                Info()
                    .title("SayAi 多用户视频工作室 API（Kotlin 版）")
                    .version("1.0.0")
                    .description("基于 Kotlin、Spring Boot 3、PostgreSQL、Redis 与多租户工作空间隔离的企业级服务端接口"),
            )
            .addSecurityItem(SecurityRequirement().addList(schemeName))
            .components(
                Components().addSecuritySchemes(
                    schemeName,
                    SecurityScheme()
                        .name(schemeName)
                        .type(SecurityScheme.Type.HTTP)
                        .scheme("bearer")
                        .bearerFormat("JWT"),
                ),
            )
    }
}

@RestControllerAdvice
class GlobalExceptionHandler {

    private val log = LoggerFactory.getLogger(GlobalExceptionHandler::class.java)

    @ExceptionHandler(ApiException::class)
    fun handleApiException(ex: ApiException): ResponseEntity<Map<String, Any>> =
        ResponseEntity.status(ex.status).body(mapOf("error" to ex.message))

    @ExceptionHandler(MethodArgumentNotValidException::class)
    fun handleValidation(ex: MethodArgumentNotValidException): ResponseEntity<Map<String, Any>> {
        val message = ex.bindingResult.fieldError?.defaultMessage ?: "请求参数格式不正确"
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(mapOf("error" to message))
    }

    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun handleUnreadable(ex: HttpMessageNotReadableException): ResponseEntity<Map<String, Any>> =
        ResponseEntity.status(HttpStatus.BAD_REQUEST).body(mapOf("error" to "请求体 JSON 格式无法解析"))

    @ExceptionHandler(Exception::class)
    fun handleUnexpected(ex: Exception): ResponseEntity<Map<String, Any>> {
        log.error("请求处理发生未捕获异常", ex)
        val raw = ex.message?.trim().orEmpty()
        val hasChinese = Regex("[\\u4e00-\\u9fa5]").containsMatchIn(raw)
        val looksTechnical = Regex("Exception|Error|SQL|Jdbc|NullPointer|java\\.|kotlin\\.|org\\.", RegexOption.IGNORE_CASE).containsMatchIn(raw)
        val message = if (hasChinese && !looksTechnical && raw.length <= 120) raw else "服务处理时遇到异常，请稍后重试"
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(mapOf("error" to message))
    }
}

@Component
class SseEmitterRegistry : StudioEventListener {

    private data class SubscribedEmitter(val workspaceId: String?, val emitter: SseEmitter)

    private val subscribers = CopyOnWriteArrayList<SubscribedEmitter>()

    fun register(workspaceId: String?): SseEmitter {
        val emitter = SseEmitter(0L)
        val entry = SubscribedEmitter(workspaceId, emitter)
        subscribers += entry

        val cleanup = Runnable { subscribers.remove(entry) }
        emitter.onCompletion(cleanup)
        emitter.onTimeout(cleanup)
        emitter.onError { cleanup.run() }

        try {
            emitter.send(
                SseEmitter.event()
                    .data(JsonUtils.toJson(StudioEvent.connected().toWirePayload()).orEmpty(), MediaType.TEXT_PLAIN),
            )
        } catch (_: Exception) {
            cleanup.run()
        }
        return emitter
    }

    override fun onStudioEvent(event: StudioEvent) {
        val payload = JsonUtils.toJson(event.toWirePayload()).orEmpty()
        for (sub in subscribers) {
            if (event.workspaceId != null && sub.workspaceId != null && event.workspaceId != sub.workspaceId) {
                continue
            }
            try {
                sub.emitter.send(SseEmitter.event().data(payload, MediaType.TEXT_PLAIN))
            } catch (_: Exception) {
                subscribers.remove(sub)
            }
        }
    }

    @Scheduled(fixedRate = 20000)
    fun sendHeartbeats() {
        for (sub in subscribers) {
            try {
                sub.emitter.send(SseEmitter.event().comment("ping"))
            } catch (_: Exception) {
                subscribers.remove(sub)
            }
        }
    }
}

@Component
class JwtAuthenticationFilter(
    private val jwtTokenProvider: JwtTokenProvider,
    private val properties: SayAiProperties,
    private val userMapper: UserMapper,
    private val memberMapper: WorkspaceMemberMapper,
) : OncePerRequestFilter() {

    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        try {
            val path = request.requestURI
            if (isPublicPath(path)) {
                filterChain.doFilter(request, response)
                return
            }

            val token = resolveToken(request)
            if (token != null) {
                val tokenUser = try {
                    jwtTokenProvider.parseToken(token)
                } catch (_: Exception) {
                    writeJsonError(response, HttpServletResponse.SC_UNAUTHORIZED, "访问令牌无效或已过期")
                    return
                }

                val dbUser = userMapper.selectById(tokenUser.userId)
                if (dbUser == null || !dbUser.status.equals("ACTIVE", ignoreCase = true)) {
                    writeJsonError(response, HttpServletResponse.SC_UNAUTHORIZED, "当前用户不存在或已被停用")
                    return
                }

                val principal = UserPrincipal(
                    userId = dbUser.id.orEmpty(),
                    email = dbUser.email.orEmpty(),
                    username = dbUser.username.orEmpty(),
                    defaultWorkspaceId = dbUser.defaultWorkspaceId,
                )
                val requestedWs = resolveRequestedWorkspaceId(request, principal.defaultWorkspaceId)
                val membership = memberMapper.selectOne(
                    QueryWrapper<WorkspaceMemberEntity>()
                        .eq("workspace_id", requestedWs)
                        .eq("user_id", principal.userId),
                )
                if (membership == null) {
                    writeJsonError(response, HttpServletResponse.SC_FORBIDDEN, "无权访问目标工作空间")
                    return
                }

                val role = WorkspaceRole.fromString(membership.role)
                WorkspaceContextHolder.set(WorkspaceContext(requestedWs, role, principal, anonymousFallback = false))
                SecurityContextHolder.getContext().authentication = UsernamePasswordAuthenticationToken(
                    principal,
                    null,
                    listOf(SimpleGrantedAuthority("ROLE_${role.name}")),
                )
                filterChain.doFilter(request, response)
                return
            }

            if (requiresExplicitUserAuth(path)) {
                writeJsonError(response, HttpServletResponse.SC_UNAUTHORIZED, "请先登录账号并携带 Bearer 访问令牌")
                return
            }

            if (properties.security.allowAnonymousDefaultWorkspace) {
                WorkspaceContextHolder.set(
                    WorkspaceContext(DomainConstants.DEFAULT_WORKSPACE_ID, WorkspaceRole.OWNER, null, anonymousFallback = true),
                )
                SecurityContextHolder.getContext().authentication = UsernamePasswordAuthenticationToken(
                    "anonymous-default-workspace",
                    null,
                    listOf(SimpleGrantedAuthority("ROLE_OWNER")),
                )
                filterChain.doFilter(request, response)
                return
            }

            writeJsonError(response, HttpServletResponse.SC_UNAUTHORIZED, "未登录，请携带有效的 Bearer 访问令牌")
        } finally {
            // 请求结束清理线程局部变量，避免容器复用工作线程时发生跨租户上下文残留
            WorkspaceContextHolder.clear()
            SecurityContextHolder.clearContext()
        }
    }

    private fun isPublicPath(path: String): Boolean =
        path.startsWith("/api/auth/login") ||
            path.startsWith("/api/auth/register") ||
            path.startsWith("/api/callbacks/") ||
            path.startsWith("/files/") ||
            path.startsWith("/swagger-ui") ||
            path.startsWith("/v3/api-docs") ||
            path.startsWith("/actuator")

    private fun requiresExplicitUserAuth(path: String): Boolean =
        path == "/api/auth/me" || path.startsWith("/api/workspaces")

    private fun resolveToken(request: HttpServletRequest): String? {
        val header = request.getHeader("Authorization")
        if (header != null && header.startsWith("Bearer ")) {
            val token = header.substring(7).trim()
            if (token.isNotEmpty()) return token
        }
        return request.getParameter("token")?.trim()?.ifEmpty { null }
    }

    private fun resolveRequestedWorkspaceId(request: HttpServletRequest, fallback: String?): String =
        request.getHeader("X-Workspace-Id")?.trim()?.takeIf { it.isNotEmpty() }
            ?: request.getParameter("workspaceId")?.trim()?.takeIf { it.isNotEmpty() }
            ?: fallback?.takeIf { it.isNotBlank() }
            ?: DomainConstants.DEFAULT_WORKSPACE_ID

    private fun writeJsonError(response: HttpServletResponse, status: Int, message: String) {
        response.status = status
        response.characterEncoding = "UTF-8"
        response.contentType = MediaType.APPLICATION_JSON_VALUE
        response.writer.write(JsonUtils.toJson(mapOf("error" to message)).orEmpty())
    }
}

@Configuration
@EnableWebSecurity
class SecurityConfig {

    @Bean
    fun securityFilterChain(http: HttpSecurity, jwtAuthenticationFilter: JwtAuthenticationFilter): SecurityFilterChain {
        http
            .cors(Customizer.withDefaults())
            .csrf { it.disable() }
            .sessionManagement { it.sessionCreationPolicy(SessionCreationPolicy.STATELESS) }
            .authorizeHttpRequests { auth ->
                auth.requestMatchers(
                    "/api/auth/register",
                    "/api/auth/login",
                    "/api/callbacks/**",
                    "/files/**",
                    "/swagger-ui.html",
                    "/swagger-ui/**",
                    "/v3/api-docs/**",
                    "/actuator/**",
                ).permitAll()
                    .anyRequest().authenticated()
            }
            .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter::class.java)
        return http.build()
    }

    @Bean
    fun corsConfigurationSource(): CorsConfigurationSource {
        val config = CorsConfiguration().apply {
            allowedOriginPatterns = listOf("*")
            allowedMethods = listOf("GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS")
            allowedHeaders = listOf("*")
            allowCredentials = true
        }
        return UrlBasedCorsConfigurationSource().apply {
            registerCorsConfiguration("/**", config)
        }
    }
}
