package com.sayai.server.common.util

import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path

/**
 * 在 Spring Boot 容器初始化之前加载仓库根目录的 .env 文件到 JVM 系统属性，
 * 以便 application.yml 占位符与 Environment.getProperty(...) 自动读取本机密钥配置。
 */
object DotEnvLoader {
    private val KEY_PATTERN = Regex("^[A-Z0-9_]+$")

    fun load(explicitFile: Path? = null): Path? {
        val baseDir = Path.of(System.getProperty("user.dir")).toAbsolutePath().normalize()
        val candidates = if (explicitFile != null) {
            listOf(explicitFile)
        } else {
            listOf(
                baseDir.resolve(".env"),
                baseDir.resolve("..").resolve(".env").normalize(),
                baseDir.resolve("..").resolve("..").resolve(".env").normalize(),
                baseDir.resolve("..").resolve("..").resolve("..").resolve(".env").normalize(),
            )
        }
        val target = candidates.firstOrNull { Files.isRegularFile(it) } ?: return null
        val lines = Files.readAllLines(target, StandardCharsets.UTF_8)
        for (rawLine in lines) {
            val line = rawLine.trim()
            if (line.isEmpty() || line.startsWith("#")) continue
            val eqIndex = line.indexOf('=')
            if (eqIndex <= 0) continue
            val key = line.substring(0, eqIndex).trim()
            if (!KEY_PATTERN.matches(key)) continue
            var value = line.substring(eqIndex + 1).trim()
            if (
                (value.startsWith("\"") && value.endsWith("\"") && value.length >= 2) ||
                (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
            ) {
                value = value.substring(1, value.length - 1)
            }
            if (value.isEmpty()) continue
            if (System.getProperty(key) == null && System.getenv(key) == null) {
                System.setProperty(key, value)
            }
        }
        return target
    }
}
