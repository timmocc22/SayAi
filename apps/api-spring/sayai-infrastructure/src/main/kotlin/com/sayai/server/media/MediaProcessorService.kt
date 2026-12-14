package com.sayai.server.media

import com.sayai.server.common.util.JsonUtils
import com.sayai.server.config.SayAiProperties
import com.sayai.server.domain.dto.Degradation
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import org.springframework.stereotype.Service

@Service
class MediaProcessorService(private val properties: SayAiProperties) {

    data class BinaryStatus(val available: Boolean, val version: String)
    data class VideoProbe(val width: Int, val height: Int, val fps: Double, val duration: Double, val hasAudio: Boolean)
    data class VideoClipInput(val path: Path, val trimStartSec: Double? = null, val trimEndSec: Double? = null)
    data class AudioClipInput(
        val path: Path,
        val startSec: Double? = null,
        val volume: Double? = null,
        val muted: Boolean = false,
    )

    @Volatile
    private var cachedFfmpegBin: String? = null
    @Volatile
    private var cachedFfprobeBin: String? = null

    private fun resolveFfmpegTool(tool: String): String {
        val cached = if (tool == "ffprobe") cachedFfprobeBin else cachedFfmpegBin
        if (cached != null) return cached

        val directOk = runCatching {
            val p = ProcessBuilder(tool, "-version").redirectErrorStream(true).start()
            p.inputStream.readAllBytes()
            p.waitFor(4, TimeUnit.SECONDS) && p.exitValue() == 0
        }.getOrDefault(false)
        if (directOk) {
            if (tool == "ffprobe") cachedFfprobeBin = tool else cachedFfmpegBin = tool
            return tool
        }

        val localAppData = System.getenv("LOCALAPPDATA")?.takeIf { it.isNotBlank() }
        if (localAppData != null) {
            val exeName = "$tool.exe"
            val candidates = mutableListOf<Path>()
            candidates.add(Path.of(localAppData, "Microsoft", "WinGet", "Links", exeName))
            val wingetPkgs = Path.of(localAppData, "Microsoft", "WinGet", "Packages")
            if (Files.isDirectory(wingetPkgs)) {
                runCatching {
                    Files.list(wingetPkgs).use { pkgStream ->
                        pkgStream.filter { it.fileName.toString().contains("FFmpeg", ignoreCase = true) }.forEach { pkgDir ->
                            Files.walk(pkgDir, 4).use { walk ->
                                walk.filter { Files.isRegularFile(it) && it.fileName.toString().equals(exeName, ignoreCase = true) }
                                    .forEach { candidates.add(it) }
                            }
                        }
                    }
                }
            }
            val found = candidates.firstOrNull { Files.isRegularFile(it) }?.toAbsolutePath()?.toString()
            if (found != null) {
                if (tool == "ffprobe") cachedFfprobeBin = found else cachedFfmpegBin = found
                return found
            }
        }
        return tool
    }

    fun detectFfmpeg(): BinaryStatus = try {
        val out = runProcessOutput(listOf(resolveFfmpegTool("ffmpeg"), "-version"), 8)
        BinaryStatus(true, out.lineSequence().firstOrNull()?.trim() ?: "ffmpeg")
    } catch (_: Exception) {
        BinaryStatus(false, "")
    }

    fun detectRealesrganBinary(): String? {
        val candidates = buildList {
            if (properties.realesrganBin.isNotBlank()) add(properties.realesrganBin.trim())
            add(Path.of("bin/realesrgan/realesrgan-ncnn-vulkan.exe").toAbsolutePath().toString())
            add(Path.of("bin/realesrgan/realesrgan-ncnn-vulkan").toAbsolutePath().toString())
            add(Path.of("../../bin/realesrgan/realesrgan-ncnn-vulkan.exe").toAbsolutePath().normalize().toString())
            add(Path.of("../../bin/realesrgan/realesrgan-ncnn-vulkan").toAbsolutePath().normalize().toString())
            add("realesrgan-ncnn-vulkan.exe")
            add("realesrgan-ncnn-vulkan")
            add("realesrgan")
        }
        return candidates.firstOrNull { candidate ->
            val isPath = candidate.contains("/") || candidate.contains("\\")
            (!isPath || Files.exists(Path.of(candidate))) && canInvokeHelp(candidate)
        }
    }

