package com.sayai.server.service

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper
import com.sayai.server.common.DomainConstants
import com.sayai.server.common.context.UserPrincipal
import com.sayai.server.common.context.WorkspaceRole
import com.sayai.server.common.exception.ApiException
import com.sayai.server.common.util.IdUtils
import com.sayai.server.common.util.JsonUtils
import com.sayai.server.domain.dto.DeliverySpec
import com.sayai.server.domain.dto.WorkspaceView
import com.sayai.server.domain.dto.toView
import com.sayai.server.domain.entity.*
import com.sayai.server.domain.mapper.*
import com.sayai.server.security.JwtTokenProvider
import jakarta.annotation.PostConstruct
import java.util.Locale
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

@Service
class WorkspaceBootstrapService(
    private val workspaceMapper: WorkspaceMapper,
    private val seriesMapper: SeriesMapper,
    private val assetMapper: AssetMapper,
    private val promptPresetMapper: PromptPresetMapper,
    private val cameraPresetMapper: CameraPresetMapper,
) {
    private data class BuiltinStyle(val key: String, val name: String, val description: String)
    private data class BuiltinPrompt(val key: String, val name: String, val category: String, val description: String, val content: String)
    private data class BuiltinCamera(
        val key: String,
        val name: String,
        val move: String,
        val speed: String,
        val amplitude: String,
        val promptSuffix: String,
        val description: String,
    )

    @PostConstruct
    fun ensureDefaultWorkspaceSeeded() {
        val now = System.currentTimeMillis()
        if (workspaceMapper.selectById(DomainConstants.DEFAULT_WORKSPACE_ID) == null) {
            workspaceMapper.insert(
                WorkspaceEntity(
                    id = DomainConstants.DEFAULT_WORKSPACE_ID,
                    name = "默认工作空间",
                    slug = "local",
                    createdAt = now,
                    updatedAt = now,
                ),
            )
        }
        seedWorkspaceTemplates(DomainConstants.DEFAULT_WORKSPACE_ID, isDefaultLocal = true)
    }

    @Transactional
    fun seedWorkspaceTemplates(workspaceId: String, isDefaultLocal: Boolean): SeriesEntity {
        val now = System.currentTimeMillis()
        var defaultSeries = seriesMapper.selectOne(
            QueryWrapper<SeriesEntity>()
                .eq("workspace_id", workspaceId)
                .orderByAsc("created_at")
                .last("LIMIT 1"),
        )
        if (defaultSeries == null) {
            defaultSeries = SeriesEntity(
                id = if (isDefaultLocal) DomainConstants.DEFAULT_SERIES_ID else IdUtils.newId(),
                workspaceId = workspaceId,
                name = "默认剧目",
                logline = "",
                stylePrompt = "",
                defaultDeliveryJson = JsonUtils.toJson(DeliverySpec.defaults()),
                createdAt = now,
                updatedAt = now,
            )
            seriesMapper.insert(defaultSeries)
        }

        val styleCount = assetMapper.selectCount(
            QueryWrapper<AssetEntity>().eq("workspace_id", workspaceId).eq("kind", "style"),
        )
        if (styleCount == 0L) {
            BUILTIN_STYLES.forEachIndexed { idx, item ->
                val ts = now - idx * 1000L
                assetMapper.insert(
                    AssetEntity(
                        id = if (isDefaultLocal) item.key else IdUtils.newId(),
                        workspaceId = workspaceId,
                        seriesId = null,
                        kind = "style",
                        name = item.name,
                        description = item.description,
                        anglesJson = "[]",
                        variantsJson = "[]",
                        createdAt = ts,
                        updatedAt = ts,
                    ),
                )
            }
        }

        val promptCount = promptPresetMapper.selectCount(QueryWrapper<PromptPresetEntity>().eq("workspace_id", workspaceId))
        if (promptCount == 0L) {
            BUILTIN_PROMPTS.forEachIndexed { idx, item ->
                val ts = now - idx * 1000L
                promptPresetMapper.insert(
                    PromptPresetEntity(
                        id = if (isDefaultLocal) item.key else IdUtils.newId(),
                        workspaceId = workspaceId,
                        name = item.name,
                        category = item.category,
                        content = item.content,
                        description = item.description,
                        createdAt = ts,
                        updatedAt = ts,
                    ),
                )
            }
        }

        val cameraCount = cameraPresetMapper.selectCount(QueryWrapper<CameraPresetEntity>().eq("workspace_id", workspaceId))
        if (cameraCount == 0L) {
            BUILTIN_CAMERAS.forEachIndexed { idx, item ->
                val ts = now - idx * 1000L
                cameraPresetMapper.insert(
                    CameraPresetEntity(
                        id = if (isDefaultLocal) item.key else IdUtils.newId(),
                        workspaceId = workspaceId,
                        name = item.name,
                        move = item.move,
                        speed = item.speed,
                        amplitude = item.amplitude,
                        promptSuffix = item.promptSuffix,
                        description = item.description,
                        createdAt = ts,
                        updatedAt = ts,
                    ),
                )
            }
        }
        return defaultSeries
    }

    companion object {
        private val BUILTIN_STYLES = listOf(
            BuiltinStyle("style_guoman_3d_xianxia_cg", "3D 国漫番剧·玄幻史诗 CG", "高品质 3D 国漫 CG 渲染，东方写实角色骨相，通透肤质与精细服饰纹理，冷青云海配暖金侧逆体积光，浅景深电影构图。"),
            BuiltinStyle("style_anime_xuanhuan_2d", "精品 2D 动漫·玄幻国漫番剧", "高精度 2D 番剧原画画风，清晰二次元线稿与赛璐璐厚涂光影结合，东方奇幻色彩层次与剧场版视觉质感。"),
            BuiltinStyle("style_ue5_dark_xuanhuan", "UE5 3D 国漫·暗黑玄幻史诗", "虚幻引擎级 3D 暗调史诗渲染，精细角色发丝与布料材质，冷青薄雾与高反差侧逆光，富含空气微尘粒子。"),
            BuiltinStyle("style_ue5_warm_xianxia", "UE5 3D 漫剧·修仙暖金光影", "古风 3D 动漫渲染，柔和玉质肤感与刺绣丝绸服饰，室内暖金丁达尔体积光束与暗调古殿景深背景。"),
            BuiltinStyle("style_live_action_epic", "电影实拍写实·硬核科幻神话", "宽银幕电影实拍质感，自然物理光影与胶片微颗粒，真实皮肤与环境纹理，克制沉稳的高动态范围色调。"),
            BuiltinStyle("style_cyberpunk_impasto", "国漫厚涂·赛博朋克霓虹", "影视级厚涂赛博朋克构图，冷青与洋红霓虹强反差布光，雨夜地面反光与精细机械结构。"),
            BuiltinStyle("style_ink_wuxia_2d", "东方水墨 2D·古风武侠动画", "新国风 2D 水墨动画质感，工笔人物线稿融合写意山水泼墨，宣纸暖灰与青绿低饱和色调，局部朱砂鎏金点缀。"),
        )

        private val BUILTIN_PROMPTS = listOf(
            BuiltinPrompt("prompt_cinematic_lighting", "电影感体积光与景深", "lighting", "增强主体立体感与环境氛围。", "电影级明暗对比布光，侧逆体积光勾勒轮廓，空气悬浮微尘，浅景深背景虚化"),
            BuiltinPrompt("prompt_emotional_closeup", "人物情绪特写", "scene", "聚焦角色微表情与眼神变化。", "中近景特写构图，眼神光清晰通透，面部神态克制富有张力，主体稳居视觉中心"),
            BuiltinPrompt("prompt_action_clash", "高速动作交锋", "action", "适用于高动态爆发分镜。", "高动态动作瞬间，衣袂翻飞与气流尘浪扩散，适度运动模糊强化冲击感"),
            BuiltinPrompt("prompt_establishing_empty", "宏大空镜建立镜头", "scene", "用于开场或转场交代空间。", "广角远景建立镜头，空间纵深层次分明，云雾与环境光线平稳流动"),
            BuiltinPrompt("prompt_quality_boost", "高精细节与纯净画面", "quality", "通用画质增强尾缀。", "超清材质纹理细节，光影过渡自然，画面纯净无文字与水印"),
            BuiltinPrompt("prompt_negative_clean", "通用画面稳定性约束", "negative", "减少角色形变与画面闪烁。", "保持人物五官、服装与发型前后一致，画面稳定无闪烁，不出现任何字幕标志"),
        )

        private val BUILTIN_CAMERAS = listOf(
            BuiltinCamera("camera_slow_push_closeup", "缓慢推进·情绪聚焦", "push", "slow", "small", "镜头平稳缓慢向前推进至角色近景，聚焦神态变化", "适合独白与情绪递进镜头。"),
            BuiltinCamera("camera_slow_pull_reveal", "缓慢拉远·空间揭示", "pull", "slow", "large", "镜头缓缓向后拉远，由局部细节逐步展露宏大全景", "适合结尾留白或揭示场景。"),
            BuiltinCamera("camera_orbit_epic", "环绕镜头·高光定格", "orbit", "medium", "medium", "镜头以主体为圆心平滑环绕运镜，凸显空间层次", "适合主角登场或重要道具亮相。"),
            BuiltinCamera("camera_truck_follow", "横移跟拍·行进叙事", "truck_right", "medium", "medium", "镜头向右平稳横移跟拍角色行进，前后景自然视差掠过", "适合人物行走或街道穿梭。"),
            BuiltinCamera("camera_static_dialogue", "固定机位·沉稳对话", "static", "slow", "small", "机位稳固不动，保持构图稳定，突出人物表演细节", "适合双人对峙或冷静对话。"),
            BuiltinCamera("camera_tilt_up_awe", "低机位上仰·压迫与敬畏", "tilt_up", "slow", "medium", "镜头自下而上缓慢仰摇，呈现高大建筑或主体的气势", "适合仰望巨型建筑或强敌登场。"),
        )
    }
}

