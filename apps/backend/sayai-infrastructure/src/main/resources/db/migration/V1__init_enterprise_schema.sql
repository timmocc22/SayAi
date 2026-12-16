-- V1: 企业级多用户与多工作空间核心表结构

CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(80) PRIMARY KEY,
    email VARCHAR(160) NOT NULL UNIQUE,
    username VARCHAR(80) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    default_workspace_id VARCHAR(80),
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
    id VARCHAR(80) PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    slug VARCHAR(120) NOT NULL UNIQUE,
    owner_user_id VARCHAR(80),
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_members (
    id VARCHAR(80) PRIMARY KEY,
    workspace_id VARCHAR(80) NOT NULL,
    user_id VARCHAR(80) NOT NULL,
    role VARCHAR(32) NOT NULL,
    created_at BIGINT NOT NULL,
    CONSTRAINT uk_workspace_member UNIQUE (workspace_id, user_id)
);

CREATE INDEX idx_workspace_members_user ON workspace_members(user_id);

CREATE TABLE IF NOT EXISTS provider_settings (
    id VARCHAR(80) PRIMARY KEY,
    workspace_id VARCHAR(80) NOT NULL,
    provider_id VARCHAR(64) NOT NULL,
    encrypted_api_key TEXT,
    base_url VARCHAR(512),
    model VARCHAR(128),
    provider_workspace_id VARCHAR(128),
    region VARCHAR(80),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at BIGINT NOT NULL,
    CONSTRAINT uk_workspace_provider UNIQUE (workspace_id, provider_id)
);

