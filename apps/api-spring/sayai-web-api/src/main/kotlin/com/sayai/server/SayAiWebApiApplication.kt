package com.sayai.server

import com.sayai.server.common.util.DotEnvLoader
import com.sayai.server.config.SayAiProperties
import org.mybatis.spring.annotation.MapperScan
import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.boot.runApplication
import org.springframework.scheduling.annotation.EnableScheduling

@SpringBootApplication(exclude = [UserDetailsServiceAutoConfiguration::class])
@EnableScheduling
@EnableConfigurationProperties(SayAiProperties::class)
@MapperScan("com.sayai.server.domain.mapper")
class SayAiWebApiApplication

fun main(args: Array<String>) {
    DotEnvLoader.load()
    runApplication<SayAiWebApiApplication>(*args)
}