    fun probeVideo(file: Path): VideoProbe {
        val jsonOut = runProcessOutput(
            listOf(resolveFfmpegTool("ffprobe"), "-v", "error", "-show_format", "-show_streams", "-of", "json", file.toString()),
            20,
        )
        val root = JsonUtils.mapper.readTree(jsonOut)
        var width = 0
        var height = 0
        var fps = 0.0
        var streamDuration = 0.0
        var hasAudio = false

        val streams = root.path("streams")
        if (streams.isArray) {
            for (s in streams) {
                when (s.path("codec_type").asText("")) {
                    "video" -> if (width == 0) {
                        width = s.path("width").asInt(0)
                        height = s.path("height").asInt(0)
                        fps = parseFrameRate(s.path("r_frame_rate").asText(s.path("avg_frame_rate").asText("0/1")))
                        streamDuration = s.path("duration").asDouble(0.0)
                    }
                    "audio" -> hasAudio = true
                }
            }
        }
        val duration = root.path("format").path("duration").asDouble(streamDuration)
        return VideoProbe(width, height, fps, duration, hasAudio)
    }

    fun extractTailFrame(inputVideo: Path, outputPng: Path) {
        check(detectFfmpeg().available) { "未找到 ffmpeg，无法抽取尾帧" }
        outputPng.parent?.let { Files.createDirectories(it) }
        runFfmpeg(listOf("-y", "-i", inputVideo.toString(), "-update", "1", outputPng.toString()))
        check(Files.exists(outputPng) && Files.size(outputPng) >= 32) { "ffmpeg 未生成有效的尾帧图片" }
    }

    fun renderDelivery(
        input: Path,
        output: Path,
        width: Int,
        height: Int,
        targetFps: Int,
        scale: Boolean,
        interpolate: Boolean,
    ): List<Degradation> {
        check(detectFfmpeg().available) { "未找到 ffmpeg，无法执行缩放或插帧" }
        output.parent?.let { Files.createDirectories(it) }
        val degradations = mutableListOf<Degradation>()
        val tempFiles = mutableListOf<Path>()
        var current = input

        try {
            if (scale) {
                if (detectRealesrganBinary() == null) {
                    degradations += Degradation("realesrgan_missing", "upscale", "未安装 realesrgan-ncnn-vulkan，已用 ffmpeg 缩放到交付规格")
                } else {
                    degradations += Degradation("realesrgan_fallback", "upscale", "已使用 ffmpeg 高清对齐至目标分辨率")
                }
                val fitted = output.parent.resolve(".fit-${output.fileName}").also { tempFiles.add(it) }
                val probe = probeVideo(current)
                val args = mutableListOf(
                    "-y", "-i", current.toString(),
                    "-vf", buildFitFilter(width, height),
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "18",
                )
                appendAudioCodec(args, probe.hasAudio)
                args += fitted.toString()
                runFfmpeg(args)
                current = fitted
            }

            if (interpolate) {
                val probe = probeVideo(current)
                if (abs(probe.fps - targetFps) < 0.25) {
                    degradations += Degradation("fps_already", "interpolate", "源帧率已接近 $targetFps fps，无需重复插帧")
                    copyIfDifferent(current, output)
                } else {
                    val args = mutableListOf(
                        "-y", "-i", current.toString(),
                        "-vf", "minterpolate=fps=$targetFps:mi_mode=blend",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "18",
                    )
                    appendAudioCodec(args, probe.hasAudio)
                    args += output.toString()
                    runFfmpeg(args)
                }
            } else {
                copyIfDifferent(current, output)
            }
            return degradations
        } finally {
            tempFiles.forEach { runCatching { Files.deleteIfExists(it) } }
        }
    }

