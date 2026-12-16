package com.sayai.server.common

object DomainConstants {

    const val DEFAULT_WORKSPACE_ID = "ws_local_default"
    const val DEFAULT_SERIES_ID = "ser_local_default"

    const val DEFAULT_WIDTH = 1920
    const val DEFAULT_HEIGHT = 1080
    const val DEFAULT_FPS = 30

    val TERMINAL_JOB_STATES = setOf("succeeded", "failed", "timeout", "cancelled")
    val ASSET_KINDS = setOf("character", "scene", "prop", "style")
    val PROMPT_CATEGORIES = setOf("scene", "lighting", "action", "quality", "negative", "general")
    val CAMERA_SPEEDS = setOf("slow", "medium", "fast")
    val CAMERA_AMPLITUDES = setOf("small", "medium", "large")

    data class CameraMoveDef(
        val id: String,
        val label: String,
        val sentence: String,
        val minimaxToken: String? = null,
    )

    val CAMERA_MOVES = listOf(
        CameraMoveDef("static", "固定", "镜头固定，不要推拉摇移", "[static]"),
        CameraMoveDef("push", "推进", "镜头向前推进", "[zoom]"),
        CameraMoveDef("pull", "拉远", "镜头向后拉远", "[zoom]"),
        CameraMoveDef("pan_left", "左摇", "镜头向左摇", "[pan]"),
        CameraMoveDef("pan_right", "右摇", "镜头向右摇", "[pan]"),
        CameraMoveDef("tilt_up", "上仰", "镜头向上仰"),
        CameraMoveDef("tilt_down", "下俯", "镜头向下俯"),
        CameraMoveDef("truck_left", "左移", "镜头向左横移", "[pan]"),
        CameraMoveDef("truck_right", "右移", "镜头向右横移", "[pan]"),
        CameraMoveDef("orbit", "环绕", "镜头环绕主体"),
    )

    fun isTerminalState(state: String?): Boolean = state != null && state in TERMINAL_JOB_STATES

    fun evenDim(value: Int?, fallback: Int): Int {
        val raw = if (value != null && value > 0) value else fallback
        val clamped = raw.coerceIn(2, 7680)
        return if (clamped % 2 == 0) clamped else clamped - 1
    }

    fun cameraMoveSummaries(): List<Map<String, String>> =
        CAMERA_MOVES.map { mapOf("id" to it.id, "label" to it.label) }
}