@Service
class AuthService(
    private val userMapper: UserMapper,
    private val workspaceMapper: WorkspaceMapper,
    private val memberMapper: WorkspaceMemberMapper,
    private val bootstrapService: WorkspaceBootstrapService,
    private val passwordEncoder: PasswordEncoder,
    private val jwtTokenProvider: JwtTokenProvider,
) {
    data class UserView(val id: String, val email: String, val username: String, val defaultWorkspaceId: String?, val createdAt: Long)
    data class AuthResult(val token: String?, val user: UserView, val workspaces: List<WorkspaceView>)

    @Transactional
    fun register(email: String?, username: String?, rawPassword: String?, workspaceName: String?): AuthResult {
        val normalizedEmail = email?.trim()?.lowercase(Locale.ROOT).orEmpty()
        if (normalizedEmail.isEmpty() || "@" !in normalizedEmail) {
            throw ApiException.badRequest("请输入有效的邮箱地址")
        }
        if (rawPassword == null || rawPassword.length < 6) {
            throw ApiException.badRequest("登录密码长度至少需要 6 位")
        }
        if (userMapper.selectCount(QueryWrapper<UserEntity>().eq("email", normalizedEmail)) > 0) {
            throw ApiException.conflict("该邮箱已注册账号")
        }

        val now = System.currentTimeMillis()
        val userId = IdUtils.newId()
        val wsId = "ws_${IdUtils.newId().replace("-", "").take(16)}"
        val cleanUsername = username?.trim()?.takeIf { it.isNotEmpty() }?.let { IdUtils.trimToMax(it, 60) }
            ?: normalizedEmail.substringBefore('@')

        workspaceMapper.insert(
            WorkspaceEntity(
                id = wsId,
                name = workspaceName?.trim()?.takeIf { it.isNotEmpty() }?.let { IdUtils.trimToMax(it, 80) }
                    ?: "$cleanUsername 的工作室",
                slug = "ws-${wsId.substring(3, 13)}",
                ownerUserId = userId,
                createdAt = now,
                updatedAt = now,
            ),
        )

        val user = UserEntity(
            id = userId,
            email = normalizedEmail,
            username = cleanUsername,
            passwordHash = passwordEncoder.encode(rawPassword),
            defaultWorkspaceId = wsId,
            status = "ACTIVE",
            createdAt = now,
            updatedAt = now,
        )
        userMapper.insert(user)

        memberMapper.insert(
            WorkspaceMemberEntity(
                id = IdUtils.newId(),
                workspaceId = wsId,
                userId = userId,
                role = WorkspaceRole.OWNER.name,
                createdAt = now,
            ),
        )

        bootstrapService.seedWorkspaceTemplates(wsId, isDefaultLocal = false)
        return issueAuthResult(user)
    }

    fun login(email: String?, rawPassword: String?): AuthResult {
        val normalizedEmail = email?.trim()?.lowercase(Locale.ROOT).orEmpty()
        val user = userMapper.selectOne(QueryWrapper<UserEntity>().eq("email", normalizedEmail))
        if (user == null || rawPassword == null || !passwordEncoder.matches(rawPassword, user.passwordHash)) {
            throw ApiException.unauthorized("邮箱或密码不正确")
        }
        if (!user.status.equals("ACTIVE", ignoreCase = true)) {
            throw ApiException.forbidden("当前账号已被停用")
        }
        return issueAuthResult(user)
    }

    fun currentSession(principal: UserPrincipal, activeWorkspaceId: String?): AuthResult {
        val user = userMapper.selectById(principal.userId) ?: throw ApiException.unauthorized("用户不存在")
        val userView = UserView(
            id = user.id.orEmpty(),
            email = user.email.orEmpty(),
            username = user.username.orEmpty(),
            defaultWorkspaceId = activeWorkspaceId ?: user.defaultWorkspaceId,
            createdAt = user.createdAt ?: 0L,
        )
        return AuthResult(null, userView, listUserWorkspaces(user.id.orEmpty()))
    }

    fun listUserWorkspaces(userId: String): List<WorkspaceView> =
        memberMapper.selectList(
            QueryWrapper<WorkspaceMemberEntity>().eq("user_id", userId).orderByAsc("created_at"),
        ).mapNotNull { m ->
            workspaceMapper.selectById(m.workspaceId)?.toView(m.role ?: WorkspaceRole.VIEWER.name)
        }

    private fun issueAuthResult(user: UserEntity): AuthResult {
        val uid = user.id.orEmpty()
        val principal = UserPrincipal(uid, user.email.orEmpty(), user.username.orEmpty(), user.defaultWorkspaceId)
        val token = jwtTokenProvider.generateToken(principal)
        val userView = UserView(uid, user.email.orEmpty(), user.username.orEmpty(), user.defaultWorkspaceId, user.createdAt ?: 0L)
        return AuthResult(token, userView, listUserWorkspaces(uid))
    }
}

