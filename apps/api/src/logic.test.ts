import assert from "node:assert/strict";
import test from "node:test";
import {
  compileShotPlan,
  createDefaultRegistry,
  decideContinuation,
  happywanAdapter,
  happywanOrigin,
  MINIMAX_VOICE_PRESETS,
  minimaxAdapter,
  nearestRatio,
  parseBreakdownJson,
  seedanceAdapter,
} from "@sayai/providers";

const base = {
  provider: "seedance" as const,
  model: "doubao-seedance-2-0-260128",
  freePrompt: "雨夜",
  shotPrompt: "她走进车站",
  directorScript: "先远景",
  shotNote: "",
  voiceoverScript: "",
  sceneText: "旧车站，夜，钠灯",
  styleText: null,
  camera: { move: "push" as const, speed: "slow" as const, amplitude: "small" as const },
  durationSec: 5,
  delivery: { width: 1920, height: 1080, fps: 30 },
  refs: [],
  continuation: null,
  hasVoiceAudio: false,
  transport: "poll" as const,
};

test("画幅按交付规格就近选取", () => {
  assert.equal(nearestRatio(1920, 1080), "16:9");
  assert.equal(nearestRatio(1080, 1920), "9:16");
});

test("运镜和场景写进提示词并记下降级", () => {
  const plan = compileShotPlan(base);
  assert.match(plan.prompt, /运镜/);
  assert.match(plan.prompt, /场景/);
  assert.equal(plan.cameraFixed, null);
  assert.ok(plan.degradations.some((item) => item.field === "camera"));
  assert.ok(plan.degradations.some((item) => item.field === "scene"));
  assert.ok(plan.degradations.some((item) => item.field === "callback"));
});

test("Seedance 1.0 Pro 的固定镜头才传 camera_fixed", () => {
  const plan = compileShotPlan({
    ...base,
    model: "doubao-seedance-1-0-pro",
    camera: { move: "static", speed: "medium", amplitude: "medium" },
  });
  assert.equal(plan.cameraFixed, true);
});

test("时长超出供应商范围会被夹住", () => {
  const plan = compileShotPlan({ ...base, durationSec: 1 });
  assert.equal(plan.duration, 4);
  assert.ok(plan.degradations.some((item) => item.code === "duration_clamped"));
});

test("续作：有地址走原生延长，否则抽尾帧，MiniMax 始终抽尾帧", () => {
  const native = decideContinuation({
    provider: "happywan",
    remoteVideoUrl: "https://cdn.example/clip.mp4",
    hasLocalVideo: true,
    ffmpeg: true,
  });
  assert.equal(native.mode, "native");
  const tail = decideContinuation({
    provider: "seedance",
    remoteVideoUrl: null,
    hasLocalVideo: true,
    ffmpeg: true,
  });
  assert.equal(tail.mode, "tail_frame");
  const minimax = decideContinuation({
    provider: "minimax",
    remoteVideoUrl: "https://cdn.example/clip.mp4",
    hasLocalVideo: true,
    ffmpeg: true,
  });
  assert.equal(minimax.mode, "tail_frame");
  const blocked = decideContinuation({
    provider: "minimax",
    remoteVideoUrl: null,
    hasLocalVideo: true,
    ffmpeg: false,
  });
  assert.equal(blocked.mode, "blocked");
  assert.match(blocked.reason, /ffmpeg/);
});

test("首帧续作不把参考图放进请求", () => {
  const plan = compileShotPlan({
    ...base,
    refs: [{ path: "/tmp/a.png", label: "林夏·正面", description: "短发", bytes: 100 }],
    continuation: { mode: "tail_frame", tailFramePath: "/tmp/tail.png", reason: "改用尾帧" },
  });
  assert.deepEqual(
    plan.images.map((image) => image.role),
    ["first_frame"],
  );
  assert.match(plan.prompt, /林夏/);
  assert.ok(plan.degradations.some((item) => item.code === "ref_folded"));
});

test("成功但没有视频地址不算成功", () => {
  assert.equal(seedanceAdapter.parsePayload({ status: "succeeded", content: {} }).kind, "failed");
  assert.equal(minimaxAdapter.parsePayload({ task: { status: "succeeded", content: {} } }).kind, "failed");
  assert.equal(happywanAdapter.parsePayload({ output: { task_status: "SUCCEEDED" } }).kind, "failed");
  assert.equal(seedanceAdapter.parsePayload({ status: "running" }).kind, "pending");
  assert.equal(happywanAdapter.parsePayload({ output: { task_status: "PENDING" } }).kind, "pending");
});

