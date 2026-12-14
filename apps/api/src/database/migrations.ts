import type { DatabaseSync } from "node:sqlite";
import { DEFAULT_DELIVERY, DEFAULT_SERIES_ID, DEFAULT_WORKSPACE_ID, EMPTY_TIMELINE } from "@sayai/contracts";

type Migration = {
  version: number;
  name: string;
  up(db: DatabaseSync): void;
};

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return rows.some((row) => row.name === column);
}

function addColumnIfMissing(db: DatabaseSync, table: string, column: string, definition: string): void {
  if (!hasColumn(db, table, column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          free_prompt TEXT NOT NULL DEFAULT '',
          director_script TEXT NOT NULL DEFAULT '',
          voiceover_script TEXT NOT NULL DEFAULT '',
          scenes_json TEXT NOT NULL DEFAULT '[]',
          camera_json TEXT,
          delivery_json TEXT NOT NULL,
          draft_saved_at INTEGER,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS shots (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          order_index INTEGER NOT NULL,
          title TEXT NOT NULL,
          prompt TEXT NOT NULL DEFAULT '',
          note TEXT NOT NULL DEFAULT '',
          duration_sec REAL NOT NULL DEFAULT 5,
          camera_json TEXT,
          scene_id TEXT,
          asset_ids_json TEXT NOT NULL DEFAULT '[]',
          selected_generation_id TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS assets (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          angles_json TEXT NOT NULL DEFAULT '[]',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS generations (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          shot_id TEXT NOT NULL,
          provider TEXT NOT NULL,
          version_index INTEGER NOT NULL,
          video_path TEXT,
          last_frame_path TEXT,
          remote_video_url TEXT,
          upscaled_path TEXT,
          interpolated_path TEXT,
          delivery_path TEXT,
          prompt_sent TEXT NOT NULL DEFAULT '',
          degradations_json TEXT NOT NULL DEFAULT '[]',
          request_json TEXT,
          status TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS jobs (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          shot_id TEXT,
          generation_id TEXT,
          provider TEXT NOT NULL,
          kind TEXT NOT NULL,
          state TEXT NOT NULL,
          attempt INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 5,
          next_run_at INTEGER NOT NULL,
          timeout_at INTEGER NOT NULL,
          poll_after INTEGER NOT NULL DEFAULT 0,
          provider_task_id TEXT,
          fallback_polled INTEGER NOT NULL DEFAULT 0,
          request_json TEXT,
          degradations_json TEXT NOT NULL DEFAULT '[]',
          error TEXT,
          output_path TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS audio_tracks (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          name TEXT NOT NULL,
          path TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS masters (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          path TEXT NOT NULL,
          generation_ids_json TEXT NOT NULL,
          audio_id TEXT,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS draft_history (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          saved_at INTEGER NOT NULL,
          summary TEXT NOT NULL,
          draft_json TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_shots_project ON shots(project_id, order_index);
        CREATE INDEX IF NOT EXISTS idx_jobs_state ON jobs(state, next_run_at);
        CREATE INDEX IF NOT EXISTS idx_jobs_task ON jobs(provider, provider_task_id);
        CREATE INDEX IF NOT EXISTS idx_generations_shot ON generations(shot_id, version_index);
        CREATE INDEX IF NOT EXISTS idx_history_project ON draft_history(project_id, saved_at);
      `);
    },
  },
  {
    version: 2,
    name: "workspaces_timeline_and_provider_settings",
    up(db) {
      const now = Date.now();
      db.exec(`
        CREATE TABLE IF NOT EXISTS workspaces (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS provider_settings (
          provider_id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL DEFAULT '${DEFAULT_WORKSPACE_ID}',
          api_key TEXT,
          base_url TEXT,
          model TEXT,
          provider_workspace_id TEXT,
          region TEXT,
          enabled INTEGER NOT NULL DEFAULT 1,
          updated_at INTEGER NOT NULL
        );
      `);

      db.prepare(
        `INSERT OR IGNORE INTO workspaces (id, name, slug, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      ).run(DEFAULT_WORKSPACE_ID, "默认工作空间", "local", now, now);

      addColumnIfMissing(db, "projects", "workspace_id", `TEXT NOT NULL DEFAULT '${DEFAULT_WORKSPACE_ID}'`);
      addColumnIfMissing(db, "projects", "timeline_json", `TEXT NOT NULL DEFAULT '${JSON.stringify(EMPTY_TIMELINE)}'`);
      addColumnIfMissing(db, "assets", "workspace_id", `TEXT NOT NULL DEFAULT '${DEFAULT_WORKSPACE_ID}'`);
      addColumnIfMissing(db, "jobs", "workspace_id", `TEXT NOT NULL DEFAULT '${DEFAULT_WORKSPACE_ID}'`);
      addColumnIfMissing(db, "generations", "model", "TEXT");

      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_projects_workspace ON projects(workspace_id, updated_at);
        CREATE INDEX IF NOT EXISTS idx_assets_workspace ON assets(workspace_id, updated_at);
      `);
    },
  },
  {
    version: 3,
    name: "series_bible_variants_and_shot_keyframes",
    up(db) {
      const now = Date.now();
      db.exec(`
        CREATE TABLE IF NOT EXISTS series (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL DEFAULT '${DEFAULT_WORKSPACE_ID}',
          name TEXT NOT NULL,
          logline TEXT NOT NULL DEFAULT '',
          style_prompt TEXT NOT NULL DEFAULT '',
          default_delivery_json TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);

      db.prepare(
        `INSERT OR IGNORE INTO series (id, workspace_id, name, logline, style_prompt, default_delivery_json, created_at, updated_at)
         VALUES (?, ?, ?, '', '', ?, ?, ?)`,
      ).run(DEFAULT_SERIES_ID, DEFAULT_WORKSPACE_ID, "默认剧目", JSON.stringify(DEFAULT_DELIVERY), now, now);

      addColumnIfMissing(db, "projects", "series_id", `TEXT NOT NULL DEFAULT '${DEFAULT_SERIES_ID}'`);
      addColumnIfMissing(db, "projects", "episode_number", "INTEGER NOT NULL DEFAULT 1");

      addColumnIfMissing(db, "assets", "series_id", "TEXT");
      addColumnIfMissing(db, "assets", "variants_json", "TEXT NOT NULL DEFAULT '[]'");
      addColumnIfMissing(db, "assets", "voice_json", "TEXT");
      addColumnIfMissing(db, "assets", "scene_meta_json", "TEXT");

      addColumnIfMissing(db, "shots", "motion_mode", "TEXT NOT NULL DEFAULT 'video'");
      addColumnIfMissing(db, "shots", "keyframe_path", "TEXT");
      addColumnIfMissing(db, "shots", "asset_refs_json", "TEXT NOT NULL DEFAULT '[]'");

      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_series_workspace ON series(workspace_id, updated_at);
        CREATE INDEX IF NOT EXISTS idx_projects_series ON projects(series_id, episode_number);
        CREATE INDEX IF NOT EXISTS idx_assets_series ON assets(series_id, updated_at);
      `);
    },
  },
  {
    version: 4,
    name: "reusable_series_clips",
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS reusable_clips (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL DEFAULT '${DEFAULT_WORKSPACE_ID}',
          series_id TEXT NOT NULL,
          title TEXT NOT NULL,
          tags_json TEXT NOT NULL DEFAULT '[]',
          video_path TEXT NOT NULL,
          thumb_path TEXT,
          duration_sec REAL NOT NULL DEFAULT 5,
          provider TEXT NOT NULL DEFAULT 'local',
          source_generation_id TEXT,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_reusable_clips_series ON reusable_clips(series_id, created_at);
      `);
    },
  },
  {
    version: 5,
    name: "builtin_app_style_assets",
    up(db) {
      const now = Date.now();
      // series_id 置空表示应用级全局风格资产，所有剧目均可直接下拉复用
      const builtinStyles = [
        {
          id: "style_guoman_3d_xianxia_cg",
          name: "3D 国漫番剧·玄幻史诗 CG",
          description:
            "顶级 3D 国漫番剧 CG 动画渲染，虚幻引擎 5（Unreal Engine 5）高品质 3D 动画剧集同款建模标准；严格统一的东亚成人写实三庭五眼骨相与自然眼眸比例，柔光通透无瑕次表面散射肤质，细腻根根分明发丝与精致布料纹饰；宏大场景与生物皆栩栩如生、富有鲜活张力与不怒自威的气场；冷青暮色云海与暖金侧逆体积光的高反差电影级布光，悬浮微尘光斑，浅景深虚化，画面纯净无文字无水印，8K 超清 CG",
        },
        {
          id: "style_anime_xuanhuan_2d",
          name: "精品 2D 动漫·玄幻国漫番剧",
          description:
            "顶级 2D 动漫番剧动画原画风格，高品质日漫与精致国漫融合，赛璐璐厚涂上色，细腻清晰的二次元线稿，高颜值美型动漫五官与通透干净画风；精致动漫眼眸高光、飘逸层次感发丝与利落服饰线条；宏大东方奇幻光影氛围，冷青夜空与暖金逆光特效，流畅华丽的动画剧场版质感",
        },
        {
          id: "style_ue5_dark_xuanhuan",
          name: "UE5 3D 国漫·暗黑玄幻史诗",
          description:
            "顶级 3D 国漫番剧 CG 动画渲染，虚幻引擎 5（Unreal Engine 5）高品质 3D 动漫风格，类似《遮天》官方 3D 动画质感；精致俊美的东亚 3D 动漫建模五官，柔光通透玉质肤感，细腻飘逸发丝与高级布料褶皱；画面主体栩栩如生、富有鲜活生物肌理与不怒自威的气场；暗调史诗电影布光，冷青薄雾与暖金侧逆体积光，浅景深虚化背景，悬浮微尘粒子，非真人摄影、非欧美卡通、非纯白底，8K 超清 CG",
        },
        {
          id: "style_ue5_warm_xianxia",
          name: "UE5 3D 漫剧·修仙暖金光影",
          description:
            "顶级 3D 国漫修仙番剧 CG 动画渲染，虚幻引擎 5（Unreal Engine 5）精致古风 3D 动漫风格；极致美型东亚 3D 国漫人物建模，柔和通透玉质肤感、灵动眼眸、飘逸碎发与丝绸刺绣华服；室内暖金琥珀色侧逆光，窗格丁达尔体积光束与悬浮微尘，高反差暗调木质古殿浅景深背景，动作爆发叠加炽金流光粒子，绝对非真人摄影、非欧美卡通、非纯白底，8K 超清 CG",
        },
        {
          id: "style_live_action_epic",
          name: "电影实拍写实·硬核科幻神话",
          description:
            "电影实拍质感，ARRI Alexa 65 摄影机拍摄，变形宽银幕镜头，自然物理光影，胶片微颗粒，真实皮肤与环境材质纹理，暗黑史诗科幻与东方古神话结合，克制写实的电影色调，高动态范围，无动漫感，8K 超清",
        },
        {
          id: "style_cyberpunk_impasto",
          name: "国漫厚涂·赛博朋克霓虹",
          description:
            "国漫厚涂质感与影视级赛博朋克风格，16:9 宽银幕构图；冷青与洋红霓虹强对比布光，潮湿雨夜街道反光与全息投影氛围，精细机械义体与厚重笔触光影，强纵深景深，高戏剧张力，8K 超清",
        },
        {
          id: "style_ink_wuxia_2d",
          name: "东方水墨 2D·古风武侠动画",
          description:
            "高精度东方新国风 2D 水墨动画风格，工笔人物线稿与写意山水泼墨背景融合；低饱和青绿与宣纸暖灰基调，局部朱砂与鎏金点缀，飘逸衣袂与墨迹刀光动态笔触，层次分明的电影景深，8K 超清",
        },
      ];

      const stmt = db.prepare(
        `INSERT OR IGNORE INTO assets
          (id, workspace_id, series_id, kind, name, description, angles_json, variants_json, voice_json, scene_meta_json, created_at, updated_at)
         VALUES (?, ?, NULL, 'style', ?, ?, '[]', '[]', NULL, NULL, ?, ?)`,
      );
      builtinStyles.forEach((item, index) => {
        const ts = now - index * 1000;
        stmt.run(item.id, DEFAULT_WORKSPACE_ID, item.name, item.description, ts, ts);
      });
    },
  },
  {
    version: 6,
    name: "prompt_and_camera_presets",
    up(db) {
      const now = Date.now();
      db.exec(`
        CREATE TABLE IF NOT EXISTS prompt_presets (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL DEFAULT '${DEFAULT_WORKSPACE_ID}',
          name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'general',
          content TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS camera_presets (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL DEFAULT '${DEFAULT_WORKSPACE_ID}',
          name TEXT NOT NULL,
          move TEXT NOT NULL,
          speed TEXT NOT NULL DEFAULT 'medium',
          amplitude TEXT NOT NULL DEFAULT 'medium',
          prompt_suffix TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_prompt_presets_workspace ON prompt_presets(workspace_id, updated_at);
        CREATE INDEX IF NOT EXISTS idx_camera_presets_workspace ON camera_presets(workspace_id, updated_at);
      `);

      const builtinPrompts = [
        {
          id: "prompt_cinematic_lighting",
          name: "电影感体积光与景深",
          category: "lighting",
          description: "适合史诗感与强情绪镜头，增强主体立体感与环境氛围。",
          content: "电影级明暗对比布光，侧逆体积光勾勒人物轮廓，空气中悬浮微尘粒子，浅景深虚化背景，自然胶片质感",
        },
        {
          id: "prompt_emotional_closeup",
          name: "人物情绪特写",
          category: "scene",
          description: "聚焦角色微表情与眼神变化，强化戏剧张力。",
          content: "中近景特写构图，眼神光通透清晰，面部神态克制而富有张力，发丝随微风轻扬，主体稳居视觉中心",
        },
        {
          id: "prompt_action_clash",
          name: "高速动作交锋",
          category: "action",
          description: "适用于战斗、追逐或爆发性动作分镜。",
          content: "高动态动作瞬间，衣袂翻飞，地面尘浪与气流粒子四散，轻微运动模糊强化冲击力，动作连贯有力",
        },
        {
          id: "prompt_establishing_empty",
          name: "宏大空镜建立镜头",
          category: "scene",
          description: "用于开场或转场交代世界观与环境空间。",
          content: "广角远景建立镜头，空间纵深层次分明，云雾与光线缓缓流动，建筑与地形细节丰富，构图稳重大气",
        },
        {
          id: "prompt_quality_boost",
          name: "高精细节与纯净画面",
          category: "quality",
          description: "通用画质增强尾缀，提升材质精度并抑制画面杂讯。",
          content: "8K 超清细节，材质纹理真实细腻，光影过渡自然，画面纯净无文字、无水印、无多余畸变",
        },
        {
          id: "prompt_negative_clean",
          name: "通用画面避坑约束",
          category: "negative",
          description: "附加在分镜末尾以减少面部崩坏、闪屏与字幕干扰。",
          content: "避免面部变形与多指畸变，保持人物服装与发型前后一致，画面稳定无闪烁，不出现任何字幕或标志",
        },
      ];

      const insertPrompt = db.prepare(
        `INSERT OR IGNORE INTO prompt_presets
          (id, workspace_id, name, category, content, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      builtinPrompts.forEach((item, index) => {
        const ts = now - index * 1000;
        insertPrompt.run(item.id, DEFAULT_WORKSPACE_ID, item.name, item.category, item.content, item.description, ts, ts);
      });

      const builtinCameras = [
        {
          id: "camera_slow_push_closeup",
          name: "缓慢推进·情绪聚焦",
          move: "push",
          speed: "slow",
          amplitude: "small",
          promptSuffix: "镜头平稳缓慢向前推进至角色近景，聚焦神态变化",
          description: "适合内心独白、关键台词与情绪递进镜头。",
        },
        {
          id: "camera_slow_pull_reveal",
          name: "缓慢拉远·空间揭示",
          move: "pull",
          speed: "slow",
          amplitude: "large",
          promptSuffix: "镜头缓缓向后拉远，由局部细节逐步展露宏大全景环境",
          description: "适合结尾留白或揭示人物所处的宏大场景。",
        },
        {
          id: "camera_orbit_epic",
          name: "环绕镜头·高光定格",
          move: "orbit",
          speed: "medium",
          amplitude: "medium",
          promptSuffix: "镜头以主体为圆心平滑环绕运镜，凸显英雄气场与空间层次",
          description: "适合主角登场、技能蓄力或重要道具亮相。",
        },
        {
          id: "camera_truck_follow",
          name: "横移跟拍·行进叙事",
          move: "truck_right",
          speed: "medium",
          amplitude: "medium",
          promptSuffix: "镜头向右平稳横移跟拍角色行进，前景与背景自然视差掠过",
          description: "适合人物行走、奔跑或街道穿梭镜头。",
        },
        {
          id: "camera_static_dialogue",
          name: "固定机位·沉稳对话",
          move: "static",
          speed: "slow",
          amplitude: "small",
          promptSuffix: "机位稳固不动，保持构图稳定，突出人物表演与光影细节",
          description: "适合双人对峙、冷静对话或细节观察镜头。",
        },
        {
          id: "camera_tilt_up_awe",
          name: "低机位上仰·压迫与敬畏",
          move: "tilt_up",
          speed: "slow",
          amplitude: "medium",
          promptSuffix: "镜头自下而上缓慢仰摇，呈现高大建筑或强者的压迫感",
          description: "适合仰望巨型建筑、神像或强敌登场。",
        },
      ];

      const insertCamera = db.prepare(
        `INSERT OR IGNORE INTO camera_presets
          (id, workspace_id, name, move, speed, amplitude, prompt_suffix, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      builtinCameras.forEach((item, index) => {
        const ts = now - index * 1000;
        insertCamera.run(
          item.id,
          DEFAULT_WORKSPACE_ID,
          item.name,
          item.move,
          item.speed,
          item.amplitude,
          item.promptSuffix,
          item.description,
          ts,
          ts,
        );
      });
    },
  },
  {
    version: 7,
    name: "shots_soft_delete",
    up(db) {
      addColumnIfMissing(db, "shots", "deleted_at", "INTEGER");
    },
  },
];

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const applied = new Set<number>(
    (db.prepare("SELECT version FROM schema_migrations").all() as { version: number }[]).map((row) => row.version),
  );

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec("BEGIN");
    try {
      migration.up(db);
      db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(
        migration.version,
        migration.name,
        Date.now(),
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}
