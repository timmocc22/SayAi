import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { extractTailFrame, probeVideo, renderDelivery, renderKenBurnsClip, renderTimelineMaster } from "@sayai/media";

const exec = promisify(execFile);

test("ffmpeg 抽出的是尾帧而不是第一帧", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sayai-tail-"));
  const clip = path.join(dir, "clip.mp4");
  const frame = path.join(dir, "tail.png");
  await exec("ffmpeg", [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=blue:s=32x32:d=0.4:r=10",
    "-f",
    "lavfi",
    "-i",
    "color=c=red:s=32x32:d=0.4:r=10",
    "-filter_complex",
    "[0:v][1:v]concat=n=2:v=1:a=0",
    "-an",
    clip,
  ]);
  await extractTailFrame(clip, frame);
  const { stdout } = await exec("ffmpeg", ["-i", frame, "-f", "rawvideo", "-pix_fmt", "rgb24", "-frames:v", "1", "-"], {
    encoding: "buffer",
    maxBuffer: 1024 * 1024,
  });
  const red = stdout[0];
  const green = stdout[1];
  const blue = stdout[2];
  assert.ok(red > 180 && green < 80 && blue < 80, `尾帧颜色是 ${red},${green},${blue}，应接近红色`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("交付规格用 ffmpeg 缩放和插帧，并点名缺失的 Real-ESRGAN", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sayai-deliver-"));
  const clip = path.join(dir, "clip.mp4");
  const output = path.join(dir, "out.mp4");
  await exec("ffmpeg", [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=gray:s=32x24:d=0.4:r=10",
    "-an",
    clip,
  ]);
  const result = await renderDelivery({
    input: clip,
    output,
    width: 64,
    height: 48,
    fps: 30,
    scale: true,
    interpolate: true,
  });
  assert.ok(
    result.degradations.some((item) => item.code === "realesrgan" || item.message.includes("realesrgan-ncnn-vulkan")),
  );
  const probed = await probeVideo(output);
  assert.equal(probed.width, 64);
  assert.equal(probed.height, 48);
  assert.ok(probed.fps > 20, `帧率 ${probed.fps}`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("多轨时间线支持片段裁切与母版合成", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sayai-timeline-"));
  const clipA = path.join(dir, "a.mp4");
  const clipB = path.join(dir, "b.mp4");
  const out = path.join(dir, "master.mp4");
  await exec("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=blue:s=64x48:d=1.0:r=15", "-an", clipA]);
  await exec("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=green:s=64x48:d=1.0:r=15", "-an", clipB]);
  await renderTimelineMaster({
    videos: [
      { path: clipA, trimStartSec: 0.2, trimEndSec: 0.7 },
      { path: clipB, trimStartSec: 0, trimEndSec: 0.5 },
    ],
    audios: [],
    output: out,
    width: 64,
    height: 48,
    fps: 15,
  });
  const probed = await probeVideo(out);
  assert.equal(probed.width, 64);
  assert.equal(probed.height, 48);
  assert.ok(probed.duration >= 0.8 && probed.duration <= 1.3, `合成时长 ${probed.duration} 秒不符合裁切预期`);
  assert.equal(probed.hasAudio, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("母版合成保留分镜视频原声，并兼容无声片段与独立音轨混音", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sayai-master-audio-"));
  const clipWithAudio = path.join(dir, "with-audio.mp4");
  const clipSilent = path.join(dir, "silent.mp4");
  const bgm = path.join(dir, "bgm.wav");
  const outOriginalOnly = path.join(dir, "master-original.mp4");
  const outMixed = path.join(dir, "master-mixed.mp4");

  await exec("ffmpeg", [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=blue:s=64x48:d=1.0:r=15",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:sample_rate=44100:duration=1.0",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    clipWithAudio,
  ]);
  await exec("ffmpeg", [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=green:s=64x48:d=0.6:r=15",
    "-an",
    clipSilent,
  ]);
  await exec("ffmpeg", [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=880:sample_rate=48000:duration=0.8",
    bgm,
  ]);

  await renderTimelineMaster({
    videos: [
      { path: clipWithAudio, trimStartSec: 0.2, trimEndSec: 0.8 },
      { path: clipSilent, trimStartSec: 0, trimEndSec: 0.5 },
    ],
    audios: [],
    output: outOriginalOnly,
    width: 64,
    height: 48,
    fps: 15,
  });

  const probedOriginal = await probeVideo(outOriginalOnly);
  assert.equal(probedOriginal.hasAudio, true, "母版应保留分镜视频原声");
  assert.ok(probedOriginal.duration >= 0.9 && probedOriginal.duration <= 1.3, `合成时长 ${probedOriginal.duration} 秒不符合预期`);

  const { stderr: volLog } = await exec("ffmpeg", [
    "-hide_banner",
    "-i",
    outOriginalOnly,
    "-af",
    "volumedetect",
    "-f",
    "null",
    "-",
  ]);
  const maxVolMatch = volLog.match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
  assert.ok(maxVolMatch, `未能检测到音量信息: ${volLog}`);
  assert.ok(Number(maxVolMatch[1]) > -30, `母版音轨接近静音，max_volume=${maxVolMatch[1]} dB`);

  await renderTimelineMaster({
    videos: [{ path: clipWithAudio }, { path: clipSilent }],
    audios: [{ path: bgm, startSec: 0.3, volume: 0.5 }],
    output: outMixed,
    width: 64,
    height: 48,
    fps: 15,
  });

  const probedMixed = await probeVideo(outMixed);
  assert.equal(probedMixed.hasAudio, true, "混音后的母版应包含音轨");
  assert.ok(probedMixed.duration >= 1.4 && probedMixed.duration <= 1.8, `混音母版时长 ${probedMixed.duration} 秒不符合预期`);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("2.5D 静态图运镜可渲染出目标规格与时长的视频", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sayai-kb-"));
  const img = path.join(dir, "keyframe.png");
  const out = path.join(dir, "kb.mp4");
  await exec("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=orange:s=128x72:d=0.1", "-frames:v", "1", img]);
  await renderKenBurnsClip({
    imagePath: img,
    output: out,
    width: 64,
    height: 36,
    fps: 15,
    durationSec: 1,
    move: "push",
  });
  const probed = await probeVideo(out);
  assert.equal(probed.width, 64);
  assert.equal(probed.height, 36);
  assert.ok(probed.duration >= 0.8 && probed.duration <= 1.3, `2.5D 运镜时长 ${probed.duration}`);
  fs.rmSync(dir, { recursive: true, force: true });
});
