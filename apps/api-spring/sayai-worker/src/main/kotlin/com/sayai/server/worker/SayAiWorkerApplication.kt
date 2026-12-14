package com.sayai.server.worker

import com.sayai.server.common.util.DotEnvLoader
import com.sayai.server.config.SayAiProperties
import com.sayai.server.media.MediaProcessorService
import org.mybatis.spring.annotation.MapperScan
import org.slf4j.LoggerFactory
import org.springframework.boot.ApplicationArguments
import org.springframework.boot.ApplicationRunner
import org.springframework.boot.WebApplicationType
import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.builder.SpringApplicationBuilder
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.scheduling.annotation.EnableScheduling
import org.springframework.stereotype.Component

@SpringBootApplication(scanBasePackages = ["com.sayai.server"])
@EnableScheduling
@EnableConfigurationProperties(SayAiProperties::class)
@MapperScan("com.sayai.server.domain.mapper")
class SayAiWorkerApplication

fun main(args: Array<String>) {
    DotEnvLoader.load()
    SpringApplicationBuilder(SayAiWorkerApplication::class.java)
        .web(WebApplicationType.NONE)
        .run(*args)
}

@Component
class WorkerBootstrapReporter(
    private val properties: SayAiProperties,
    private val mediaProcessor: MediaProcessorService,
) : ApplicationRunner {

    private val log = LoggerFactory.getLogger(WorkerBootstrapReporter::class.java)

    override fun run(args: ApplicationArguments) {
        val ffmpeg = mediaProcessor.detectFfmpeg()
        log.info(
            "SayAi Kotlin Worker 异步计算节点已就绪：remoteConcurrency={}, localConcurrency={}, redisEnabled={}, ffmpegAvailable={}",
            properties.scheduler.maxRemoteConcurrency,
            properties.scheduler.maxLocalConcurrency,
            properties.redis.enabled,
            ffmpeg.available,
        )
    }
}
