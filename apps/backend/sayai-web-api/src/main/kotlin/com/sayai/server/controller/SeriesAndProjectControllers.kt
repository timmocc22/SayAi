package com.sayai.server.controller

import com.sayai.server.common.DomainConstants
import com.sayai.server.common.context.WorkspaceContextHolder
import com.sayai.server.common.exception.ApiException
import com.sayai.server.common.util.DataUrlUtils
import com.sayai.server.common.util.IdUtils
import com.sayai.server.common.validation.InputNormalizer
import com.sayai.server.domain.dto.*
import com.sayai.server.event.EventBus
import com.sayai.server.event.StudioEvent
import com.sayai.server.service.*
import com.sayai.server.storage.StorageService
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/api/series")
class SeriesController(
    private val seriesService: SeriesService,
    private val projectService: ProjectService,
    private val eventBus: EventBus,
) {
    @GetMapping
    fun listSeries(): Map<String, List<SeriesWithEpisodesView>> {
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val list = seriesService.listByWorkspace(wsId).map { item ->
            SeriesWithEpisodesView(
                id = item.id,
                workspaceId = item.workspaceId,
                name = item.name,
                logline = item.logline,
                stylePrompt = item.stylePrompt,
                defaultDelivery = item.defaultDelivery,
                createdAt = item.createdAt,
                updatedAt = item.updatedAt,
                episodes = projectService.listEpisodeSummariesBySeries(wsId, item.id),
            )
        }
        return mapOf("series" to list)
    }

    @PostMapping
    fun createSeries(@RequestBody(required = false) body: Map<String, Any?>?): Map<String, Any> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val row = body.orEmpty()
        val name = InputNormalizer.asString(row["name"], 80).trim().ifEmpty { "未命名剧目" }
        val created = seriesService.create(
            workspaceId = wsId,
            name = name,
            logline = InputNormalizer.asString(row["logline"], 2000),
            stylePrompt = InputNormalizer.asString(row["stylePrompt"], 2000),
            delivery = row["defaultDelivery"]?.let { InputNormalizer.asDelivery(it) },
        )
        val firstEp = projectService.createProject(wsId, "第 1 集", created.id, created.defaultDelivery, created.stylePrompt)
        projectService.addShot(firstEp.id, "分镜 1")
        eventBus.publish(StudioEvent.seriesUpdated(wsId, created.id))
        return mapOf("series" to created, "episode" to firstEp)
    }

    @PutMapping("/{id}")
    fun updateSeries(
        @PathVariable("id") id: String,
        @RequestBody(required = false) body: Map<String, Any?>?,
    ): Map<String, SeriesView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val row = body.orEmpty()
        val updated = seriesService.update(
            workspaceId = wsId,
            id = id,
            name = (row["name"] as? String)?.let { InputNormalizer.asString(it, 80).trim() },
            logline = (row["logline"] as? String)?.let { InputNormalizer.asString(it, 2000) },
            stylePrompt = (row["stylePrompt"] as? String)?.let { InputNormalizer.asString(it, 2000) },
            delivery = row["defaultDelivery"]?.let { InputNormalizer.asDelivery(it) },
        )
        eventBus.publish(StudioEvent.seriesUpdated(wsId, id))
        return mapOf("series" to updated)
    }

    @PostMapping("/{id}/episodes")
    fun createEpisode(
        @PathVariable("id") id: String,
        @RequestBody(required = false) body: Map<String, Any?>?,
    ): Map<String, ProjectView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val target = seriesService.getInWorkspace(wsId, id) ?: throw ApiException.notFound("剧目不存在")
        val existingCount = projectService.listEpisodesBySeries(wsId, id).size
        val epName = InputNormalizer.asString(body?.get("name"), 80).trim().ifEmpty { "第 ${existingCount + 1} 集" }
        val episode = projectService.createProject(wsId, epName, target.id, target.defaultDelivery, target.stylePrompt)
        projectService.addShot(episode.id, "分镜 1")
        eventBus.publish(StudioEvent.seriesUpdated(wsId, target.id))
        return mapOf("project" to episode)
    }
}