    fun renderKenBurnsClip(
        imagePath: Path,
        output: Path,
        width: Int,
        height: Int,
        fps: Int,
        durationSec: Double,
        move: String?,
    ) {
        check(detectFfmpeg().available) { "未找到 ffmpeg，无法执行 2.5D 静态运镜渲染" }
        check(Files.exists(imagePath)) { "首帧定妆图文件不存在" }
        output.parent?.let { Files.createDirectories(it) }

        val safeFps = (if (fps > 0) fps else 30).coerceIn(10, 60)
        val safeDuration = (if (durationSec > 0) durationSec else 5.0).coerceIn(1.0, 60.0)
        val totalFrames = (safeDuration * safeFps).roundToInt().coerceAtLeast(1)
        val preW = (width * 1.25).roundToInt()
        val preH = (height * 1.25).roundToInt()

        var zoomExpr = "1+0.12*on/$totalFrames"
        var xExpr = "iw/2-(iw/zoom/2)"
        var yExpr = "ih/2-(ih/zoom/2)"

        when (move ?: "push") {
            "pull" -> zoomExpr = "1.14-0.12*on/$totalFrames"
            "pan_left", "truck_left" -> {
                zoomExpr = "1.12"
                xExpr = "(iw-iw/zoom)*(1-on/$totalFrames)"
            }
            "pan_right", "truck_right" -> {
                zoomExpr = "1.12"
                xExpr = "(iw-iw/zoom)*(on/$totalFrames)"
            }
            "tilt_up" -> {
                zoomExpr = "1.12"
                yExpr = "(ih-ih/zoom)*(1-on/$totalFrames)"
            }
            "tilt_down" -> {
                zoomExpr = "1.12"
                yExpr = "(ih-ih/zoom)*(on/$totalFrames)"
            }
            "static" -> zoomExpr = "1.0"
        }

        val filter = "scale=$preW:$preH:force_original_aspect_ratio=increase,crop=$preW:$preH," +
            "zoompan=z='$zoomExpr':x='$xExpr':y='$yExpr':d=$totalFrames:s=${width}x$height:fps=$safeFps,setsar=1"

        runFfmpeg(
            listOf(
                "-y", "-loop", "1", "-i", imagePath.toString(),
                "-vf", filter,
                "-t", safeDuration.toString(),
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "18", "-an",
                output.toString(),
            ),
        )
    }

