import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { Degradation } from "@sayai/contracts";

const exec = promisify(execFile);

export type Probe = {
  width: number;
  height: number;
  fps: number;
  duration: number;
  hasAudio: boolean;
};

export type TimelineRenderVideoInput = {
  path: string;
  trimStartSec?: number;
  trimEndSec?: number | null;
};

export type TimelineRenderAudioInput = {
  path: string;
  startSec?: number;
  volume?: number;
  muted?: boolean;
};

async function runBin(bin: string, args: string[], timeoutMs = 600_000): Promise<void> {
  try {
    await exec(bin, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 });
  } catch (error: any) {
    if (error?.code === "ENOENT") throw new Error(`未找到 ${bin}`);
    const stderr = Buffer.isBuffer(error?.stderr)
      ? error.stderr.toString("utf8")
      : String(error?.stderr || error?.message || "");
    const detail = stderr.trim().split("\n").slice(-4).join(" ");
    throw new Error(detail || `${bin} 执行失败`);
  }
}

function ffmpeg(args: string[]): Promise<void> {
  return runBin("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args]);
}

export async function ffmpegInfo(): Promise<{ available: boolean; version: string }> {
  try {
    const { stdout } = await exec("ffmpeg", ["-version"], { timeout: 8000, encoding: "utf8" });
    return { available: true, version: stdout.split("\n")[0] || "ffmpeg" };
  } catch (error: any) {
    if (error?.code === "ENOENT") return { available: false, version: "" };
    const stdout = String(error?.stdout || "");
    if (stdout.includes("ffmpeg")) return { available: true, version: stdout.split("\n")[0] };
    return { available: false, version: "" };
  }
}

async function binRuns(name: string): Promise<boolean> {
  try {
    await exec(name, ["-h"], { timeout: 4000, maxBuffer: 1024 * 1024 });
    return true;
  } catch (error: any) {
    if (error?.code === "ENOENT") return false;
    return typeof error?.code === "number";
  }
}

export async function findRealesrgan(): Promise<string | null> {
  const candidates = [
    process.env.SAYAI_REALESRGAN_BIN?.trim(),
    path.resolve(process.cwd(), "bin/realesrgan/realesrgan-ncnn-vulkan"),
    path.resolve(process.cwd(), "../../bin/realesrgan/realesrgan-ncnn-vulkan"),
    "realesrgan-ncnn-vulkan",
    "realesrgan-ncnn",
    "realesrgan",
  ].filter((item): item is string => Boolean(item));

  for (const name of candidates) {
    if (name.includes(path.sep) && !fs.existsSync(name)) continue;
    if (await binRuns(name)) return name;
  }
  return null;
}

export async function probeVideo(file: string): Promise<Probe> {
  const { stdout } = await exec(
    "ffprobe",
    ["-v", "error", "-show_format", "-show_streams", "-of", "json", file],
    { timeout: 20_000, maxBuffer: 4 * 1024 * 1024, encoding: "utf8" },
  );
  const json = JSON.parse(stdout);
  const streams: any[] = json.streams || [];
  const video = streams.find((item) => item.codec_type === "video") || {};
  const rate = String(video.r_frame_rate || video.avg_frame_rate || "0/1");
  const [num, den] = rate.split("/").map(Number);
  const fps = den ? num / den : Number(rate) || 0;
  return {
    width: Number(video.width) || 0,
    height: Number(video.height) || 0,
    fps,
    duration: Number(json.format?.duration || video.duration) || 0,
    hasAudio: streams.some((item) => item.codec_type === "audio"),
  };
}

export async function extractTailFrame(input: string, output: string): Promise<void> {
  const info = await ffmpegInfo();
  if (!info.available) throw new Error("未找到 ffmpeg，无法抽取尾帧");
  fs.mkdirSync(path.dirname(output), { recursive: true });
  // 逐帧覆盖输出文件以保留最后一帧，避免按时间戳定位落在片尾之后导致空文件
  await ffmpeg(["-y", "-i", input, "-update", "1", output]);
  if (!fs.existsSync(output) || fs.statSync(output).size < 32) {
    throw new Error("ffmpeg 没有写出尾帧");
  }
}

function fitFilter(width: number, height: number): string {
  return `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
}

function audioArgs(hasAudio: boolean): string[] {
  return hasAudio ? ["-c:a", "aac", "-b:a", "128k"] : ["-an"];
}

export async function renderDelivery(opts: {
  input: string;
  output: string;
  width: number;
  height: number;
  fps: number;
  scale: boolean;
  interpolate: boolean;
}): Promise<{ degradations: Degradation[] }> {
  const info = await ffmpegInfo();
  if (!info.available) throw new Error("未找到 ffmpeg，无法执行缩放或插帧");
  const degradations: Degradation[] = [];
  fs.mkdirSync(path.dirname(opts.output), { recursive: true });
  const temps: string[] = [];
  let current = opts.input;
  try {
    if (opts.scale) {
      const bin = await findRealesrgan();
      if (bin) {
        const workDir = path.join(path.dirname(opts.output), `.esrgan-work-${Date.now()}`);
        const inFrames = path.join(workDir, "in");
        const outFrames = path.join(workDir, "out");
        const up = path.join(path.dirname(opts.output), `.esrgan-${path.basename(opts.output)}`);
        temps.push(up, workDir);
        try {
          const srcProbe = await probeVideo(opts.input);
          const srcFps = srcProbe.fps > 1 ? srcProbe.fps : opts.fps || 30;
          fs.mkdirSync(inFrames, { recursive: true });
          fs.mkdirSync(outFrames, { recursive: true });

          // 1. 拆帧为 JPG 序列
          await ffmpeg(["-y", "-i", opts.input, "-qscale:v", "2", path.join(inFrames, "frame_%06d.jpg")]);

          // 2. 使用 Real-ESRGAN 动漫/视频专精模型做 2x GPU 批量超分
          const modelsDir = path.join(path.dirname(bin), "models");
          const esrganArgs = ["-i", inFrames, "-o", outFrames, "-n", "realesr-animevideov3", "-s", "2", "-f", "jpg"];
          if (bin.includes(path.sep) && fs.existsSync(modelsDir)) {
            esrganArgs.push("-m", modelsDir);
          }
          await runBin(bin, esrganArgs, 900_000);

          // 3. 将超分后的帧序列与原音频重新封装为 MP4
          const muxArgs = [
            "-y",
            "-framerate",
            String(srcFps),
            "-i",
            path.join(outFrames, "frame_%06d.jpg"),
          ];
          if (srcProbe.hasAudio) {
            muxArgs.push("-i", opts.input, "-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "128k");
          } else {
            muxArgs.push("-an");
          }
          muxArgs.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "18", up);
          await ffmpeg(muxArgs);

          if (fs.existsSync(up) && fs.statSync(up).size > 64) {
            current = up;
            degradations.push({
              code: "realesrgan",
              field: "upscale",
              message: `已用本机 GPU（realesr-animevideov3 2x）完成 AI 超分，并对齐到 ${opts.width}×${opts.height}`,
            });
          } else {
            throw new Error("未生成超分视频文件");
          }
        } catch (error) {
          current = opts.input;
          const message = error instanceof Error ? error.message : "失败";
          degradations.push({
            code: "realesrgan_failed",
            field: "upscale",
            message: `${path.basename(bin)} 超分失败（${message}），已自动回退 ffmpeg 缩放`,
          });
        }
      } else {
        degradations.push({
          code: "realesrgan_missing",
          field: "upscale",
          message: "未安装 realesrgan-ncnn-vulkan，已用 ffmpeg 缩放到交付规格",
        });
      }
      const fitted = path.join(path.dirname(opts.output), `.fit-${path.basename(opts.output)}`);
      temps.push(fitted);
      const probe = await probeVideo(current);
      await ffmpeg([
        "-y",
        "-i",
        current,
        "-vf",
        fitFilter(opts.width, opts.height),
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-preset",
        "veryfast",
        "-crf",
        "18",
        ...audioArgs(probe.hasAudio),
        fitted,
      ]);
      current = fitted;
    }

    if (opts.interpolate) {
      const probe = await probeVideo(current);
      if (Math.abs(probe.fps - opts.fps) < 0.25) {
        degradations.push({
          code: "fps_already",
          field: "interpolate",
          message: `源帧率已接近 ${opts.fps} fps，没有重做插帧`,
        });
        if (path.resolve(current) !== path.resolve(opts.output)) fs.copyFileSync(current, opts.output);
      } else {
        await ffmpeg([
          "-y",
          "-i",
          current,
          "-vf",
          `minterpolate=fps=${opts.fps}:mi_mode=blend`,
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          "-preset",
          "veryfast",
          "-crf",
          "18",
          ...audioArgs(probe.hasAudio),
          opts.output,
        ]);
      }
    } else if (path.resolve(current) !== path.resolve(opts.output)) {
      fs.copyFileSync(current, opts.output);
    }
    return { degradations };
  } finally {
    for (const file of temps) {
      if (path.resolve(file) !== path.resolve(opts.output)) fs.rmSync(file, { recursive: true, force: true });
    }
  }
}

export async function renderTimelineMaster(opts: {
  videos: TimelineRenderVideoInput[];
  audios: TimelineRenderAudioInput[];
  output: string;
  width: number;
  height: number;
  fps: number;
}): Promise<void> {
  const info = await ffmpegInfo();
  if (!info.available) throw new Error("未找到 ffmpeg，无法合成母版");
  if (!opts.videos.length) throw new Error("没有可合成的成片");
  fs.mkdirSync(path.dirname(opts.output), { recursive: true });

  const probes = await Promise.all(opts.videos.map((clip) => probeVideo(clip.path)));
  const hasVideoAudio = probes.some((probe) => probe.hasAudio);
  const activeAudios = opts.audios.filter((item) => !item.muted && (item.volume ?? 1) > 0);
  const args = ["-y"];

  for (const clip of opts.videos) {
    if (clip.trimStartSec && clip.trimStartSec > 0) {
      args.push("-ss", String(clip.trimStartSec));
    }
    if (clip.trimEndSec && clip.trimEndSec > (clip.trimStartSec ?? 0)) {
      args.push("-to", String(clip.trimEndSec));
    }
    args.push("-i", clip.path);
  }
  for (const audio of activeAudios) {
    args.push("-i", audio.path);
  }

  const filterParts: string[] = [];
  for (let i = 0; i < opts.videos.length; i++) {
    filterParts.push(
      `[${i}:v]scale=${opts.width}:${opts.height}:force_original_aspect_ratio=decrease,pad=${opts.width}:${opts.height}:(ow-iw)/2:(oh-ih)/2,fps=${opts.fps},setsar=1,setpts=PTS-STARTPTS[v${i}]`,
    );
  }

  // 任一视频片段带原声时，将各段音频统一为 48kHz 立体声并随画面同步拼接，无声片段以等长静音占位
  if (hasVideoAudio) {
    for (let i = 0; i < opts.videos.length; i++) {
      const clip = opts.videos[i];
      const probe = probes[i];
      if (probe.hasAudio) {
        filterParts.push(
          `[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[va${i}]`,
        );
      } else {
        const start = Math.max(0, clip.trimStartSec ?? 0);
        const rawEnd =
          clip.trimEndSec != null && clip.trimEndSec > start
            ? probe.duration > 0
              ? Math.min(clip.trimEndSec, probe.duration)
              : clip.trimEndSec
            : probe.duration;
        const clipDuration = Math.max(0.05, rawEnd - start);
        filterParts.push(
          `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${clipDuration.toFixed(3)},asetpts=PTS-STARTPTS[va${i}]`,
        );
      }
    }
    filterParts.push(
      `${opts.videos.map((_, i) => `[v${i}][va${i}]`).join("")}concat=n=${opts.videos.length}:v=1:a=1[vout][vaout]`,
    );
  } else {
    filterParts.push(`${opts.videos.map((_, i) => `[v${i}]`).join("")}concat=n=${opts.videos.length}:v=1:a=0[vout]`);
  }

  const mixLabels: string[] = [];
  if (hasVideoAudio) {
    mixLabels.push("[vaout]");
  }
  for (let i = 0; i < activeAudios.length; i++) {
    const inputIndex = opts.videos.length + i;
    const audio = activeAudios[i];
    const delayMs = Math.max(0, Math.round((audio.startSec ?? 0) * 1000));
    const volume = Math.max(0, Math.min(2, audio.volume ?? 1));
    const chain: string[] = ["aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo"];
    if (delayMs > 0) chain.push(`adelay=${delayMs}|${delayMs}`);
    if (Math.abs(volume - 1) > 0.01) chain.push(`volume=${volume.toFixed(2)}`);
    filterParts.push(`[${inputIndex}:a]${chain.join(",")}[a${i}]`);
    mixLabels.push(`[a${i}]`);
  }

  const hasAudioOutput = mixLabels.length > 0;
  if (mixLabels.length === 1) {
    filterParts.push(`${mixLabels[0]}anull[aout]`);
  } else if (mixLabels.length > 1) {
    filterParts.push(
      `${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=longest:dropout_transition=0:normalize=0[aout]`,
    );
  }

  args.push("-filter_complex", filterParts.join(";"), "-map", "[vout]");
  if (hasAudioOutput) {
    args.push("-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-shortest");
  } else {
    args.push("-an");
  }
  args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "18", opts.output);
  await ffmpeg(args);
}

export async function muxMaster(opts: {
  videos: string[];
  audio: string | null;
  output: string;
  width: number;
  height: number;
  fps: number;
}): Promise<void> {
  await renderTimelineMaster({
    videos: opts.videos.map((file) => ({ path: file })),
    audios: opts.audio ? [{ path: opts.audio }] : [],
    output: opts.output,
    width: opts.width,
    height: opts.height,
    fps: opts.fps,
  });
}

export async function renderKenBurnsClip(opts: {
  imagePath: string;
  output: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  move?: string;
}): Promise<void> {
  const info = await ffmpegInfo();
  if (!info.available) throw new Error("未找到 ffmpeg，无法执行 2.5D 静态运镜渲染");
  if (!fs.existsSync(opts.imagePath)) throw new Error("首帧定妆图文件不存在");
  fs.mkdirSync(path.dirname(opts.output), { recursive: true });

  const fps = Math.max(10, Math.min(60, Math.round(opts.fps || 30)));
  const duration = Math.max(1, Math.min(60, opts.durationSec || 5));
  const frames = Math.max(1, Math.round(duration * fps));
  const move = opts.move || "push";

  // 先将图片按覆盖模式放大到目标画幅的 1.25 倍，再由 zoompan 在画幅内做平滑推拉摇移
  const preW = Math.round(opts.width * 1.25);
  const preH = Math.round(opts.height * 1.25);
  const baseScale = `scale=${preW}:${preH}:force_original_aspect_ratio=increase,crop=${preW}:${preH}`;

  let zoomExpr = `1+0.12*on/${frames}`;
  let xExpr = "iw/2-(iw/zoom/2)";
  let yExpr = "ih/2-(ih/zoom/2)";

  if (move === "pull") {
    zoomExpr = `1.14-0.12*on/${frames}`;
  } else if (move === "pan_left" || move === "truck_left") {
    zoomExpr = "1.12";
    xExpr = `(iw-iw/zoom)*(1-on/${frames})`;
  } else if (move === "pan_right" || move === "truck_right") {
    zoomExpr = "1.12";
    xExpr = `(iw-iw/zoom)*(on/${frames})`;
  } else if (move === "tilt_up") {
    zoomExpr = "1.12";
    yExpr = `(ih-ih/zoom)*(1-on/${frames})`;
  } else if (move === "tilt_down") {
    zoomExpr = "1.12";
    yExpr = `(ih-ih/zoom)*(on/${frames})`;
  } else if (move === "static") {
    zoomExpr = "1.0";
  }

  const filter = `${baseScale},zoompan=z='${zoomExpr}':x='${xExpr}':y='${yExpr}':d=${frames}:s=${opts.width}x${opts.height}:fps=${fps},setsar=1`;

  await ffmpeg([
    "-y",
    "-loop",
    "1",
    "-i",
    opts.imagePath,
    "-vf",
    filter,
    "-t",
    String(duration),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "veryfast",
    "-crf",
    "18",
    "-an",
    opts.output,
  ]);
}
