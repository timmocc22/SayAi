package com.sayai.server.controller

import com.sayai.server.common.DomainConstants
import com.sayai.server.common.context.WorkspaceContextHolder
import com.sayai.server.common.exception.ApiException
import com.sayai.server.common.validation.InputNormalizer
import com.sayai.server.config.SayAiProperties
import com.sayai.server.config.SseEmitterRegistry
import com.sayai.server.domain.dto.WorkspaceView
import com.sayai.server.media.MediaProcessorService
import com.sayai.server.provider.ProviderRuntimeService
import com.sayai.server.provider.ProviderSettingsInput
import com.sayai.server.provider.ProviderStatusView
import com.sayai.server.service.AuthService
import com.sayai.server.service.AuthService.AuthResult
import com.sayai.server.service.WorkspaceService
import com.sayai.server.service.WorkspaceService.WorkspaceMemberView
import com.sayai.server.storage.StorageService
import jakarta.servlet.http.HttpServletRequest
import jakarta.validation.Valid
import jakarta.validation.constraints.Email
import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.Size
import java.io.IOException
import java.io.InputStream
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import org.springframework.core.io.InputStreamResource
import org.springframework.http.CacheControl
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.*
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter

@RestController
@RequestMapping("/api/auth")
class AuthController(private val authService: AuthService) {

    // Kotlin 主构造参数校验需显式指定 @field: 目标，使校验器能够读取编译后的底层字段注解
    data class RegisterRequest(
        @field:NotBlank(message = "请填写注册邮箱")
        @field:Email(message = "邮箱格式不正确")
        val email: String?,
        @field:Size(max = 60, message = "用户名长度超出限制")
        val username: String? = null,
        @field:NotBlank(message = "请填写登录密码")
        @field:Size(min = 6, max = 100, message = "密码长度需在 6 到 100 位之间")
        val password: String?,
        @field:Size(max = 80, message = "工作空间名称长度超出限制")
        val workspaceName: String? = null,
    )

    data class LoginRequest(
        @field:NotBlank(message = "请填写登录邮箱")
        val email: String?,
        @field:NotBlank(message = "请填写登录密码")
        val password: String?,
    )

    @PostMapping("/register")
    fun register(@Valid @RequestBody req: RegisterRequest): AuthResult =
        authService.register(req.email, req.username, req.password, req.workspaceName)

    @PostMapping("/login")
    fun login(@Valid @RequestBody req: LoginRequest): AuthResult =
        authService.login(req.email, req.password)

    @GetMapping("/me")
    fun me(): AuthResult {
        val ctx = WorkspaceContextHolder.require()
        val user = ctx.user ?: throw ApiException.unauthorized("当前尚未登录账号")
        return authService.currentSession(user, ctx.workspaceId)
    }
}

@RestController
@RequestMapping("/api/workspaces")
class WorkspaceController(
    private val workspaceService: WorkspaceService,
    private val authService: AuthService,
) {
    data class CreateWorkspaceRequest(@field:NotBlank(message = "请填写工作空间名称") val name: String?)
    data class InviteMemberRequest(@field:NotBlank(message = "请填写成员邮箱") val email: String?, val role: String? = null)

    @GetMapping
    fun listWorkspaces(): Map<String, List<WorkspaceView>> {
        val user = WorkspaceContextHolder.require().user ?: throw ApiException.unauthorized("请先登录账号")
        return mapOf("workspaces" to authService.listUserWorkspaces(user.userId))
    }

    @PostMapping
    fun createWorkspace(@Valid @RequestBody req: CreateWorkspaceRequest): Map<String, WorkspaceView> {
        val user = WorkspaceContextHolder.require().user ?: throw ApiException.unauthorized("请先登录账号")
        return mapOf("workspace" to workspaceService.createWorkspace(user, req.name))
    }

    @GetMapping("/{id}/members")
    fun listMembers(@PathVariable("id") workspaceId: String): Map<String, List<WorkspaceMemberView>> {
        val user = WorkspaceContextHolder.require().user ?: throw ApiException.unauthorized("请先登录账号")
        return mapOf("members" to workspaceService.listMembers(workspaceId, user))
    }

    @PostMapping("/{id}/members")
    fun inviteMember(
        @PathVariable("id") workspaceId: String,
        @Valid @RequestBody req: InviteMemberRequest,
    ): Map<String, WorkspaceMemberView> {
        val user = WorkspaceContextHolder.require().user ?: throw ApiException.unauthorized("请先登录账号")
        return mapOf("member" to workspaceService.inviteOrUpdateMember(workspaceId, user, req.email, req.role))
    }
}

