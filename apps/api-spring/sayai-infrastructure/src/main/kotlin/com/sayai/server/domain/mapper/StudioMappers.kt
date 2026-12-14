package com.sayai.server.domain.mapper

import com.baomidou.mybatisplus.core.mapper.BaseMapper
import com.sayai.server.domain.entity.*
import org.apache.ibatis.annotations.*

@Mapper interface UserMapper : BaseMapper<UserEntity>
@Mapper interface WorkspaceMapper : BaseMapper<WorkspaceEntity>
@Mapper interface WorkspaceMemberMapper : BaseMapper<WorkspaceMemberEntity>
@Mapper interface ProviderSettingMapper : BaseMapper<ProviderSettingEntity>
@Mapper interface SeriesMapper : BaseMapper<SeriesEntity>
@Mapper interface AudioTrackMapper : BaseMapper<AudioTrackEntity>
@Mapper interface ReusableClipMapper : BaseMapper<ReusableClipEntity>
@Mapper interface PromptPresetMapper : BaseMapper<PromptPresetEntity>
@Mapper interface CameraPresetMapper : BaseMapper<CameraPresetEntity>

@Mapper
interface ProjectMapper : BaseMapper<ProjectEntity> {
    @Select("SELECT MAX(episode_number) FROM projects WHERE series_id = #{seriesId}")
    fun findMaxEpisodeNumber(@Param("seriesId") seriesId: String): Int?
}

@Mapper
interface ShotMapper : BaseMapper<ShotEntity> {
    @Select("SELECT MAX(order_index) FROM shots WHERE project_id = #{projectId} AND deleted_at IS NULL")
    fun findMaxOrderIndex(@Param("projectId") projectId: String): Int?

    @Select("SELECT COUNT(*) FROM shots WHERE project_id = #{projectId} AND deleted_at IS NULL")
    fun countActiveByProject(@Param("projectId") projectId: String): Int

    @Select("SELECT keyframe_path FROM shots WHERE project_id = #{projectId} AND deleted_at IS NULL AND keyframe_path IS NOT NULL AND keyframe_path != '' ORDER BY order_index ASC LIMIT 1")
    fun findFirstKeyframeByProject(@Param("projectId") projectId: String): String?

    @Update("UPDATE shots SET selected_generation_id = COALESCE(selected_generation_id, #{generationId}), updated_at = #{now} WHERE id = #{shotId}")
    fun assignSelectedGenerationIfEmpty(
        @Param("shotId") shotId: String,
        @Param("generationId") generationId: String,
        @Param("now") now: Long,
    ): Int
}

@Mapper
interface AssetMapper : BaseMapper<AssetEntity> {
    @Select("SELECT * FROM assets WHERE workspace_id = #{workspaceId} AND (series_id = #{seriesId} OR series_id IS NULL) ORDER BY updated_at DESC")
    fun listByWorkspaceAndSeries(
        @Param("workspaceId") workspaceId: String,
        @Param("seriesId") seriesId: String,
    ): List<AssetEntity>
}

@Mapper
interface GenerationMapper : BaseMapper<GenerationEntity> {
    @Select("SELECT MAX(version_index) FROM generations WHERE shot_id = #{shotId}")
    fun findMaxVersionIndex(@Param("shotId") shotId: String): Int?

    @Select("SELECT last_frame_path FROM generations WHERE project_id = #{projectId} AND last_frame_path IS NOT NULL AND last_frame_path != '' ORDER BY created_at DESC LIMIT 1")
    fun findLatestLastFrameByProject(@Param("projectId") projectId: String): String?

    @Select("SELECT COALESCE(delivery_path, video_path) FROM generations WHERE project_id = #{projectId} AND COALESCE(delivery_path, video_path) IS NOT NULL ORDER BY created_at DESC LIMIT 1")
    fun findLatestPreviewVideoByProject(@Param("projectId") projectId: String): String?

    @Select("SELECT * FROM generations WHERE shot_id = #{shotId} AND status = 'succeeded' AND (video_path IS NOT NULL OR remote_video_url IS NOT NULL) ORDER BY version_index DESC LIMIT 1")
    fun findLatestSucceededForShot(@Param("shotId") shotId: String): GenerationEntity?
}

@Mapper
interface JobMapper : BaseMapper<JobEntity> {
    @Select("SELECT * FROM jobs WHERE state IN ('queued', 'retry', 'polling', 'awaiting_callback') ORDER BY created_at ASC LIMIT #{limit}")
    fun listDueJobs(@Param("limit") limit: Int): List<JobEntity>

    @Update("UPDATE jobs SET state = CASE WHEN provider_task_id IS NOT NULL THEN 'polling' ELSE 'queued' END, next_run_at = #{now}, updated_at = #{now} WHERE state = 'running'")
    fun resetInterrupted(@Param("now") now: Long): Int

    // 乐观条件更新保证多节点同时扫描队列时只有一个执行器能推进为 running，同时顺延排队后的超时时间
    @Update("UPDATE jobs SET state = 'running', attempt = attempt + 1, timeout_at = CASE WHEN timeout_at < #{newTimeoutAt} THEN #{newTimeoutAt} ELSE timeout_at END, updated_at = #{now} WHERE id = #{id} AND state IN ('queued', 'retry') AND next_run_at <= #{now}")
    fun claimRun(@Param("id") id: String, @Param("now") now: Long, @Param("newTimeoutAt") newTimeoutAt: Long): Int

    @Update("UPDATE jobs SET poll_after = #{nextPollAfter}, updated_at = #{now} WHERE id = #{id} AND state = 'polling' AND poll_after <= #{now}")
    fun claimPoll(@Param("id") id: String, @Param("now") now: Long, @Param("nextPollAfter") nextPollAfter: Long): Int
}

@Mapper
interface MasterMapper : BaseMapper<MasterEntity> {
    @Select("SELECT COUNT(*) FROM masters WHERE project_id = #{projectId}")
    fun countByProject(@Param("projectId") projectId: String): Int

    @Select("SELECT path FROM masters WHERE project_id = #{projectId} ORDER BY created_at DESC LIMIT 1")
    fun findLatestMasterPathByProject(@Param("projectId") projectId: String): String?
}

@Mapper
interface DraftHistoryMapper : BaseMapper<DraftHistoryEntity> {
    @Select("SELECT saved_at FROM draft_history WHERE project_id = #{projectId} ORDER BY saved_at DESC LIMIT 1")
    fun findLastSavedAt(@Param("projectId") projectId: String): Long?

    @Delete("DELETE FROM draft_history WHERE project_id = #{projectId} AND id NOT IN (SELECT id FROM (SELECT id FROM draft_history WHERE project_id = #{projectId} ORDER BY saved_at DESC LIMIT 30) recent_rows)")
    fun trimHistoryToThirty(@Param("projectId") projectId: String): Int
}