    fun renderTimelineMaster(
        videos: List<VideoClipInput>,
        audios: List<AudioClipInput>,
        output: Path,
        width: Int,
        height: Int,
        fps: Int,
    ) {
        check(detectFfmpeg().available) { "未找到 ffmpeg，无法合成母版" }
        check(videos.isNotEmpty()) { "没有可合成的成片" }
        output.parent?.let { Files.createDirectories(it) }

        val probes = videos.map { probeVideo(it.path) }
        val anyVideoHasAudio = probes.any { it.hasAudio }
        val activeAudios = audios.filter { !it.muted && (it.volume == null || it.volume > 0.0) }

        val args = mutableListOf("-y")
        for (clip in videos) {
            val start = clip.trimStartSec ?: 0.0
            if (start > 0.0) args += listOf("-ss", start.toString())
            if (clip.trimEndSec != null && clip.trimEndSec > start) args += listOf("-to", clip.trimEndSec.toString())
            args += listOf("-i", clip.path.toString())
        }
        for (audio in activeAudios) {
            args += listOf("-i", audio.path.toString())
        }

        val filters = mutableListOf<String>()
        videos.indices.forEach { i ->
            filters += "[$i:v]${buildFitFilter(width, height)},fps=$fps,setpts=PTS-STARTPTS[v$i]"
        }

        if (anyVideoHasAudio) {
            val concatIn = StringBuilder()
            videos.indices.forEach { i ->
                val p = probes[i]
                val clip = videos[i]
                if (p.hasAudio) {
                    filters += "[$i:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[va$i]"
                } else {
                    val start = (clip.trimStartSec ?: 0.0).coerceAtLeast(0.0)
                    val end = if (clip.trimEndSec != null && clip.trimEndSec > start) {
                        if (p.duration > 0) minOf(clip.trimEndSec, p.duration) else clip.trimEndSec
                    } else {
                        p.duration
                    }
                    val dur = String.format(Locale.ROOT, "%.3f", (end - start).coerceAtLeast(0.05))
                    filters += "anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=$dur,asetpts=PTS-STARTPTS[va$i]"
                }
                concatIn.append("[v$i][va$i]")
            }
            filters += "${concatIn}concat=n=${videos.size}:v=1:a=1[vout][vaout]"
        } else {
            val concatIn = videos.indices.joinToString("") { "[v$it]" }
            filters += "${concatIn}concat=n=${videos.size}:v=1:a=0[vout]"
        }

        val mixInputs = mutableListOf<String>()
        if (anyVideoHasAudio) mixInputs += "[vaout]"
        activeAudios.forEachIndexed { i, a ->
            val idx = videos.size + i
            val delayMs = ((a.startSec ?: 0.0) * 1000.0).roundToLong().coerceAtLeast(0L)
            val vol = (a.volume ?: 1.0).coerceIn(0.0, 2.0)
            val chain = mutableListOf("aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo")
            if (delayMs > 0) chain += "adelay=$delayMs|$delayMs"
            if (abs(vol - 1.0) > 0.01) chain += String.format(Locale.ROOT, "volume=%.2f", vol)
            filters += "[$idx:a]${chain.joinToString(",")}[a$i]"
            mixInputs += "[a$i]"
        }

        if (mixInputs.size == 1) {
            filters += "${mixInputs[0]}anull[aout]"
        } else if (mixInputs.size > 1) {
            filters += "${mixInputs.joinToString("")}amix=inputs=${mixInputs.size}:duration=longest:dropout_transition=0:normalize=0[aout]"
        }

        args += listOf("-filter_complex", filters.joinToString(";"), "-map", "[vout]")
        if (mixInputs.isNotEmpty()) {
            args += listOf("-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-shortest")
        } else {
            args += "-an"
        }
        args += listOf("-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "18", output.toString())
        runFfmpeg(args)
    }

    private fun buildFitFilter(width: Int, height: Int): String =
        "scale=$width:$height:force_original_aspect_ratio=decrease,pad=$width:$height:(ow-iw)/2:(oh-ih)/2,setsar=1"

    private fun appendAudioCodec(args: MutableList<String>, hasAudio: Boolean) {
        if (hasAudio) args += listOf("-c:a", "aac", "-b:a", "128k") else args += "-an"
    }

    private fun parseFrameRate(rate: String?): Double {
        if (rate.isNullOrBlank()) return 0.0
        val parts = rate.split("/")
        return if (parts.size == 2) {
            val num = parts[0].toDoubleOrNull() ?: 0.0
            val den = parts[1].toDoubleOrNull() ?: 0.0
            if (den != 0.0) num / den else 0.0
        } else {
            rate.toDoubleOrNull() ?: 0.0
        }
    }

    private fun runFfmpeg(args: List<String>) {
        runProcessOutput(listOf(resolveFfmpegTool("ffmpeg"), "-hide_banner", "-loglevel", "error") + args, 600)
    }

    private fun canInvokeHelp(binary: String): Boolean = try {
        val p = ProcessBuilder(binary, "-h").redirectErrorStream(true).start()
        p.inputStream.readAllBytes()
        p.waitFor(4, TimeUnit.SECONDS)
    } catch (_: Exception) {
        false
    }

    private fun runProcessOutput(cmd: List<String>, timeoutSeconds: Long): String {
        val process = try {
            ProcessBuilder(cmd).redirectErrorStream(true).start()
        } catch (ex: Exception) {
            throw IllegalStateException("未找到 ${cmd.first()}", ex)
        }
        val bytes = process.inputStream.readAllBytes()
        if (!process.waitFor(timeoutSeconds, TimeUnit.SECONDS)) {
            process.destroyForcibly()
            throw IllegalStateException("${cmd.first()} 执行超时")
        }
        val out = String(bytes, StandardCharsets.UTF_8)
        if (process.exitValue() != 0) {
            throw IllegalStateException(out.trim().ifEmpty { "${cmd.first()} 执行失败" })
        }
        return out
    }

    private fun copyIfDifferent(src: Path, dst: Path) {
        if (src.toAbsolutePath().normalize() != dst.toAbsolutePath().normalize()) {
            Files.copy(src, dst, StandardCopyOption.REPLACE_EXISTING)
        }
    }
}
