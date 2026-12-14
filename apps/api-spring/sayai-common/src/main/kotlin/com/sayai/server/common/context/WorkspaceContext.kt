package com.sayai.server.common.context

import com.sayai.server.common.DomainConstants
import com.sayai.server.common.exception.ApiException

enum class WorkspaceRole(private val level: Int) {
    OWNER(3),
    EDITOR(2),
    VIEWER(1);

    fun canWrite(): Boolean = level >= EDITOR.level
    fun canManageMembers(): Boolean = level >= OWNER.level

    companion object {
        fun fromString(value: String?): WorkspaceRole = when (value?.trim()?.uppercase()) {
            "OWNER" -> OWNER
            "EDITOR" -> EDITOR
            else -> VIEWER
        }
    }
}

data class UserPrincipal(
    val userId: String,
    val email: String,
    val username: String,
    val defaultWorkspaceId: String?,
)

data class WorkspaceContext(
    val workspaceId: String,
    val role: WorkspaceRole,
    val user: UserPrincipal?,
    val anonymousFallback: Boolean,
)

object WorkspaceContextHolder {

    private val holder = ThreadLocal<WorkspaceContext>()

    fun set(context: WorkspaceContext) {
        holder.set(context)
    }

    fun get(): WorkspaceContext? = holder.get()

    fun require(): WorkspaceContext =
        holder.get() ?: throw ApiException.unauthorized("未登录或未指定有效的工作空间")

    fun currentWorkspaceId(): String =
        holder.get()?.workspaceId ?: DomainConstants.DEFAULT_WORKSPACE_ID

    fun requireWritePermission() {
        if (!require().role.canWrite()) {
            throw ApiException.forbidden("当前角色仅有只读权限，无法修改工作空间资源")
        }
    }

    fun clear() {
        holder.remove()
    }
}
