package com.sayai.server.provider

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper
import com.sayai.server.common.util.CredentialCryptoService
import com.sayai.server.common.util.IdUtils
import com.sayai.server.config.SayAiProperties
import com.sayai.server.domain.entity.ProviderSettingEntity
import com.sayai.server.domain.mapper.ProviderSettingMapper
import com.sayai.server.event.EventBus
import com.sayai.server.event.StudioEvent
import org.springframework.core.env.Environment
import org.springframework.stereotype.Service

@Service
class ProviderRuntimeService(
    adapters: List<ProviderAdapter>,
    private val settingMapper: ProviderSettingMapper,
    private val cryptoService: CredentialCryptoService,
    private val properties: SayAiProperties,
    private val environment: Environment,
    private val eventBus: EventBus,
) {
    data class Readiness(val configured: Boolean, val detail: String)

    private val adapterMap: Map<String, ProviderAdapter> = adapters.associateBy { it.id }

    fun hasProvider(providerId: String?): Boolean = providerId != null && providerId in adapterMap

    fun getAdapter(providerId: String?): ProviderAdapter? = providerId?.let { adapterMap[it] }

    fun requireAdapter(providerId: String): ProviderAdapter =
        adapterMap[providerId] ?: throw IllegalArgumentException("未注册的供应商适配器：$providerId")

    fun listAdapters(): List<ProviderAdapter> = adapterMap.values.toList()

    fun resolveRuntime(workspaceId: String, providerId: String, modelOverride: String? = null): ResolvedProviderRuntime {
        val adapter = requireAdapter(providerId)
        val stored = findSetting(workspaceId, providerId)
        val envPrefix = providerId.uppercase().replace(Regex("[^A-Z0-9]"), "_")

        val envKey = envTrim(adapter.keyEnvName)
        val envBaseUrl = envTrim("${envPrefix}_BASE_URL")
        val envModel = envTrim("${envPrefix}_MODEL")
        val envWorkspaceId = envTrim("${envPrefix}_WORKSPACE_ID")
        val envRegion = envTrim("${envPrefix}_REGION")

        val storedKey = stored?.encryptedApiKey?.let { cryptoService.decrypt(it) }
        val key = storedKey?.takeIf { it.isNotBlank() } ?: envKey
        val baseUrl = stored?.baseUrl?.takeIf { it.isNotBlank() } ?: envBaseUrl
        val provWs = stored?.providerWorkspaceId?.takeIf { it.isNotBlank() } ?: envWorkspaceId.orEmpty()
        val region = stored?.region?.takeIf { it.isNotBlank() } ?: envRegion ?: adapter.defaultRegion
        val model = modelOverride?.takeIf { it.isNotBlank() }
            ?: stored?.model?.takeIf { it.isNotBlank() }
            ?: envModel
            ?: adapter.capabilities.defaultModel
        val enabled = stored?.enabled ?: true
        val source = when {
            !storedKey.isNullOrBlank() -> "ui"
            !envKey.isNullOrBlank() -> "env"
            else -> "none"
        }
        val origin = adapter.resolveOrigin(baseUrl, provWs.ifBlank { null }, region)

        return ResolvedProviderRuntime(
            id = providerId,
            label = adapter.label,
            key = key,
            keyEnvName = adapter.keyEnvName,
            model = model,
            origin = origin,
            workspaceId = provWs,
            region = region,
            enabled = enabled,
            source = source,
            mode = adapter.mode,
        )
    }

    fun readiness(workspaceId: String, providerId: String): Readiness {
        val adapter = getAdapter(providerId) ?: return Readiness(false, "未注册的供应商")
        val runtime = resolveRuntime(workspaceId, providerId)
        return when {
            !runtime.enabled -> Readiness(false, "已在设置中停用")
            runtime.key.isNullOrBlank() -> Readiness(false, "未配置")
            runtime.origin.isNullOrBlank() -> Readiness(
                false,
                if (adapter.capabilities.requiresWorkspaceOrigin) "缺少工作空间地址或 Workspace ID"
                else "缺少接口地址（Base URL）",
            )
            else -> Readiness(true, "已就绪")
        }
    }

    fun effectiveTransport(providerId: String): String {
        val adapter = getAdapter(providerId) ?: return "poll"
        if (!adapter.capabilities.supportsWebhook) return "poll"
        return if (properties.isCallbackReachable()) "webhook" else "poll"
    }

    fun listStatusViews(workspaceId: String): List<ProviderStatusView> =
        adapterMap.values.map { adapter ->
            val runtime = resolveRuntime(workspaceId, adapter.id)
            val ready = readiness(workspaceId, adapter.id)
            ProviderStatusView(
                id = adapter.id,
                label = adapter.label,
                description = adapter.description,
                configured = ready.configured,
                enabled = runtime.enabled,
                source = runtime.source,
                detail = ready.detail,
                mode = adapter.mode,
                effective = effectiveTransport(adapter.id),
                model = runtime.model,
                baseUrl = runtime.origin ?: adapter.defaultBaseUrl.orEmpty(),
                workspaceId = runtime.workspaceId,
                region = runtime.region,
                hasApiKey = !runtime.key.isNullOrBlank(),
                maskedKey = CredentialCryptoService.maskApiKey(runtime.key),
                capabilities = adapter.capabilities,
            )
        }

    fun updateSettings(workspaceId: String, providerId: String, input: ProviderSettingsInput): ProviderStatusView {
        requireAdapter(providerId)
        val existing = findSetting(workspaceId, providerId)
        val now = System.currentTimeMillis()
        val target = existing ?: ProviderSettingEntity(
            id = IdUtils.newId(),
            workspaceId = workspaceId,
            providerId = providerId,
            enabled = true,
        )

        if (input.clearApiKey) {
            target.encryptedApiKey = null
        } else if (input.hasApiKeyField) {
            target.encryptedApiKey = input.apiKey?.trim()?.takeIf { it.isNotEmpty() }?.let { cryptoService.encrypt(it) }
        }
        if (input.hasBaseUrlField) target.baseUrl = input.baseUrl?.trim()?.ifEmpty { null }
        if (input.hasModelField) target.model = input.model?.trim()?.ifEmpty { null }
        if (input.hasWorkspaceIdField) target.providerWorkspaceId = input.workspaceId?.trim()?.ifEmpty { null }
        if (input.hasRegionField) target.region = input.region?.trim()?.ifEmpty { null }
        if (input.enabled != null) target.enabled = input.enabled
        target.updatedAt = now

        if (existing == null) {
            settingMapper.insert(target)
        } else {
            settingMapper.update(
                null,
                UpdateWrapper<ProviderSettingEntity>()
                    .eq("id", target.id)
                    .set("encrypted_api_key", target.encryptedApiKey)
                    .set("base_url", target.baseUrl)
                    .set("model", target.model)
                    .set("provider_workspace_id", target.providerWorkspaceId)
                    .set("region", target.region)
                    .set("enabled", target.enabled)
                    .set("updated_at", now),
            )
        }

        eventBus.publish(StudioEvent.settingsUpdated(workspaceId))
        return listStatusViews(workspaceId).first { it.id == providerId }
    }

    private fun findSetting(workspaceId: String, providerId: String): ProviderSettingEntity? =
        settingMapper.selectOne(
            QueryWrapper<ProviderSettingEntity>()
                .eq("workspace_id", workspaceId)
                .eq("provider_id", providerId),
        )

    private fun envTrim(key: String): String? =
        (environment.getProperty(key) ?: System.getenv(key))?.trim()?.ifEmpty { null }
}