CREATE TABLE IF NOT EXISTS series (
    id VARCHAR(80) PRIMARY KEY,
    workspace_id VARCHAR(80) NOT NULL,
    name VARCHAR(120) NOT NULL,
    logline TEXT NOT NULL,
    style_prompt TEXT NOT NULL,
    default_delivery_json TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_series_workspace ON series(workspace_id, updated_at);

CREATE TABLE IF NOT EXISTS projects (
    id VARCHAR(80) PRIMARY KEY,
    workspace_id VARCHAR(80) NOT NULL,
    series_id VARCHAR(80) NOT NULL,
    episode_number INTEGER NOT NULL DEFAULT 1,
    name VARCHAR(120) NOT NULL,
    free_prompt TEXT NOT NULL,
    director_script TEXT NOT NULL,
    voiceover_script TEXT NOT NULL,
    scenes_json TEXT NOT NULL,
    camera_json TEXT,
    delivery_json TEXT NOT NULL,
    timeline_json TEXT NOT NULL,
    draft_saved_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_projects_workspace ON projects(workspace_id, updated_at);
CREATE INDEX idx_projects_series ON projects(series_id, episode_number);

CREATE TABLE IF NOT EXISTS shots (
    id VARCHAR(80) PRIMARY KEY,
    project_id VARCHAR(80) NOT NULL,
    order_index INTEGER NOT NULL,
    title VARCHAR(120) NOT NULL,
    prompt TEXT NOT NULL,
    note TEXT NOT NULL,
    duration_sec DOUBLE PRECISION NOT NULL DEFAULT 5,
    camera_json TEXT,
    scene_id VARCHAR(80),
    asset_ids_json TEXT NOT NULL,
    asset_refs_json TEXT NOT NULL,
    motion_mode VARCHAR(32) NOT NULL DEFAULT 'video',
    keyframe_path VARCHAR(512),
    selected_generation_id VARCHAR(80),
    deleted_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_shots_project ON shots(project_id, order_index);

CREATE TABLE IF NOT EXISTS assets (
    id VARCHAR(80) PRIMARY KEY,
    workspace_id VARCHAR(80) NOT NULL,
    series_id VARCHAR(80),
    kind VARCHAR(32) NOT NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT NOT NULL,
    angles_json TEXT NOT NULL,
    variants_json TEXT NOT NULL,
    voice_json TEXT,
    scene_meta_json TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_assets_workspace ON assets(workspace_id, updated_at);
CREATE INDEX idx_assets_series ON assets(series_id, updated_at);

CREATE TABLE IF NOT EXISTS generations (
    id VARCHAR(80) PRIMARY KEY,
    project_id VARCHAR(80) NOT NULL,
    shot_id VARCHAR(80) NOT NULL,
    provider VARCHAR(64) NOT NULL,
    model VARCHAR(128),
    version_index INTEGER NOT NULL,
    video_path VARCHAR(512),
    last_frame_path VARCHAR(512),
    remote_video_url TEXT,
    upscaled_path VARCHAR(512),
    interpolated_path VARCHAR(512),
    delivery_path VARCHAR(512),
    prompt_sent TEXT NOT NULL,
    degradations_json TEXT NOT NULL,
    request_json TEXT,
    status VARCHAR(32) NOT NULL,
    created_at BIGINT NOT NULL
);

CREATE INDEX idx_generations_shot ON generations(shot_id, version_index);
CREATE INDEX idx_generations_project ON generations(project_id, created_at);

CREATE TABLE IF NOT EXISTS jobs (
    id VARCHAR(80) PRIMARY KEY,
    workspace_id VARCHAR(80) NOT NULL,
    project_id VARCHAR(80),
    shot_id VARCHAR(80),
    generation_id VARCHAR(80),
    provider VARCHAR(64) NOT NULL,
    kind VARCHAR(32) NOT NULL,
    state VARCHAR(32) NOT NULL,
    attempt INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    next_run_at BIGINT NOT NULL,
    timeout_at BIGINT NOT NULL,
    poll_after BIGINT NOT NULL DEFAULT 0,
    provider_task_id VARCHAR(160),
    fallback_polled BOOLEAN NOT NULL DEFAULT FALSE,
    request_json TEXT,
    degradations_json TEXT NOT NULL,
    error TEXT,
    output_path VARCHAR(512),
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_jobs_state ON jobs(state, next_run_at);
CREATE INDEX idx_jobs_task ON jobs(provider, provider_task_id);
CREATE INDEX idx_jobs_project ON jobs(project_id, created_at);

CREATE TABLE IF NOT EXISTS audio_tracks (
    id VARCHAR(80) PRIMARY KEY,
    project_id VARCHAR(80) NOT NULL,
    name VARCHAR(120) NOT NULL,
    path VARCHAR(512) NOT NULL,
    created_at BIGINT NOT NULL
);

CREATE INDEX idx_audio_project ON audio_tracks(project_id, created_at);

CREATE TABLE IF NOT EXISTS masters (
    id VARCHAR(80) PRIMARY KEY,
    project_id VARCHAR(80) NOT NULL,
    path VARCHAR(512) NOT NULL,
    generation_ids_json TEXT NOT NULL,
    audio_id VARCHAR(80),
    created_at BIGINT NOT NULL
);

CREATE INDEX idx_masters_project ON masters(project_id, created_at);

CREATE TABLE IF NOT EXISTS draft_history (
    id VARCHAR(80) PRIMARY KEY,
    project_id VARCHAR(80) NOT NULL,
    saved_at BIGINT NOT NULL,
    summary VARCHAR(255) NOT NULL,
    draft_json TEXT NOT NULL
);

CREATE INDEX idx_history_project ON draft_history(project_id, saved_at);

CREATE TABLE IF NOT EXISTS reusable_clips (
    id VARCHAR(80) PRIMARY KEY,
    workspace_id VARCHAR(80) NOT NULL,
    series_id VARCHAR(80) NOT NULL,
    title VARCHAR(120) NOT NULL,
    tags_json TEXT NOT NULL,
    video_path VARCHAR(512) NOT NULL,
    thumb_path VARCHAR(512),
    duration_sec DOUBLE PRECISION NOT NULL DEFAULT 5,
    provider VARCHAR(64) NOT NULL DEFAULT 'local',
    source_generation_id VARCHAR(80),
    created_at BIGINT NOT NULL
);

CREATE INDEX idx_reusable_clips_series ON reusable_clips(series_id, created_at);

CREATE TABLE IF NOT EXISTS prompt_presets (
    id VARCHAR(80) PRIMARY KEY,
    workspace_id VARCHAR(80) NOT NULL,
    name VARCHAR(120) NOT NULL,
    category VARCHAR(32) NOT NULL DEFAULT 'general',
    content TEXT NOT NULL,
    description VARCHAR(600) NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_prompt_presets_workspace ON prompt_presets(workspace_id, updated_at);

CREATE TABLE IF NOT EXISTS camera_presets (
    id VARCHAR(80) PRIMARY KEY,
    workspace_id VARCHAR(80) NOT NULL,
    name VARCHAR(120) NOT NULL,
    move VARCHAR(32) NOT NULL,
    speed VARCHAR(16) NOT NULL DEFAULT 'medium',
    amplitude VARCHAR(16) NOT NULL DEFAULT 'medium',
    prompt_suffix VARCHAR(1200) NOT NULL,
    description VARCHAR(600) NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_camera_presets_workspace ON camera_presets(workspace_id, updated_at);
