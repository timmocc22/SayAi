package com.sayai.server

import com.fasterxml.jackson.databind.JsonNode
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.domain.dto.CameraPath
import com.sayai.server.domain.dto.DeliverySpec
import com.sayai.server.media.MediaProcessorService
import com.sayai.server.provider.ShotPlanCompiler
import com.sayai.server.provider.adapter.MiniMaxAdapter
import com.sayai.server.provider.adapter.SeedanceAdapter
import java.awt.Color
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.util.Base64
import javax.imageio.ImageIO
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.http.HttpHeaders
import org.springframework.http.MediaType
import org.springframework.test.context.ActiveProfiles
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.*

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SayAiServerIntegrationTest @Autowired constructor(
    private val mockMvc: MockMvc,
    private val seedanceAdapter: SeedanceAdapter,
    private val miniMaxAdapter: MiniMaxAdapter,
    private val mediaProcessor: MediaProcessorService,
) {

    @Test
    fun shouldEnforceMultiTenantIsolationAndRbacPermissions() {
        mockMvc.perform(get("/api/projects"))
            .andExpect(status().isUnauthorized)

        val aliceReg = postJson(
            "/api/auth/register",
            body = mapOf(
                "email" to "alice@example.com",
                "username" to "Alice",
                "password" to "secret123",
                "workspaceName" to "Alice 动画工作室",
            ),
        )
        val aliceToken = aliceReg.path("token").asText()
        val aliceWsId = aliceReg.path("user").path("defaultWorkspaceId").asText()
        assertThat(aliceToken).isNotBlank()
        assertThat(aliceWsId).startsWith("ws_")

        val bobReg = postJson(
            "/api/auth/register",
            body = mapOf("email" to "bob@example.com", "username" to "Bob", "password" to "secret456"),
        )
        val bobToken = bobReg.path("token").asText()

        val seriesRes = postJson(
            "/api/series",
            token = aliceToken,
            body = mapOf("name" to "云海仙踪", "stylePrompt" to "3D 国漫体积光"),
        )
        val aliceProjectId = seriesRes.path("episode").path("id").asText()

        mockMvc.perform(
            put("/api/settings/providers/seedance")
                .header(HttpHeaders.AUTHORIZATION, "Bearer $aliceToken")
                .contentType(MediaType.APPLICATION_JSON)
                .content(JsonUtils.toJson(mapOf("apiKey" to "sk-alice-private-key-9999")).orEmpty()),
        )
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.provider.hasApiKey").value(true))
            .andExpect(jsonPath("$.provider.maskedKey").value("sk-a••••9999"))

        val bobProjectsRes = mockMvc.perform(
            get("/api/projects").header(HttpHeaders.AUTHORIZATION, "Bearer $bobToken"),
        ).andExpect(status().isOk).andReturn()
        val bobProjects = JsonUtils.mapper.readTree(bobProjectsRes.response.contentAsString)
        assertThat(bobProjects.path("projects")).isEmpty()

        mockMvc.perform(
            get("/api/projects/$aliceProjectId").header(HttpHeaders.AUTHORIZATION, "Bearer $bobToken"),
        ).andExpect(status().isNotFound)

        mockMvc.perform(
            get("/api/projects")
                .header(HttpHeaders.AUTHORIZATION, "Bearer $bobToken")
                .header("X-Workspace-Id", aliceWsId),
        ).andExpect(status().isForbidden)

        postJson(
            "/api/workspaces/$aliceWsId/members",
            token = aliceToken,
            body = mapOf("email" to "bob@example.com", "role" to "VIEWER"),
        )

        mockMvc.perform(
            get("/api/projects/$aliceProjectId")
                .header(HttpHeaders.AUTHORIZATION, "Bearer $bobToken")
                .header("X-Workspace-Id", aliceWsId),
        )
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.project.id").value(aliceProjectId))

        mockMvc.perform(
            post("/api/projects")
                .header(HttpHeaders.AUTHORIZATION, "Bearer $bobToken")
                .header("X-Workspace-Id", aliceWsId)
                .contentType(MediaType.APPLICATION_JSON)
                .content(JsonUtils.toJson(mapOf("name" to "越权写入测试")).orEmpty()),
        ).andExpect(status().isForbidden)
    }

    @Test
    fun shouldHandleStudioWorkflowFileRangeAndAsyncScheduler() {
        val reg = postJson(
            "/api/auth/register",
            body = mapOf("email" to "director@example.com", "username" to "Director", "password" to "director123"),
        )
        val token = reg.path("token").asText()

        mockMvc.perform(get("/api/health").header(HttpHeaders.AUTHORIZATION, "Bearer $token"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.providers").isArray)

        mockMvc.perform(get("/api/presets").header(HttpHeaders.AUTHORIZATION, "Bearer $token"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.prompts.length()").value(6))
            .andExpect(jsonPath("$.cameras.length()").value(6))

        val createdSeries = postJson(
            "/api/series",
            token = token,
            body = mapOf("name" to "星河纪元", "defaultDelivery" to mapOf("width" to 160, "height" to 90, "fps" to 15)),
        )
        val projectId = createdSeries.path("episode").path("id").asText()

        val bundleMvc = mockMvc.perform(
            get("/api/projects/$projectId").header(HttpHeaders.AUTHORIZATION, "Bearer $token"),
        ).andExpect(status().isOk).andReturn()
        val bundle = JsonUtils.mapper.readTree(bundleMvc.response.contentAsString)
        val shotId = bundle.path("shots").get(0).path("id").asText()

        mockMvc.perform(delete("/api/shots/$shotId").header(HttpHeaders.AUTHORIZATION, "Bearer $token"))
            .andExpect(status().isOk)
        postJson("/api/shots/$shotId/restore", token = token, body = emptyMap<String, Any>())

        val kfRes = postJson(
            "/api/shots/$shotId/keyframe",
            token = token,
            body = mapOf("dataUrl" to createSamplePngDataUrl(160, 90)),
        )
        val keyframePath = kfRes.path("shot").path("keyframePath").asText()
        assertThat(keyframePath).startsWith("projects/")

        mockMvc.perform(get("/files/$keyframePath").header(HttpHeaders.RANGE, "bytes=0-15"))
            .andExpect(status().isPartialContent)
            .andExpect(header().string(HttpHeaders.ACCEPT_RANGES, "bytes"))

        mockMvc.perform(
            post("/api/callbacks/minimax")
                .contentType(MediaType.APPLICATION_JSON)
                .content(JsonUtils.toJson(mapOf("challenge" to "mm_verify_token_123")).orEmpty()),
        )
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.challenge").value("mm_verify_token_123"))

        val unconfiguredJob = postJson("/api/shots/$shotId/generate", token = token, body = mapOf("provider" to "seedance"))
        val settledFailedJob = waitForTerminalJob(token, projectId, unconfiguredJob.path("job").path("id").asText())
        assertThat(settledFailedJob.path("state").asText()).isEqualTo("failed")
        assertThat(settledFailedJob.path("error").asText()).contains("没有向供应商发送请求")

        if (mediaProcessor.detectFfmpeg().available) {
            val kbRes = postJson("/api/shots/$shotId/render-static", token = token, body = emptyMap<String, Any>())
            val settledKbJob = waitForTerminalJob(token, projectId, kbRes.path("job").path("id").asText())
            assertThat(settledKbJob.path("state").asText()).isEqualTo("succeeded")
            val outVideo = settledKbJob.path("outputPath").asText()
            assertThat(outVideo).endsWith(".mp4")

            mockMvc.perform(get("/files/$outVideo")).andExpect(status().isOk)
        }
    }

    @Test
    fun shouldCompileProviderDegradationsAccurately() {
        val minimaxPlan = ShotPlanCompiler.compile(
            ShotPlanCompiler.PlanRequest(
                adapter = miniMaxAdapter,
                model = "MiniMax-H3",
                freePrompt = "赛博雨夜",
                shotPrompt = "主角缓步走过霓虹街角",
                directorScript = "",
                shotNote = "",
                voiceoverScript = "",
                sceneText = "潮湿巷道",
                styleText = "厚涂霓虹",
                camera = CameraPath("push", "slow", "medium"),
                durationSec = 20.0,
                delivery = DeliverySpec(1920, 1080, 30),
                refs = emptyList(),
                keyframePath = null,
                continuation = null,
                hasVoiceAudio = false,
                transport = "poll",
            ),
        )
        assertThat(minimaxPlan.duration).isEqualTo(15)
        assertThat(minimaxPlan.resolution).isEqualTo("2K")
        assertThat(minimaxPlan.prompt).contains("[zoom]")

        val blocked = ShotPlanCompiler.decideContinuation(seedanceAdapter, null, hasLocalVideo = false, ffmpegAvailable = true)
        assertThat(blocked.mode).isEqualTo("blocked")
    }

    private fun postJson(
        uri: String,
        token: String? = null,
        workspaceId: String? = null,
        body: Any,
        expectedStatus: Int = 200,
    ): JsonNode {
        val req = post(uri)
            .contentType(MediaType.APPLICATION_JSON)
            .content(JsonUtils.toJson(body).orEmpty())
        if (token != null) req.header(HttpHeaders.AUTHORIZATION, "Bearer $token")
        if (workspaceId != null) req.header("X-Workspace-Id", workspaceId)
        val res = mockMvc.perform(req).andExpect(status().`is`(expectedStatus)).andReturn()
        return JsonUtils.mapper.readTree(res.response.contentAsString)
    }

    private fun waitForTerminalJob(token: String, projectId: String, jobId: String): JsonNode {
        val deadline = System.currentTimeMillis() + 15_000L
        while (System.currentTimeMillis() < deadline) {
            val res = mockMvc.perform(
                get("/api/projects/$projectId").header(HttpHeaders.AUTHORIZATION, "Bearer $token"),
            ).andExpect(status().isOk).andReturn()
            val jobs = JsonUtils.mapper.readTree(res.response.contentAsString).path("jobs")
            for (job in jobs) {
                if (job.path("id").asText() == jobId && job.path("state").asText() in setOf("succeeded", "failed", "timeout", "cancelled")) {
                    return job
                }
            }
            Thread.sleep(200L)
        }
        throw AssertionError("等待任务进入终态超时 jobId=$jobId")
    }

    private fun createSamplePngDataUrl(width: Int, height: Int): String {
        val image = BufferedImage(width, height, BufferedImage.TYPE_INT_RGB)
        val g = image.createGraphics()
        g.color = Color(28, 64, 128)
        g.fillRect(0, 0, width, height)
        g.color = Color(240, 190, 60)
        g.fillOval(width / 4, height / 4, width / 2, height / 2)
        g.dispose()
        val out = ByteArrayOutputStream()
        ImageIO.write(image, "png", out)
        return "data:image/png;base64,${Base64.getEncoder().encodeToString(out.toByteArray())}"
    }
}