@RestController
@RequestMapping("/api")
class ProjectController(
    private val projectService: ProjectService,
    private val seriesService: SeriesService,
    private val assetService: AssetService,
    private val clipService: ClipService,
    private val jobService: JobService,
    private val storageService: StorageService,
    private val eventBus: EventBus,
) {
    @GetMapping("/projects")
    fun listProjects(): Map<String, List<ProjectView>> =
        mapOf("projects" to projectService.listProjects(WorkspaceContextHolder.currentWorkspaceId()))

    @PostMapping("/projects")
    fun createProject(@RequestBody(required = false) body: Map<String, Any?>?): Map<String, ProjectView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val name = InputNormalizer.asString(body?.get("name"), 80).trim().ifEmpty { "未命名项目" }
        val created = projectService.createProject(wsId, name)
        eventBus.publish(StudioEvent.projectUpdated(wsId, created.id))
        return mapOf("project" to created)
    }

    @DeleteMapping("/projects/{id}")
    fun deleteProject(@PathVariable("id") id: String): Map<String, Boolean> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("项目编号格式无效")
        if (!projectService.deleteProject(WorkspaceContextHolder.currentWorkspaceId(), id)) {
            throw ApiException.notFound("项目不存在")
        }
        return mapOf("ok" to true)
    }

    @GetMapping("/projects/{id}")
    fun getBundle(@PathVariable("id") id: String): ProjectBundleView =
        buildBundle(WorkspaceContextHolder.currentWorkspaceId(), id) ?: throw ApiException.notFound("项目不存在")

    @PutMapping("/projects/{id}/draft")
    fun saveDraft(
        @PathVariable("id") id: String,
        @RequestBody(required = false) body: Map<String, Any?>?,
    ): Map<String, Any?> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("项目编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val saved = projectService.saveDraft(wsId, id, InputNormalizer.asDraft(body))
            ?: throw ApiException.notFound("项目不存在")
        eventBus.publish(StudioEvent.projectUpdated(wsId, id))
        return linkedMapOf("project" to saved, "savedAt" to saved.draftSavedAt, "history" to projectService.listHistory(id))
    }

    @PutMapping("/projects/{id}/timeline")
    fun saveTimeline(
        @PathVariable("id") id: String,
        @RequestBody(required = false) body: Map<String, Any?>?,
    ): Map<String, ProjectView> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("项目编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val saved = projectService.saveTimeline(wsId, id, InputNormalizer.asTimeline(body))
            ?: throw ApiException.notFound("项目不存在")
        eventBus.publish(StudioEvent.projectUpdated(wsId, id))
        return mapOf("project" to saved)
    }

    @PostMapping("/projects/{id}/history/{historyId}/restore")
    fun restoreHistory(@PathVariable("id") id: String, @PathVariable("historyId") historyId: String): ProjectBundleView {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id) || !IdUtils.isValidId(historyId)) throw ApiException.badRequest("编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        projectService.requireProject(wsId, id)
        val draft = projectService.getHistoryDraft(id, historyId) ?: throw ApiException.notFound("未找到该历史版本")
        projectService.saveDraft(wsId, id, draft) ?: throw ApiException.notFound("项目不存在")
        eventBus.publish(StudioEvent.projectUpdated(wsId, id))
        return buildBundle(wsId, id)!!
    }

    @PostMapping("/projects/{id}/shots")
    fun addShot(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, ShotView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        projectService.requireProject(wsId, id)
        val count = projectService.listShots(id).size + 1
        val title = InputNormalizer.asString(body?.get("title"), 80).ifBlank { "分镜 $count" }
        val prompt = InputNormalizer.asString(body?.get("prompt"), 8000)
        val duration = InputNormalizer.asDouble(body?.get("durationSec"), 5.0).coerceIn(1.0, 60.0)
        val shot = projectService.addShot(id, title, prompt, duration)
        eventBus.publish(StudioEvent.projectUpdated(wsId, id))
        return mapOf("shot" to shot)
    }

    @PostMapping("/projects/{id}/shots/batch")
    fun batchAddShots(
        @PathVariable("id") id: String,
        @RequestBody(required = false) body: Map<String, Any?>?,
    ): Map<String, List<ShotView>> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        projectService.requireProject(wsId, id)
        val rawItems = (body?.get("items") as? List<*>).orEmpty().take(50)
        if (rawItems.isEmpty()) throw ApiException.badRequest("请提供至少一个分镜条目")
        val baseCount = projectService.listShots(id).size
        val created = rawItems.mapIndexed { idx, raw ->
            val item = raw as? Map<*, *>
            val title = InputNormalizer.asString(item?.get("title"), 80).ifBlank { "分镜 ${baseCount + idx + 1}" }
            val prompt = InputNormalizer.asString(item?.get("prompt"), 8000)
            val duration = InputNormalizer.asDouble(item?.get("durationSec"), 5.0).coerceIn(1.0, 60.0)
            projectService.addShot(id, title, prompt, duration)
        }
        eventBus.publish(StudioEvent.projectUpdated(wsId, id))
        return mapOf("shots" to created)
    }

    @DeleteMapping("/shots/{id}")
    fun deleteShot(@PathVariable("id") id: String): Map<String, Any> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("分镜编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val deleted = projectService.deleteShot(wsId, id) ?: throw ApiException.notFound("分镜不存在")
        eventBus.publish(StudioEvent.projectUpdated(wsId, deleted.projectId))
        return mapOf("ok" to true, "shot" to deleted)
    }

    @PostMapping("/shots/{id}/restore")
    fun restoreShot(@PathVariable("id") id: String): Map<String, ShotView> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("分镜编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val restored = projectService.restoreShot(wsId, id) ?: throw ApiException.notFound("未找到可恢复的分镜")
        eventBus.publish(StudioEvent.projectUpdated(wsId, restored.projectId))
        return mapOf("shot" to restored)
    }

    @PostMapping("/shots/{id}/keyframe")
    fun uploadKeyframe(
        @PathVariable("id") id: String,
        @RequestBody(required = false) body: Map<String, Any?>?,
    ): Map<String, ShotView?> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val shot = projectService.getShot(wsId, id) ?: throw ApiException.notFound("分镜不存在")
        val dataUrl = body?.get("dataUrl") as? String ?: throw ApiException.badRequest("未提供首帧图片数据")
        val decoded = DataUrlUtils.decode(dataUrl)
        if (decoded == null || !decoded.mime.startsWith("image/")) {
            throw ApiException.badRequest("首帧必须是有效的图片文件")
        }
        if (decoded.bytes.size > 15 * 1024 * 1024) throw ApiException.payloadTooLarge("首帧图片超过 15MB 上限")

        val relPath = "projects/${shot.projectId}/keyframes/kf-${shot.id}-${System.currentTimeMillis()}${DataUrlUtils.extForMime(decoded.mime)}"
        storageService.writeBytes(relPath, decoded.bytes)
        storageService.remove(shot.keyframePath)
        val updated = projectService.setShotKeyframe(shot.id, relPath)
        eventBus.publish(StudioEvent.projectUpdated(wsId, shot.projectId))
        return mapOf("shot" to updated)
    }

    @DeleteMapping("/shots/{id}/keyframe")
    fun clearKeyframe(@PathVariable("id") id: String): Map<String, ShotView?> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val shot = projectService.getShot(wsId, id) ?: throw ApiException.notFound("分镜不存在")
        storageService.remove(shot.keyframePath)
        val updated = projectService.setShotKeyframe(shot.id, null)
        eventBus.publish(StudioEvent.projectUpdated(wsId, shot.projectId))
        return mapOf("shot" to updated)
    }

    @PostMapping("/projects/{id}/audio")
    fun addAudio(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, AudioTrackView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        projectService.requireProject(wsId, id)
        val dataUrl = body?.get("dataUrl") as? String ?: throw ApiException.badRequest("未提供音频数据")
        val decoded = DataUrlUtils.decode(dataUrl) ?: throw ApiException.badRequest("音频不是有效的 Data URL")
        val audioLike = decoded.mime.startsWith("audio/") || decoded.mime == "video/mp4" || decoded.mime == "application/octet-stream"
        if (!audioLike) throw ApiException.badRequest("文件类型不是音频")
        if (decoded.bytes.size > 40 * 1024 * 1024) throw ApiException.payloadTooLarge("音频大小超过 40MB 上限")

        val relPath = "projects/$id/audio/${IdUtils.newId()}${DataUrlUtils.extForMime(decoded.mime)}"
        storageService.writeBytes(relPath, decoded.bytes)
        val audio = projectService.addAudio(id, InputNormalizer.asString(body["name"], 80), relPath)
        eventBus.publish(StudioEvent.projectUpdated(wsId, id))
        return mapOf("audio" to audio)
    }

    @DeleteMapping("/audio/{id}")
    fun deleteAudio(@PathVariable("id") id: String): Map<String, Boolean> {
        WorkspaceContextHolder.requireWritePermission()
        if (!IdUtils.isValidId(id)) throw ApiException.badRequest("音频编号格式无效")
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val removed = projectService.deleteAudio(wsId, id) ?: throw ApiException.notFound("音频轨道不存在")
        storageService.remove(removed.path)
        eventBus.publish(StudioEvent.projectUpdated(wsId, removed.projectId))
        return mapOf("ok" to true)
    }

    @PostMapping("/projects/{id}/master")
    fun muxMaster(@PathVariable("id") id: String, @RequestBody(required = false) body: Map<String, Any?>?): Map<String, JobView> {
        WorkspaceContextHolder.requireWritePermission()
        val wsId = WorkspaceContextHolder.currentWorkspaceId()
        val project = projectService.requireProject(wsId, id)
        val row = body.orEmpty()
        val timeline = row["timeline"]?.let { InputNormalizer.asTimeline(it) }
        val genIds = (row["generationIds"] as? List<*>).orEmpty()
            .map { InputNormalizer.asString(it, 80) }
            .filter { IdUtils.isValidId(it) }
        if ((timeline == null || timeline.clips.isEmpty()) && genIds.isEmpty()) {
            throw ApiException.badRequest("请先选择要合成的分镜成片")
        }
        val audioId = InputNormalizer.asString(row["audioId"], 80).takeIf { IdUtils.isValidId(it) }
        val payload = if (timeline != null && timeline.clips.isNotEmpty()) {
            mapOf("timeline" to timeline)
        } else if (audioId != null) {
            mapOf("generationIds" to genIds, "audioId" to audioId)
        } else {
            mapOf("generationIds" to genIds)
        }

        val job = jobService.enqueueLocal(project.workspaceId, id, null, null, "mux", payload, JobSchedulerService.LOCAL_TIMEOUT_MS)
        eventBus.publish(StudioEvent.jobUpdated(wsId, id, job.id, job.state))
        return mapOf("job" to job)
    }

    private fun buildBundle(workspaceId: String, projectId: String): ProjectBundleView? {
        if (!IdUtils.isValidId(projectId)) throw ApiException.badRequest("项目编号格式无效")
        val project = projectService.getProject(workspaceId, projectId) ?: return null
        val series = seriesService.getOrDefault(workspaceId, project.seriesId)
        return ProjectBundleView(
            series = series,
            episodes = projectService.listEpisodesBySeries(workspaceId, series.id),
            project = project,
            shots = projectService.listShots(projectId),
            generations = jobService.listGenerationsByProject(projectId),
            jobs = jobService.listJobsByProject(projectId),
            audio = projectService.listAudio(projectId),
            masters = projectService.listMasters(projectId),
            assets = assetService.list(workspaceId, series.id),
            clips = clipService.listBySeries(workspaceId, series.id),
            history = projectService.listHistory(projectId),
        )
    }
}