@Service
class WorkspaceService(
    private val workspaceMapper: WorkspaceMapper,
    private val memberMapper: WorkspaceMemberMapper,
    private val userMapper: UserMapper,
    private val bootstrapService: WorkspaceBootstrapService,
) {
    data class WorkspaceMemberView(val userId: String, val email: String, val username: String, val role: String, val joinedAt: Long)

    fun getActiveWorkspace(workspaceId: String, role: WorkspaceRole?): WorkspaceView {
        val entity = workspaceMapper.selectById(workspaceId)
        if (entity != null) {
            return entity.toView(role?.name ?: WorkspaceRole.OWNER.name)
        }
        val now = System.currentTimeMillis()
        return WorkspaceView(DomainConstants.DEFAULT_WORKSPACE_ID, "默认工作空间", "local", "OWNER", now, now)
    }

    @Transactional
    fun createWorkspace(creator: UserPrincipal, name: String?): WorkspaceView {
        val cleanName = name?.trim()?.takeIf { it.isNotEmpty() }?.let { IdUtils.trimToMax(it, 80) }
            ?: throw ApiException.badRequest("请填写工作空间名称")
        val now = System.currentTimeMillis()
        val wsId = "ws_${IdUtils.newId().replace("-", "").take(16)}"

        val ws = WorkspaceEntity(
            id = wsId,
            name = cleanName,
            slug = "ws-${wsId.substring(3, 13)}",
            ownerUserId = creator.userId,
            createdAt = now,
            updatedAt = now,
        )
        workspaceMapper.insert(ws)

        memberMapper.insert(
            WorkspaceMemberEntity(
                id = IdUtils.newId(),
                workspaceId = wsId,
                userId = creator.userId,
                role = WorkspaceRole.OWNER.name,
                createdAt = now,
            ),
        )
        bootstrapService.seedWorkspaceTemplates(wsId, isDefaultLocal = false)
        return ws.toView(WorkspaceRole.OWNER.name)
    }

    @Transactional
    fun inviteOrUpdateMember(
        workspaceId: String,
        operator: UserPrincipal,
        targetEmail: String?,
        roleRaw: String?,
    ): WorkspaceMemberView {
        val opMember = memberMapper.selectOne(
            QueryWrapper<WorkspaceMemberEntity>().eq("workspace_id", workspaceId).eq("user_id", operator.userId),
        )
        if (opMember == null || !WorkspaceRole.fromString(opMember.role).canManageMembers()) {
            throw ApiException.forbidden("仅工作空间所有者可以管理团队成员")
        }

        val normalizedEmail = targetEmail?.trim()?.lowercase(Locale.ROOT).orEmpty()
        val targetUser = userMapper.selectOne(QueryWrapper<UserEntity>().eq("email", normalizedEmail))
            ?: throw ApiException.notFound("未找到该邮箱对应的注册用户")

        val targetRole = WorkspaceRole.fromString(roleRaw)
        val now = System.currentTimeMillis()
        val existing = memberMapper.selectOne(
            QueryWrapper<WorkspaceMemberEntity>().eq("workspace_id", workspaceId).eq("user_id", targetUser.id),
        )
        if (existing != null) {
            existing.role = targetRole.name
            memberMapper.updateById(existing)
            return WorkspaceMemberView(
                targetUser.id.orEmpty(),
                targetUser.email.orEmpty(),
                targetUser.username.orEmpty(),
                targetRole.name,
                existing.createdAt ?: now,
            )
        }

        memberMapper.insert(
            WorkspaceMemberEntity(
                id = IdUtils.newId(),
                workspaceId = workspaceId,
                userId = targetUser.id,
                role = targetRole.name,
                createdAt = now,
            ),
        )
        return WorkspaceMemberView(
            targetUser.id.orEmpty(),
            targetUser.email.orEmpty(),
            targetUser.username.orEmpty(),
            targetRole.name,
            now,
        )
    }

    fun listMembers(workspaceId: String, operator: UserPrincipal): List<WorkspaceMemberView> {
        val opMember = memberMapper.selectOne(
            QueryWrapper<WorkspaceMemberEntity>().eq("workspace_id", workspaceId).eq("user_id", operator.userId),
        ) ?: throw ApiException.forbidden("无权查看该工作空间的成员列表")
        check(opMember.workspaceId == workspaceId)

        return memberMapper.selectList(
            QueryWrapper<WorkspaceMemberEntity>().eq("workspace_id", workspaceId).orderByAsc("created_at"),
        ).mapNotNull { m ->
            val u = userMapper.selectById(m.userId) ?: return@mapNotNull null
            WorkspaceMemberView(u.id.orEmpty(), u.email.orEmpty(), u.username.orEmpty(), m.role.orEmpty(), m.createdAt ?: 0L)
        }
    }
}
