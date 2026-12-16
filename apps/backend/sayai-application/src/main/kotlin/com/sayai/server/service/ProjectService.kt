package com.sayai.server.service

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper
import com.sayai.server.common.exception.ApiException
import com.sayai.server.common.util.IdUtils
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.domain.dto.*
import com.sayai.server.domain.entity.*
import com.sayai.server.domain.mapper.*
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

@Service
class ProjectService(
    private val projectMapper: ProjectMapper,
    private val shotMapper: ShotMapper,
    private val audioTrackMapper: AudioTrackMapper,
    private val masterMapper: MasterMapper,
    private val draftHistoryMapper: DraftHistoryMapper,
    private val generationMapper: GenerationMapper,
    private val jobMapper: JobMapper,
    private val seriesService: SeriesService,
) {
    fun listProjects(workspaceId: String): List<ProjectView> =
        projectMapper.selectList(
            QueryWrapper<ProjectEntity>().eq("workspace_id", workspaceId).orderByDesc("updated_at"),
        ).map { it.toView() }

    fun listEpisodesBySeries(workspaceId: String, seriesId: String): List<ProjectView> =
        projectMapper.selectList(
            QueryWrapper<ProjectEntity>()
                .eq("workspace_id", workspaceId)
                .eq("series_id", seriesId)
                .orderByAsc("episode_number")
                .orderByAsc("created_at"),
        ).map { it.toView() }

    fun listEpisodeSummariesBySeries(workspaceId: String, seriesId: String): List<EpisodeSummaryView> =
        listEpisodesBySeries(workspaceId, seriesId).map { ep ->
            val shotCount = shotMapper.countActiveByProject(ep.id)
            val masterCount = masterMapper.countByProject(ep.id)
            val latestMaster = masterMapper.findLatestMasterPathByProject(ep.id)
            val keyframe = shotMapper.findFirstKeyframeByProject(ep.id)
            val previewImage = keyframe ?: generationMapper.findLatestLastFrameByProject(ep.id)
            val previewVideo = latestMaster ?: generationMapper.findLatestPreviewVideoByProject(ep.id)
            EpisodeSummaryView(
                id = ep.id,
                workspaceId = ep.workspaceId,
                seriesId = ep.seriesId,
                episodeNumber = ep.episodeNumber,
                name = ep.name,
                freePrompt = ep.freePrompt,
                directorScript = ep.directorScript,
                voiceoverScript = ep.voiceoverScript,
                scenes = ep.scenes,
                camera = ep.camera,
                delivery = ep.delivery,
                timeline = ep.timeline,
                draftSavedAt = ep.draftSavedAt,
                createdAt = ep.createdAt,
                updatedAt = ep.updatedAt,
                shotCount = shotCount,
                masterCount = masterCount,
                latestMasterPath = latestMaster,
                previewImagePath = previewImage,
                previewVideoPath = previewVideo,
            )
        }

    fun getProject(workspaceId: String?, projectId: String?): ProjectView? {
        if (!IdUtils.isValidId(projectId)) return null
        val entity = projectMapper.selectById(projectId) ?: return null
        if (workspaceId != null && entity.workspaceId != workspaceId) return null
        return entity.toView()
    }

    fun requireProject(workspaceId: String, projectId: String?): ProjectView {
        if (!IdUtils.isValidId(projectId)) throw ApiException.badRequest("项目编号格式无效")
        return getProject(workspaceId, projectId) ?: throw ApiException.notFound("项目不存在")
    }

    @Transactional
    fun createProject(
        workspaceId: String,
        name: String?,
        seriesId: String? = null,
        delivery: DeliverySpec? = null,
        freePrompt: String? = null,
    ): ProjectView {
        val targetSeries = seriesService.getOrDefault(workspaceId, seriesId)
        val nextEp = (projectMapper.findMaxEpisodeNumber(targetSeries.id) ?: 0) + 1
        val now = System.currentTimeMillis()
        val entity = ProjectEntity(
            id = IdUtils.newId(),
            workspaceId = workspaceId,
            seriesId = targetSeries.id,
            episodeNumber = nextEp,
            name = name?.takeIf { it.isNotBlank() } ?: "未命名项目",
            freePrompt = freePrompt.orEmpty(),
            directorScript = "",
            voiceoverScript = "",
            scenesJson = "[]",
            cameraJson = null,
            deliveryJson = JsonUtils.toJson(delivery ?: DeliverySpec.defaults()),
            timelineJson = JsonUtils.toJson(TimelineConfig.empty()),
            createdAt = now,
            updatedAt = now,
        )
        projectMapper.insert(entity)
        return entity.toView()
    }

    @Transactional
    fun deleteProject(workspaceId: String, projectId: String): Boolean {
        val existing = projectMapper.selectById(projectId) ?: return false
        if (existing.workspaceId != workspaceId) return false
        draftHistoryMapper.delete(QueryWrapper<DraftHistoryEntity>().eq("project_id", projectId))
        masterMapper.delete(QueryWrapper<MasterEntity>().eq("project_id", projectId))
        audioTrackMapper.delete(QueryWrapper<AudioTrackEntity>().eq("project_id", projectId))
        jobMapper.delete(QueryWrapper<JobEntity>().eq("project_id", projectId))
        generationMapper.delete(QueryWrapper<GenerationEntity>().eq("project_id", projectId))
        shotMapper.delete(QueryWrapper<ShotEntity>().eq("project_id", projectId))
        projectMapper.deleteById(projectId)
        return true
    }

    @Transactional
    fun saveDraft(workspaceId: String, projectId: String, draft: DraftInput): ProjectView? {
        val existing = projectMapper.selectById(projectId) ?: return null
        if (existing.workspaceId != workspaceId) return null
        val now = System.currentTimeMillis()
        val timeline = draft.timeline
            ?: JsonUtils.fromJson(existing.timelineJson, TimelineConfig::class.java, TimelineConfig.empty())

        projectMapper.update(
            null,
            UpdateWrapper<ProjectEntity>()
                .eq("id", projectId)
                .set("name", draft.name)
                .set("free_prompt", draft.freePrompt)
                .set("director_script", draft.directorScript)
                .set("voiceover_script", draft.voiceoverScript)
                .set("scenes_json", JsonUtils.toJson(draft.scenes))
                .set("camera_json", draft.camera?.let { JsonUtils.toJson(it) })
                .set("delivery_json", JsonUtils.toJson(draft.delivery))
                .set("timeline_json", JsonUtils.toJson(timeline))
                .set("draft_saved_at", now)
                .set("updated_at", now),
        )

        for (shot in draft.shots) {
            val shotEntity = shotMapper.selectById(shot.id) ?: continue
            if (shotEntity.projectId != projectId || shotEntity.deletedAt != null) continue
            val refs = shot.assetRefs?.takeIf { it.isNotEmpty() } ?: shot.assetIds.map { ShotAssetRef(it, null) }
            shotMapper.update(
                null,
                UpdateWrapper<ShotEntity>()
                    .eq("id", shot.id)
                    .set("order_index", shot.orderIndex)
                    .set("title", shot.title)
                    .set("prompt", shot.prompt)
                    .set("note", shot.note)
                    .set("duration_sec", shot.durationSec)
                    .set("camera_json", shot.camera?.let { JsonUtils.toJson(it) })
                    .set("scene_id", shot.sceneId)
                    .set("asset_ids_json", JsonUtils.toJson(shot.assetIds))
                    .set("asset_refs_json", JsonUtils.toJson(refs))
                    .set("motion_mode", shot.motionMode ?: "video")
                    .set("updated_at", now),
            )
        }

        val lastSaved = draftHistoryMapper.findLastSavedAt(projectId)
        if (lastSaved == null || now - lastSaved >= 20_000L) {
            draftHistoryMapper.insert(
                DraftHistoryEntity(
                    id = IdUtils.newId(),
                    projectId = projectId,
                    savedAt = now,
                    summary = "${draft.name} · ${draft.shots.size} 镜",
                    draftJson = JsonUtils.toJson(draft),
                ),
            )
            draftHistoryMapper.trimHistoryToThirty(projectId)
        }
        return projectMapper.selectById(projectId).toView()
    }

    fun saveTimeline(workspaceId: String?, projectId: String, timeline: TimelineConfig): ProjectView? {
        val existing = projectMapper.selectById(projectId) ?: return null
        if (workspaceId != null && existing.workspaceId != workspaceId) return null
        existing.timelineJson = JsonUtils.toJson(timeline)
        existing.updatedAt = System.currentTimeMillis()
        projectMapper.updateById(existing)
        return existing.toView()
    }

    fun updateProjectScripts(projectId: String, directorScript: String? = null, voiceoverScript: String? = null): ProjectView? {
        val existing = projectMapper.selectById(projectId) ?: return null
        if (directorScript != null) existing.directorScript = directorScript
        if (voiceoverScript != null) existing.voiceoverScript = voiceoverScript
        existing.updatedAt = System.currentTimeMillis()
        projectMapper.updateById(existing)
        return existing.toView()
    }

    fun listHistory(projectId: String): List<DraftHistoryEntryView> =
        draftHistoryMapper.selectList(
            QueryWrapper<DraftHistoryEntity>().eq("project_id", projectId).orderByDesc("saved_at").last("LIMIT 30"),
        ).map { DraftHistoryEntryView(it.id.orEmpty(), it.savedAt ?: 0L, it.summary.orEmpty()) }

    fun getHistoryDraft(projectId: String, historyId: String): DraftInput? {
        val row = draftHistoryMapper.selectOne(
            QueryWrapper<DraftHistoryEntity>().eq("id", historyId).eq("project_id", projectId),
        ) ?: return null
        return JsonUtils.fromJson(row.draftJson, DraftInput::class.java, null)
    }

    fun listShots(projectId: String): List<ShotView> =
        shotMapper.selectList(
            QueryWrapper<ShotEntity>()
                .eq("project_id", projectId)
                .isNull("deleted_at")
                .orderByAsc("order_index")
                .orderByAsc("created_at"),
        ).map { it.toView() }

    fun getShot(workspaceId: String?, shotId: String?): ShotView? {
        if (!IdUtils.isValidId(shotId)) return null
        val shot = shotMapper.selectById(shotId) ?: return null
        if (shot.deletedAt != null) return null
        if (workspaceId != null) {
            val project = projectMapper.selectById(shot.projectId) ?: return null
            if (project.workspaceId != workspaceId) return null
        }
        return shot.toView()
    }

    @Transactional
    fun addShot(
        projectId: String,
        title: String? = null,
        prompt: String = "",
        durationSec: Double = 5.0,
        assetIds: List<String> = emptyList(),
        note: String = "",
        camera: CameraPath? = null,
        sceneId: String? = null,
        motionMode: String? = "video",
    ): ShotView {
        val now = System.currentTimeMillis()
        val nextOrder = shotMapper.findMaxOrderIndex(projectId)?.plus(1) ?: 0
        val refs = assetIds.map { ShotAssetRef(it, null) }
        val shot = ShotEntity(
            id = IdUtils.newId(),
            projectId = projectId,
            orderIndex = nextOrder,
            title = title?.takeIf { it.isNotBlank() } ?: "分镜 ${nextOrder + 1}",
            prompt = prompt,
            note = note,
            durationSec = durationSec,
            cameraJson = camera?.let { JsonUtils.toJson(it) },
            sceneId = sceneId,
            assetIdsJson = JsonUtils.toJson(assetIds),
            assetRefsJson = JsonUtils.toJson(refs),
            motionMode = if (motionMode == "ken_burns") "ken_burns" else "video",
            createdAt = now,
            updatedAt = now,
        )
        shotMapper.insert(shot)
        projectMapper.selectById(projectId)?.let {
            it.updatedAt = now
            projectMapper.updateById(it)
        }
        return shot.toView()
    }

    fun setShotKeyframe(shotId: String, keyframePath: String?): ShotView? {
        val shot = shotMapper.selectById(shotId) ?: return null
        if (shot.deletedAt != null) return null
        shotMapper.update(
            null,
            UpdateWrapper<ShotEntity>()
                .eq("id", shotId)
                .set("keyframe_path", keyframePath)
                .set("updated_at", System.currentTimeMillis()),
        )
        return shotMapper.selectById(shotId).toView()
    }

    @Transactional
    fun deleteShot(workspaceId: String, shotId: String): ShotView? {
        val existing = getShot(workspaceId, shotId) ?: return null
        val now = System.currentTimeMillis()
        shotMapper.update(
            null,
            UpdateWrapper<ShotEntity>().eq("id", shotId).set("deleted_at", now).set("updated_at", now),
        )
        val remaining = shotMapper.selectList(
            QueryWrapper<ShotEntity>()
                .eq("project_id", existing.projectId)
                .isNull("deleted_at")
                .orderByAsc("order_index")
                .orderByAsc("created_at"),
        )
        remaining.forEachIndexed { index, item ->
            item.orderIndex = index
            shotMapper.updateById(item)
        }
        projectMapper.selectById(existing.projectId)?.let {
            it.updatedAt = now
            projectMapper.updateById(it)
        }
        return existing
    }

    @Transactional
    fun restoreShot(workspaceId: String, shotId: String): ShotView? {
        val deleted = shotMapper.selectById(shotId) ?: return null
        if (deleted.deletedAt == null) return null
        val project = projectMapper.selectById(deleted.projectId) ?: return null
        if (project.workspaceId != workspaceId) return null

        val active = shotMapper.selectList(
            QueryWrapper<ShotEntity>()
                .eq("project_id", project.id)
                .isNull("deleted_at")
                .orderByAsc("order_index")
                .orderByAsc("created_at"),
        )
        val insertIndex = (deleted.orderIndex ?: 0).coerceIn(0, active.size)
        val now = System.currentTimeMillis()
        // 显式将软删除时间戳列重置为空值以恢复分镜可见性
        shotMapper.update(
            null,
            UpdateWrapper<ShotEntity>().eq("id", shotId).set("deleted_at", null).set("updated_at", now),
        )

        val merged = active.toMutableList().apply { add(insertIndex, deleted) }
        merged.forEachIndexed { idx, item ->
            shotMapper.update(null, UpdateWrapper<ShotEntity>().eq("id", item.id).set("order_index", idx))
        }
        project.updatedAt = now
        projectMapper.updateById(project)
        return shotMapper.selectById(shotId).toView()
    }

    fun setSelectedGeneration(workspaceId: String, shotId: String, generationId: String): Boolean {
        if (getShot(workspaceId, shotId) == null) return false
        val gen = generationMapper.selectById(generationId) ?: return false
        if (gen.shotId != shotId) return false
        shotMapper.update(
            null,
            UpdateWrapper<ShotEntity>()
                .eq("id", shotId)
                .set("selected_generation_id", generationId)
                .set("updated_at", System.currentTimeMillis()),
        )
        return true
    }

    fun listAudio(projectId: String): List<AudioTrackView> =
        audioTrackMapper.selectList(
            QueryWrapper<AudioTrackEntity>().eq("project_id", projectId).orderByDesc("created_at"),
        ).map { it.toView() }

    fun getAudio(workspaceId: String?, audioId: String): AudioTrackView? {
        val audio = audioTrackMapper.selectById(audioId) ?: return null
        if (workspaceId != null && getProject(workspaceId, audio.projectId) == null) return null
        return audio.toView()
    }

    fun addAudio(projectId: String, name: String?, relPath: String): AudioTrackView {
        val entity = AudioTrackEntity(
            id = IdUtils.newId(),
            projectId = projectId,
            name = name?.takeIf { it.isNotBlank() } ?: "口播音频",
            path = relPath,
            createdAt = System.currentTimeMillis(),
        )
        audioTrackMapper.insert(entity)
        return entity.toView()
    }

    fun deleteAudio(workspaceId: String, audioId: String): AudioTrackView? {
        val existing = getAudio(workspaceId, audioId) ?: return null
        audioTrackMapper.deleteById(audioId)
        return existing
    }

    fun listMasters(projectId: String): List<MasterView> =
        masterMapper.selectList(
            QueryWrapper<MasterEntity>().eq("project_id", projectId).orderByDesc("created_at"),
        ).map { it.toView() }

    fun addMaster(projectId: String, relPath: String, generationIds: List<String>, audioId: String?): MasterView {
        val entity = MasterEntity(
            id = IdUtils.newId(),
            projectId = projectId,
            path = relPath,
            generationIdsJson = JsonUtils.toJson(generationIds),
            audioId = audioId,
            createdAt = System.currentTimeMillis(),
        )
        masterMapper.insert(entity)
        return entity.toView()
    }
}
