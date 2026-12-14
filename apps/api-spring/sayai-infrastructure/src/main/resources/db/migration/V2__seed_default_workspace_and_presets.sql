-- V2: 初始化默认工作空间与默认剧目，具体内置画风与运镜模板由 WorkspaceBootstrapService 按工作空间幂等补齐

INSERT INTO workspaces (id, name, slug, owner_user_id, created_at, updated_at)
SELECT 'ws_local_default', '默认工作空间', 'local', NULL, 1735689600000, 1735689600000
WHERE NOT EXISTS (SELECT 1 FROM workspaces WHERE id = 'ws_local_default');

INSERT INTO series (id, workspace_id, name, logline, style_prompt, default_delivery_json, created_at, updated_at)
SELECT 'ser_local_default', 'ws_local_default', '默认剧目', '', '', '{"width":1920,"height":1080,"fps":30}', 1735689600000, 1735689600000
WHERE NOT EXISTS (SELECT 1 FROM series WHERE id = 'ser_local_default');