@RestController
@RequestMapping("/api")
class SystemSettingsController(
    private val properties: SayAiProperties,
    private val workspaceService: WorkspaceService,
    private val providerRuntime: ProviderRuntimeService,
    private val mediaProcessor: MediaProcessorService,
    private val storageService: StorageService,
    private val emitterRegistry: SseEmitterRegistry,
) {
    @GetMapping("/health")
    fun health(): Map<String, Any?> {
        val ctx = WorkspaceContextHolder.require()
        val ffmpeg = mediaProcessor.detectFfmpeg()
        val esrganBin = mediaProcessor.detectRealesrganBinary()
        return linkedMapOf(
            "workspace" to workspaceService.getActiveWorkspace(ctx.workspaceId, ctx.role),
            "ffmpeg" to mapOf(
                "available" to ffmpeg.available,
                "version" to ffmpeg.version,
                "detail" to if (ffmpeg.available) ffmpeg.version else "未找到 ffmpeg。尾帧抽取、母版合成、缩放和插帧都不会执行。",
            ),
            "realesrgan" to mapOf(
                "available" to (esrganBin != null),
                "binary" to (esrganBin ?: "realesrgan-ncnn-vulkan"),
                "detail" to if (esrganBin != null) "已检测到 $esrganBin" else "未安装 realesrgan-ncnn-vulkan。放大将自动使用 ffmpeg 并在任务中记录。",
            ),
            "providers" to providerRuntime.listStatusViews(ctx.workspaceId),
            "dataDir" to storageService.rootDir.toString(),
            "publicBase" to properties.normalizedPublicBase(),
            "callbackReachable" to properties.isCallbackReachable(),
            "cameraMoves" to DomainConstants.cameraMoveSummaries(),
        )
    }

    @GetMapping("/settings/providers")
    fun listProviders(): Map<String, List<ProviderStatusView>> =
        mapOf("providers" to providerRuntime.listStatusViews(WorkspaceContextHolder.currentWorkspaceId()))

    @PutMapping("/settings/providers/{id}")
    fun updateProvider(
        @PathVariable("id") providerId: String,
        @RequestBody(required = false) body: Map<String, Any?>?,
    ): Map<String, ProviderStatusView> {
        WorkspaceContextHolder.requireWritePermission()
        if (!providerRuntime.hasProvider(providerId)) throw ApiException.notFound("未注册该供应商")
        val row = body.orEmpty()
        val input = ProviderSettingsInput(
            apiKey = InputNormalizer.asString(row["apiKey"], 500).trim(),
            hasApiKeyField = "apiKey" in row,
            clearApiKey = row["clearApiKey"] == true,
            baseUrl = InputNormalizer.asString(row["baseUrl"], 500).trim().trimEnd('/'),
            hasBaseUrlField = "baseUrl" in row,
            model = InputNormalizer.asString(row["model"], 120).trim(),
            hasModelField = "model" in row,
            workspaceId = InputNormalizer.asString(row["workspaceId"], 120).trim(),
            hasWorkspaceIdField = "workspaceId" in row,
            region = InputNormalizer.asString(row["region"], 80).trim(),
            hasRegionField = "region" in row,
            enabled = row["enabled"] as? Boolean,
        )
        val updated = providerRuntime.updateSettings(WorkspaceContextHolder.currentWorkspaceId(), providerId, input)
        return mapOf("provider" to updated)
    }

    @GetMapping(value = ["/events"], produces = [MediaType.TEXT_EVENT_STREAM_VALUE])
    fun streamEvents(): SseEmitter = emitterRegistry.register(WorkspaceContextHolder.currentWorkspaceId())
}

