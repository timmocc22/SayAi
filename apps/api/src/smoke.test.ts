import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function request(base: string, urlPath: string, options: { method?: string; body?: unknown } = {}) {
  const res = await fetch(base + urlPath, {
    method: options.method || (options.body ? "POST" : "GET"),
    headers: options.body ? { "content-type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${options.method || "GET"} ${urlPath} -> ${res.status}`);
  return data;
}

async function waitJob(base: string, projectId: string, jobId: string) {
  for (let i = 0; i < 40; i += 1) {
    const bundle = await request(base, `/api/projects/${projectId}`);
    const job = bundle.jobs.find((item: { id: string }) => item.id === jobId);
    if (job && !["queued", "running", "retry", "polling"].includes(job.state)) return { job, bundle };
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("任务没有在预期时间内结束");
}

test("创建项目、两个分镜、角色，入队后如实失败", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sayai-app-"));
  process.env.SAYAI_DATA_DIR = dir;
  process.env.SAYAI_PORT = "0";
  process.env.SAYAI_HOST = "127.0.0.1";
  process.env.SEEDANCE_API_KEY = "";
  process.env.MINIMAX_API_KEY = "";
  process.env.HAPPYWAN_API_KEY = "";
  delete process.env.SAYAI_PUBLIC_BASE;
  const { startTestServer } = await import("./main.ts");
  const app = await startTestServer();
  try {
    const base = `http://127.0.0.1:${app.port}`;
    const health = await request(base, "/api/health");
    assert.equal(health.providers.find((item: { id: string }) => item.id === "seedance").configured, false);
    assert.equal(health.providers.find((item: { id: string }) => item.id === "minimax").detail, "未配置");
    assert.equal(health.providers.find((item: { id: string }) => item.id === "happywan").detail, "未配置");
    assert.equal(health.ffmpeg.available, true);
    const created = await request(base, "/api/projects", { body: { name: "试片" } });
    const projectId = created.project.id;
    const first = await request(base, `/api/projects/${projectId}/shots`, { body: { title: "分镜 1" } });
    const second = await request(base, `/api/projects/${projectId}/shots`, { body: { title: "分镜 2" } });
    const asset = await request(base, "/api/assets", {
      body: {
        kind: "character",
        name: "林夏",
        description: "短发，深色大衣",
        angles: [{ label: "正面", dataUrl: PNG }],
      },
    });
    await request(base, `/api/projects/${projectId}/draft`, {
      method: "PUT",
      body: {
        name: "试片",
        freePrompt: "雨夜",
        directorScript: "先远景再近景",
        voiceoverScript: "她推开门。",
        scenes: [{ id: "scene-fixed-id-0001", name: "旧车站", description: "湿地面", timeOfDay: "夜", lighting: "钠灯" }],
        camera: { move: "push", speed: "slow", amplitude: "small" },
        delivery: { width: 1920, height: 1080, fps: 30 },
        shots: [
          {
            id: first.shot.id,
            title: "分镜 1",
            prompt: "她走进车站",
            note: "",
            durationSec: 5,
            camera: { move: "push", speed: "slow", amplitude: "small" },
            sceneId: "scene-fixed-id-0001",
            assetIds: [asset.asset.id],
            orderIndex: 0,
          },
          {
            id: second.shot.id,
            title: "分镜 2",
            prompt: "她停下",
            note: "",
            durationSec: 5,
            camera: null,
            sceneId: "scene-fixed-id-0001",
            assetIds: [],
            orderIndex: 1,
          },
        ],
      },
    });

    const queued = await request(base, `/api/shots/${first.shot.id}/generate`, { body: { provider: "seedance" } });
    assert.equal(queued.job.state, "queued");
    const done = await waitJob(base, projectId, queued.job.id);
    assert.equal(done.job.state, "failed");
    assert.match(done.job.error, /未配置/);
    assert.equal(done.job.providerTaskId, null);
    assert.ok(done.job.degradations.some((item: { field: string }) => item.field === "camera" || item.field === "scene"));
    const generation = done.bundle.generations.find((item: { id: string }) => item.id === queued.generation.id);
    assert.equal(generation.videoPath, null);
    assert.notEqual(generation.status, "succeeded");
    assert.equal(done.bundle.shots.length, 2);
    assert.ok(done.bundle.assets.some((item: { name: string }) => item.name === "林夏"));

    const continued = await request(base, `/api/shots/${second.shot.id}/continue`, { body: { provider: "minimax" } });
    const follow = await waitJob(base, projectId, continued.job.id);
    assert.equal(follow.job.state, "failed");
    assert.match(follow.job.error, /成片|尾帧|ffmpeg|上一段/);
    assert.notEqual(follow.job.state, "succeeded");

    // 验证供应商设置中心读写与密钥脱敏
    const updatedProvider = await request(base, "/api/settings/providers/seedance", {
      method: "PUT",
      body: { apiKey: "sk-test-secret-12345678", model: "doubao-seedance-2-0-260128", enabled: true },
    });
    assert.equal(updatedProvider.provider.configured, true);
    assert.equal(updatedProvider.provider.source, "ui");
    assert.equal(updatedProvider.provider.maskedKey, "sk-t••••5678");

    // 验证批量分镜拆分与时间线配置持久化
    const batched = await request(base, `/api/projects/${projectId}/shots/batch`, {
      body: { items: [{ title: "分镜 3", prompt: "列车进站", durationSec: 6 }] },
    });
    assert.equal(batched.shots.length, 1);

    // 验证分镜删除与撤销恢复到原位置
    const deletedRes = await request(base, `/api/shots/${second.shot.id}`, { method: "DELETE" });
    assert.equal(deletedRes.ok, true);
    assert.equal(deletedRes.shot.id, second.shot.id);
    const afterDelete = await request(base, `/api/projects/${projectId}`);
    assert.deepEqual(
      afterDelete.shots.map((s: { id: string }) => s.id),
      [first.shot.id, batched.shots[0].id],
    );
    const restoredRes = await request(base, `/api/shots/${second.shot.id}/restore`, { method: "POST", body: {} });
    assert.equal(restoredRes.shot.id, second.shot.id);
    assert.equal(restoredRes.shot.orderIndex, 1);
    const afterRestore = await request(base, `/api/projects/${projectId}`);
    assert.deepEqual(
      afterRestore.shots.map((s: { id: string }) => s.id),
      [first.shot.id, second.shot.id, batched.shots[0].id],
    );

    const savedTimeline = await request(base, `/api/projects/${projectId}/timeline`, {
      method: "PUT",
      body: {
        clips: [
          { id: "clip-id-000001", shotId: first.shot.id, generationId: null, trimStartSec: 0.5, trimEndSec: 4, volume: 1, muted: false, transition: "cut" },
        ],
        audioClips: [],
      },
    });
    assert.equal(savedTimeline.project.timeline.clips.length, 1);
    assert.equal(savedTimeline.project.timeline.clips[0].trimStartSec, 0.5);

    // 验证任务重试接口
    const retried = await request(base, `/api/jobs/${done.job.id}/retry`, { method: "POST", body: {} });
    assert.equal(retried.job.state, "queued");

    // 验证连续剧目、跨集资产圣经（含角色变体与音色、场景）以及首帧 2.5D 本地渲染成片
    const createdSeries = await request(base, "/api/series", {
      body: { name: "赛博雨夜", stylePrompt: "国漫厚涂赛博朋克画风" },
    });
    const ep1Id = createdSeries.episode.id;
    const ep2 = await request(base, `/api/series/${createdSeries.series.id}/episodes`, {
      body: { name: "第 2 集：车站重逢" },
    });
    const ep2Id = ep2.project.id;

    const hero = await request(base, "/api/assets", {
      body: {
        seriesId: createdSeries.series.id,
        kind: "character",
        name: "主角林夏",
        description: "短发，黑色风衣",
        voice: { provider: "default", voiceId: "female_calm", label: "冷静女声" },
        angles: [{ label: "正面", dataUrl: PNG }],
      },
    });
    const withVariant = await request(base, `/api/assets/${hero.asset.id}/variants`, {
      body: { name: "雨夜战损", description: "风衣破损，脸颊带伤", angles: [{ label: "战损正面", dataUrl: PNG }] },
    });
    assert.equal(withVariant.asset.variants.length, 1);

    // 验证第 2 集可直接复用同一剧目的角色资产与变体
    const ep2Bundle = await request(base, `/api/projects/${ep2Id}`);
    assert.equal(ep2Bundle.series.id, createdSeries.series.id);
    assert.equal(ep2Bundle.episodes.length, 2);
    assert.ok(ep2Bundle.assets.some((a: { id: string; variants: unknown[] }) => a.id === hero.asset.id && a.variants.length === 1));

    // 为第 1 集的首个分镜上传首帧定妆图并执行本地 2.5D 静态运镜渲染
    const ep1Bundle = await request(base, `/api/projects/${ep1Id}`);
    const ep1ShotId = ep1Bundle.shots[0].id;
    const kfUpdated = await request(base, `/api/shots/${ep1ShotId}/keyframe`, { body: { dataUrl: PNG } });
    assert.ok(kfUpdated.shot.keyframePath);

    const staticQueued = await request(base, `/api/shots/${ep1ShotId}/render-static`, { method: "POST", body: {} });
    const staticDone = await waitJob(base, ep1Id, staticQueued.job.id);
    assert.equal(staticDone.job.state, "succeeded");
    assert.ok(staticDone.job.outputPath);
    const staticGen = staticDone.bundle.generations.find((g: { id: string }) => g.id === staticQueued.generation.id);
    assert.equal(staticGen.status, "succeeded");
    assert.ok(staticGen.videoPath);

    // 验证 AI 音色列表端点
    const voicesRes = await request(base, "/api/ai/voices");
    assert.ok(Array.isArray(voicesRes.voices) && voicesRes.voices.length >= 6);

    // 验证 Markdown 剧本导入接口的文件格式校验与原稿保存
    await assert.rejects(
      () =>
        request(base, `/api/ai/projects/${ep1Id}/import-markdown`, {
          body: { filename: "script.txt", content: "# 第一场" },
        }),
      /仅支持导入 \.md/,
    );
    await assert.rejects(
      () =>
        request(base, `/api/ai/projects/${ep1Id}/import-markdown`, {
          body: { filename: "ep1.md", content: "# 第一场 旧车站\n\n林夏举起铜怀表。" },
        }),
      /MiniMax/,
    );
    const ep1AfterImport = await request(base, `/api/projects/${ep1Id}`);
    assert.match(ep1AfterImport.project.directorScript, /铜怀表/);

    // 验证剧目成片片段库：将第 1 集生成的 2.5D 成片收藏，并在第 2 集零成本复用
    const savedClip = await request(base, `/api/generations/${staticGen.id}/save-clip`, {
      body: { title: "雨夜站台通用空镜", tags: ["空镜", "雨夜"] },
    });
    assert.equal(savedClip.clip.title, "雨夜站台通用空镜");

    const ep2AfterSave = await request(base, `/api/projects/${ep2Id}`);
    assert.ok(ep2AfterSave.clips.some((c: { id: string }) => c.id === savedClip.clip.id));

    const ep2ShotId = ep2AfterSave.shots[0].id;
    const reused = await request(base, `/api/shots/${ep2ShotId}/reuse-clip`, {
      body: { clipId: savedClip.clip.id },
    });
    assert.equal(reused.generation.provider, "library");
    assert.equal(reused.generation.status, "succeeded");
    assert.equal(reused.generation.videoPath, staticGen.videoPath);

    // 验证剧集列表分集摘要信息（分镜数、导出状态、预览缩略图）
    const seriesListRes = await request(base, "/api/series");
    const targetSeries = seriesListRes.series.find((s: { id: string }) => s.id === createdSeries.series.id);
    assert.ok(targetSeries);
    assert.equal(targetSeries.episodes.length, 2);
    const ep1Summary = targetSeries.episodes.find((e: { id: string }) => e.id === ep1Id);
    assert.equal(ep1Summary.shotCount, 1);
    assert.equal(ep1Summary.masterCount, 0);
    assert.ok(ep1Summary.previewImagePath);

    // 验证全局风格编辑接口
    const createdStyle = await request(base, "/api/assets", {
      body: { seriesId: null, kind: "style", name: "测试水彩风格", description: "柔和手绘水彩质感", angles: [] },
    });
    const updatedStyle = await request(base, `/api/assets/${createdStyle.asset.id}`, {
      method: "PUT",
      body: { name: "测试水彩风格·精修", description: "柔和手绘水彩质感，暖色调自然光" },
    });
    assert.equal(updatedStyle.asset.name, "测试水彩风格·精修");

    // 验证提示词库与运镜库增删改查
    const initialPresets = await request(base, "/api/presets");
    assert.ok(initialPresets.prompts.length >= 6);
    assert.ok(initialPresets.cameras.length >= 6);

    const createdPrompt = await request(base, "/api/presets/prompts", {
      body: { name: "暴雨氛围", category: "lighting", content: "倾盆大雨，水面涟漪与闪电高光", description: "雨夜镜头" },
    });
    assert.equal(createdPrompt.prompt.name, "暴雨氛围");
    const updatedPrompt = await request(base, `/api/presets/prompts/${createdPrompt.prompt.id}`, {
      method: "PUT",
      body: { content: "倾盆大雨，霓虹倒影与闪电高光" },
    });
    assert.match(updatedPrompt.prompt.content, /霓虹倒影/);
    await request(base, `/api/presets/prompts/${createdPrompt.prompt.id}`, { method: "DELETE" });

    const createdCamera = await request(base, "/api/presets/cameras", {
      body: {
        name: "急推冲击",
        move: "push",
        speed: "fast",
        amplitude: "large",
        promptSuffix: "镜头急速推近角色双眸",
        description: "冲突爆发瞬间",
      },
    });
    assert.equal(createdCamera.camera.move, "push");
    const updatedCamera = await request(base, `/api/presets/cameras/${createdCamera.camera.id}`, {
      method: "PUT",
      body: { speed: "medium", promptSuffix: "镜头中速稳步推进" },
    });
    assert.equal(updatedCamera.camera.speed, "medium");
    await request(base, `/api/presets/cameras/${createdCamera.camera.id}`, { method: "DELETE" });
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