test("HappyWan 主机名由工作空间拼出来", () => {
  assert.equal(
    happywanOrigin({ baseUrl: null, workspaceId: "ws-1", region: "cn-beijing" }),
    "https://ws-1.cn-beijing.maas.aliyuncs.com",
  );
  assert.equal(
    happywanOrigin({ baseUrl: "https://example.com/", workspaceId: null, region: "ap-southeast-1" }),
    "https://example.com",
  );
});

test("插件注册表支持动态扩展新供应商", () => {
  const registry = createDefaultRegistry();
  assert.ok(registry.has("seedance"));
  assert.ok(registry.has("minimax"));
  assert.ok(registry.has("happywan"));
  assert.ok(registry.has("custom-gateway"));
  assert.ok(registry.list().length >= 4);
});

test("剧本拆镜 JSON 解析兼容代码块包裹并提取角色、场景、道具、配音与运镜", () => {
  const raw =
    '```json\n' +
    JSON.stringify({
      characters: [
        { name: "林夏", description: "短发风衣女侦探", voiceId: "female-yujie", voiceSuggestion: "冷静低沉", voiceSpeed: 0.95 },
        { name: "陈默", description: "沉稳中年警官", voiceSuggestion: "成熟沉稳男声" },
      ],
      scenes: [{ name: "旧车站", description: "雨夜站台", timeOfDay: "深夜", lighting: "钠灯", ambience: "雨声" }],
      props: [{ name: "铜怀表", description: "表壳有裂痕的旧怀表" }],
      shots: [
        {
          title: "镜1",
          prompt: "远景车站雨夜，林夏低头查看铜怀表",
          durationSec: 6,
          cameraMove: "push",
          cameraSpeed: "slow",
          cameraAmplitude: "small",
          characters: ["林夏"],
          sceneName: "旧车站",
          props: ["铜怀表"],
          dialogueSpeaker: "林夏",
          dialogueEmotion: "fearful",
          dialogue: "时间已经停在三点半了。",
        },
      ],
    }) +
    "\n```";
  const parsed = parseBreakdownJson(raw);
  assert.ok(parsed);
  assert.equal(parsed.characters[0].name, "林夏");
  assert.equal(parsed.characters[0].voiceId, "female-yujie");
  assert.equal(parsed.characters[0].voiceSpeed, 0.95);
  assert.equal(parsed.characters[1].voiceId, "male-qn-jingying");
  assert.equal(parsed.scenes[0].name, "旧车站");
  assert.equal(parsed.props[0].name, "铜怀表");
  assert.equal(parsed.shots[0].durationSec, 6);
  assert.equal(parsed.shots[0].cameraMove, "push");
  assert.equal(parsed.shots[0].cameraSpeed, "slow");
  assert.equal(parsed.shots[0].cameraAmplitude, "small");
  assert.deepEqual(parsed.shots[0].props, ["铜怀表"]);
  assert.equal(parsed.shots[0].dialogueSpeaker, "林夏");
  assert.equal(parsed.shots[0].dialogueEmotion, "fearful");
  assert.equal(parsed.shots[0].dialogue, "时间已经停在三点半了。");
  assert.ok(MINIMAX_VOICE_PRESETS.length >= 6);

  // 兼容尾随逗号与下划线字段名
  const snakeRaw =
    '<think>思考过程</think>\n{"storyboard":[{"title":"镜2","visual_prompt":"雨夜特写","duration_sec":4,"camera_move":"orbit",}],}';
  const snakeParsed = parseBreakdownJson(snakeRaw);
  assert.ok(snakeParsed);
  assert.equal(snakeParsed.shots[0].prompt, "雨夜特写");
  assert.equal(snakeParsed.shots[0].cameraMove, "orbit");
});

test("分镜存在首帧定妆图时自动以 first_frame 驱动图生视频", () => {
  const plan = compileShotPlan({
    ...base,
    provider: "minimax",
    model: "MiniMax-H3",
    keyframePath: "/tmp/kf.jpg",
    refs: [{ path: "/tmp/char.png", label: "林夏·正面", description: "短发风衣", bytes: 100 }],
  });
  assert.deepEqual(
    plan.images.map((img) => img.role),
    ["first_frame"],
  );
  assert.equal(plan.images[0].path, "/tmp/kf.jpg");
  assert.ok(plan.degradations.some((d) => d.code === "ref_folded"));
});
