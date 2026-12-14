package com.sayai.server.config

import com.fasterxml.jackson.core.type.TypeReference
import com.sayai.server.common.util.IdUtils
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.event.EventBus
import com.sayai.server.event.StudioEvent
import com.sayai.server.event.StudioEventListener
import java.nio.charset.StandardCharsets
import java.time.Duration
import java.util.concurrent.ConcurrentHashMap
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.ObjectProvider
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.data.redis.connection.RedisConnectionFactory
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.data.redis.core.script.DefaultRedisScript
import org.springframework.data.redis.listener.ChannelTopic
import org.springframework.data.redis.listener.RedisMessageListenerContainer
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.security.crypto.password.PasswordEncoder

@Configuration
class CryptoPasswordConfig {
    @Bean
    @ConditionalOnMissingBean(PasswordEncoder::class)
    fun passwordEncoder(): PasswordEncoder = BCryptPasswordEncoder()
}

@Configuration
class RedisInfrastructureConfig {

    @Configuration
    @ConditionalOnProperty(prefix = "sayai.redis", name = ["enabled"], havingValue = "true")
    class RedisEnabledConfiguration {

        private val log = LoggerFactory.getLogger(RedisEnabledConfiguration::class.java)

        @Bean
        fun redisDistributedLockService(redisTemplate: StringRedisTemplate): DistributedLockService =
            object : DistributedLockService {
                override fun tryLock(key: String, ttl: Duration): String? {
                    val token = IdUtils.newId()
                    return try {
                        val acquired = redisTemplate.opsForValue().setIfAbsent("sayai:lock:$key", token, ttl)
                        if (acquired == true) token else null
                    } catch (_: Exception) {
                        log.warn("Redis 分布式锁获取异常，降级允许当前实例执行 key={}", key)
                        token
                    }
                }

                override fun unlock(key: String, token: String?) {
                    if (token == null) return
                    try {
                        redisTemplate.execute(UNLOCK_SCRIPT, listOf("sayai:lock:$key"), token)
                    } catch (_: Exception) {
                    }
                }
            }

        @Bean
        fun redisCacheFacade(redisTemplate: StringRedisTemplate): CacheFacade =
            object : CacheFacade {
                override fun <T> getOrLoad(key: String, typeRef: TypeReference<T>, ttl: Duration, loader: () -> T): T {
                    val cacheKey = "sayai:cache:$key"
                    try {
                        val cached = redisTemplate.opsForValue().get(cacheKey)
                        if (!cached.isNullOrBlank()) {
                            val parsed: T? = JsonUtils.mapper.readValue(cached, typeRef)
                            if (parsed != null) return parsed
                        }
                    } catch (_: Exception) {
                    }
                    val loaded = loader()
                    if (loaded != null) {
                        try {
                            JsonUtils.toJson(loaded)?.let {
                                redisTemplate.opsForValue().set(cacheKey, it, ttl)
                            }
                        } catch (_: Exception) {
                        }
                    }
                    return loaded
                }

                override fun evict(key: String) {
                    try {
                        redisTemplate.delete("sayai:cache:$key")
                    } catch (_: Exception) {
                    }
                }
            }

        @Bean
        fun redisPubSubEventBus(
            redisTemplate: StringRedisTemplate,
            properties: SayAiProperties,
            listenersProvider: ObjectProvider<StudioEventListener>,
        ): EventBus = EventBus { event ->
            try {
                JsonUtils.toJson(event)?.let {
                    redisTemplate.convertAndSend(properties.redis.eventChannel, it)
                }
            } catch (_: Exception) {
                dispatchToLocalListeners(listenersProvider, event)
            }
        }

        @Bean
        fun redisMessageListenerContainer(
            connectionFactory: RedisConnectionFactory,
            properties: SayAiProperties,
            listenersProvider: ObjectProvider<StudioEventListener>,
        ): RedisMessageListenerContainer {
            val container = RedisMessageListenerContainer()
            container.setConnectionFactory(connectionFactory)
            val listeners = listenersProvider.orderedStream().toList()
            if (listeners.isNotEmpty()) {
                container.addMessageListener({ message, _ ->
                    val json = String(message.body, StandardCharsets.UTF_8)
                    val event = JsonUtils.fromJson(json, StudioEvent::class.java, null)
                    if (event != null) {
                        dispatchToLocalListeners(listenersProvider, event)
                    }
                }, ChannelTopic(properties.redis.eventChannel))
            }
            return container
        }
    }

    @Bean
    @ConditionalOnMissingBean(DistributedLockService::class)
    fun localLockService(): DistributedLockService {
        data class LockEntry(val token: String, val expiresAt: Long)
        val locks = ConcurrentHashMap<String, LockEntry>()
        return object : DistributedLockService {
            override fun tryLock(key: String, ttl: Duration): String? {
                val now = System.currentTimeMillis()
                val token = IdUtils.newId()
                val computed = locks.compute(key) { _, existing ->
                    if (existing == null || existing.expiresAt <= now) {
                        LockEntry(token, now + ttl.toMillis())
                    } else {
                        existing
                    }
                }
                return if (computed?.token == token) token else null
            }

            override fun unlock(key: String, token: String?) {
                if (token != null) {
                    locks.computeIfPresent(key) { _, existing -> if (existing.token == token) null else existing }
                }
            }
        }
    }

    @Bean
    @ConditionalOnMissingBean(CacheFacade::class)
    fun localCacheFacade(): CacheFacade {
        data class CacheEntry(val json: String, val expiresAt: Long)
        val store = ConcurrentHashMap<String, CacheEntry>()
        return object : CacheFacade {
            override fun <T> getOrLoad(key: String, typeRef: TypeReference<T>, ttl: Duration, loader: () -> T): T {
                val now = System.currentTimeMillis()
                val entry = store[key]
                if (entry != null && entry.expiresAt > now) {
                    try {
                        val parsed: T? = JsonUtils.mapper.readValue(entry.json, typeRef)
                        if (parsed != null) return parsed
                    } catch (_: Exception) {
                    }
                }
                val loaded = loader()
                if (loaded != null) {
                    JsonUtils.toJson(loaded)?.let {
                        store[key] = CacheEntry(it, now + ttl.toMillis())
                    }
                }
                return loaded
            }

            override fun evict(key: String) {
                store.remove(key)
            }
        }
    }

    @Bean
    @ConditionalOnMissingBean(EventBus::class)
    fun localEventBus(listenersProvider: ObjectProvider<StudioEventListener>): EventBus =
        EventBus { event -> dispatchToLocalListeners(listenersProvider, event) }

    companion object {
        // Lua 脚本确保校验锁归属令牌与删除锁在同一原子周期执行
        private val UNLOCK_SCRIPT = DefaultRedisScript(
            "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
            Long::class.java,
        )

        private fun dispatchToLocalListeners(provider: ObjectProvider<StudioEventListener>, event: StudioEvent) {
            provider.forEach { it.onStudioEvent(event) }
        }
    }
}
