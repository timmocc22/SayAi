package com.sayai.server.worker

import com.sayai.server.common.DomainConstants
import com.sayai.server.domain.dto.JobView
import com.sayai.server.service.JobSchedulerService
import com.sayai.server.service.JobService
import com.sayai.server.service.ProjectService
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.ApplicationContext
import org.springframework.test.context.ActiveProfiles

@SpringBootTest(classes = [SayAiWorkerApplication::class])
@ActiveProfiles("test")
class SayAiWorkerBootstrapTest @Autowired constructor(
    private val context: ApplicationContext,
    private val projectService: ProjectService,
    private val jobService: JobService,
) {

    @Test
    fun shouldBootPureHeadlessWorkerAndProcessQueuedJobWithoutWebLayer() {
        // 验证 Worker 容器不加载任何 Web 控制器类，保证后台计算节点无外部 HTTP 暴露面
        assertThat(context.containsBean("projectController")).isFalse()
        assertThat(context.getBean(JobSchedulerService::class.java)).isNotNull()

        val wsId = DomainConstants.DEFAULT_WORKSPACE_ID
        val project = projectService.createProject(wsId, "Kotlin Worker 独立消费测试集")
        val shot = projectService.addShot(project.id, "测试镜头", "云海日出", 5.0)

        val enqueued = jobService.enqueueGeneration(
            wsId,
            project.id,
            shot.id,
            "seedance",
            null,
            "generate",
            JobSchedulerService.PROVIDER_TIMEOUT_MS,
        )

        val deadline = System.currentTimeMillis() + 10_000L
        var finalJob: JobView? = null
        while (System.currentTimeMillis() < deadline) {
            val current = jobService.getJob(wsId, enqueued.job.id)
            if (current != null && DomainConstants.isTerminalState(current.state)) {
                finalJob = current
                break
            }
            Thread.sleep(150L)
        }

        assertThat(finalJob).isNotNull
        assertThat(finalJob!!.state).isEqualTo("failed")
        assertThat(finalJob.error).contains("没有向供应商发送请求")
    }
}
