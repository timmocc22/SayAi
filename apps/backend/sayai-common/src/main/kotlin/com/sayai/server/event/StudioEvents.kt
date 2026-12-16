package com.sayai.server.event

import com.fasterxml.jackson.annotation.JsonInclude

@JsonInclude(JsonInclude.Include.NON_NULL)
data class StudioEvent(
    var type: String = "",
    var workspaceId: String? = null,
    var projectId: String? = null,
    var seriesId: String? = null,
    var jobId: String? = null,
    var state: String? = null,
    var at: Long = System.currentTimeMillis(),
) {
    fun toWirePayload(): Map<String, Any?> {
        val map = linkedMapOf<String, Any?>("type" to type)
        if (type == "job.updated") {
            map["projectId"] = projectId
            map["jobId"] = jobId
            map["state"] = state
        } else if (projectId != null) {
            map["projectId"] = projectId
        }
        if (seriesId != null) {
            map["seriesId"] = seriesId
        }
        if (type == "assets.updated" || type == "presets.updated") {
            map["workspaceId"] = workspaceId
        }
        map["at"] = at
        return map
    }

    companion object {
        fun connected() = StudioEvent(type = "connected")
        fun jobUpdated(workspaceId: String?, projectId: String?, jobId: String, state: String) =
            StudioEvent(type = "job.updated", workspaceId = workspaceId, projectId = projectId, jobId = jobId, state = state)
        fun projectUpdated(workspaceId: String?, projectId: String) =
            StudioEvent(type = "project.updated", workspaceId = workspaceId, projectId = projectId)
        fun seriesUpdated(workspaceId: String?, seriesId: String) =
            StudioEvent(type = "series.updated", workspaceId = workspaceId, seriesId = seriesId)
        fun assetsUpdated(workspaceId: String?, seriesId: String?) =
            StudioEvent(type = "assets.updated", workspaceId = workspaceId, seriesId = seriesId)
        fun clipsUpdated(workspaceId: String?, seriesId: String) =
            StudioEvent(type = "clips.updated", workspaceId = workspaceId, seriesId = seriesId)
        fun presetsUpdated(workspaceId: String?) =
            StudioEvent(type = "presets.updated", workspaceId = workspaceId)
        fun settingsUpdated(workspaceId: String?) =
            StudioEvent(type = "settings.updated", workspaceId = workspaceId)
    }
}

fun interface EventBus {
    fun publish(event: StudioEvent)
}

fun interface StudioEventListener {
    fun onStudioEvent(event: StudioEvent)
}