@RestController
class FileController(private val storageService: StorageService) {

    @GetMapping("/files/**")
    fun serveFile(
        request: HttpServletRequest,
        @RequestHeader(value = HttpHeaders.RANGE, required = false) rangeHeader: String?,
    ): ResponseEntity<*> {
        val uri = URLDecoder.decode(request.requestURI, StandardCharsets.UTF_8)
        val relPath = uri.removePrefix("/files/")
        val target = storageService.resolveInside(relPath)
        if (target == null || !Files.isRegularFile(target)) {
            throw ApiException.notFound("文件不存在")
        }

        val totalSize = Files.size(target)
        val mediaType = resolveMediaType(relPath)

        if (!rangeHeader.isNullOrBlank() && totalSize > 0) {
            val match = RANGE_REGEX.matchEntire(rangeHeader.trim())
                ?: return ResponseEntity.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                    .header(HttpHeaders.CONTENT_RANGE, "bytes */$totalSize")
                    .build<Any>()
            val start = match.groupValues[1].toLong()
            val end = if (match.groupValues[2].isNotEmpty()) {
                match.groupValues[2].toLong()
            } else {
                minOf(start + 1024L * 1024L - 1L, totalSize - 1L)
            }
            if (start > end || end >= totalSize) {
                return ResponseEntity.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                    .header(HttpHeaders.CONTENT_RANGE, "bytes */$totalSize")
                    .build<Any>()
            }
            val length = end - start + 1L
            return ResponseEntity.status(HttpStatus.PARTIAL_CONTENT)
                .contentType(mediaType)
                .contentLength(length)
                .cacheControl(CacheControl.noStore())
                .header(HttpHeaders.ACCEPT_RANGES, "bytes")
                .header(HttpHeaders.CONTENT_RANGE, "bytes $start-$end/$totalSize")
                .body(InputStreamResource(sliceStream(target, start, length)))
        }

        return ResponseEntity.ok()
            .contentType(mediaType)
            .contentLength(totalSize)
            .cacheControl(CacheControl.noStore())
            .header(HttpHeaders.ACCEPT_RANGES, "bytes")
            .body(InputStreamResource(Files.newInputStream(target)))
    }

    private fun sliceStream(file: Path, offset: Long, maxLength: Long): InputStream {
        val raw = Files.newInputStream(file)
        if (raw.skip(offset) < offset) {
            raw.close()
            throw IOException("定位文件偏移量失败")
        }
        return object : InputStream() {
            private var remaining = maxLength
            override fun read(): Int {
                if (remaining <= 0) return -1
                val b = raw.read()
                if (b >= 0) remaining--
                return b
            }
            override fun read(buf: ByteArray, off: Int, len: Int): Int {
                if (remaining <= 0) return -1
                val count = raw.read(buf, off, minOf(len.toLong(), remaining).toInt())
                if (count > 0) remaining -= count
                return count
            }
            override fun close() = raw.close()
        }
    }

    private fun resolveMediaType(relPath: String): MediaType {
        val lower = relPath.lowercase()
        return when {
            lower.endsWith(".png") -> MediaType.IMAGE_PNG
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> MediaType.IMAGE_JPEG
            lower.endsWith(".webp") -> MediaType.parseMediaType("image/webp")
            lower.endsWith(".gif") -> MediaType.IMAGE_GIF
            lower.endsWith(".mp4") -> MediaType.parseMediaType("video/mp4")
            lower.endsWith(".webm") -> MediaType.parseMediaType("video/webm")
            lower.endsWith(".mov") -> MediaType.parseMediaType("video/quicktime")
            lower.endsWith(".mp3") -> MediaType.parseMediaType("audio/mpeg")
            lower.endsWith(".wav") -> MediaType.parseMediaType("audio/wav")
            lower.endsWith(".m4a") -> MediaType.parseMediaType("audio/mp4")
            lower.endsWith(".aac") -> MediaType.parseMediaType("audio/aac")
            else -> MediaType.APPLICATION_OCTET_STREAM
        }
    }

    companion object {
        private val RANGE_REGEX = Regex("bytes=(\\d+)-(\\d*)")
    }
}
