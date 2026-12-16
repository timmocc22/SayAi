package com.sayai.server.config

import com.fasterxml.jackson.core.type.TypeReference
import java.net.URI
import java.nio.file.Path
import java.time.Duration
import org.springframework.boot.context.properties.ConfigurationProperties

@ConfigurationProperties(prefix = "sayai")
class SayAiProperties {
    var dataDir: String = "./data"
    var publicBase: String = ""
    var realesrganBin: String = ""
    var redis: RedisProps = RedisProps()
    var scheduler: SchedulerProps = SchedulerProps()
    var security: SecurityProps = SecurityProps()
    var agent: AgentProps = AgentProps()

    fun normalizedPublicBase(): String? {
        val trimmed = publicBase.trim().trimEnd('/')
        return trimmed.ifEmpty { null }
    }

    fun isCallbackReachable(): Boolean {
        val base = normalizedPublicBase() ?: return false
        return try {
            val host = URI.create(base).host ?: return false
            !host.equals("localhost", ignoreCase = true) &&
                host != "127.0.0.1" &&
                host != "::1" &&
                host != "[::1]"
        } catch (_: Exception) {
            false
        }
    }

    class RedisProps {
        var enabled: Boolean = true
        var eventChannel: String = "sayai:studio:events"
    }

    class SchedulerProps {
        var enabled: Boolean = true
        var dispatchIntervalMs: Long = 400
        var maxRemoteConcurrency: Int = 4
        var maxLocalConcurrency: Int = 2
    }

    class SecurityProps {
        var jwtSecret: String = "sayai-enterprise-jwt-signing-secret-key-at-least-32-bytes"
        var jwtExpirationSeconds: Long = 604800
        var credentialSecret: String = "sayai-aes-gcm-credential-secret!"
        var allowAnonymousDefaultWorkspace: Boolean = true
    }

    class AgentProps {
        var baseUrl: String = "http://127.0.0.1:8790"
        var timeoutSeconds: Long = 180
    }
}

interface DistributedLockService {
    fun tryLock(key: String, ttl: Duration): String?
    fun unlock(key: String, token: String?)
}

interface CacheFacade {
    fun <T> getOrLoad(key: String, typeRef: TypeReference<T>, ttl: Duration, loader: () -> T): T
    fun evict(key: String)
}
