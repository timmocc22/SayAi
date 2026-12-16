package com.sayai.server.storage

import com.sayai.server.config.SayAiProperties
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import org.springframework.stereotype.Service

@Service
class LocalFileStorageService(properties: SayAiProperties) : StorageService {

    override val rootDir: Path = Path.of(properties.dataDir).toAbsolutePath().normalize().also {
        Files.createDirectories(it)
    }

    override fun relFrom(absPath: Path): String =
        rootDir.relativize(absPath.toAbsolutePath().normalize()).toString().replace('\\', '/')

    override fun absFrom(relPath: String?): Path? {
        if (relPath.isNullOrBlank()) return null
        val candidate = Path.of(relPath)
        return if (candidate.isAbsolute) candidate.normalize() else resolveInside(relPath)
    }

    override fun resolveInside(relPath: String?): Path? {
        if (relPath.isNullOrBlank() || '\u0000' in relPath) return null
        val normalized = rootDir.resolve(relPath).normalize()
        if (!normalized.startsWith(rootDir)) return null
        val fileName = normalized.fileName?.toString()?.lowercase().orEmpty()
        val forbidden = listOf(".sqlite", ".sqlite-wal", ".sqlite-shm", ".mv.db", ".trace.db")
        if (forbidden.any { fileName.endsWith(it) }) return null
        return normalized
    }

    override fun writeBytes(relPath: String, data: ByteArray): String {
        val abs = resolveInside(relPath) ?: throw IllegalArgumentException("非法的存储路径")
        abs.parent?.let { Files.createDirectories(it) }
        Files.write(abs, data)
        return relPath
    }

    override fun exists(relPath: String): Boolean {
        val abs = resolveInside(relPath) ?: return false
        return Files.isRegularFile(abs)
    }

    override fun size(relPath: String): Long {
        val abs = resolveInside(relPath) ?: return -1L
        return if (Files.isRegularFile(abs)) Files.size(abs) else -1L
    }

    override fun remove(relPath: String?) {
        resolveInside(relPath)?.let {
            try {
                Files.deleteIfExists(it)
            } catch (_: Exception) {
            }
        }
    }

    override fun publicUrl(publicBase: String, absPath: Path): String {
        val encoded = relFrom(absPath).split("/").joinToString("/") { segment ->
            URLEncoder.encode(segment, StandardCharsets.UTF_8).replace("+", "%20")
        }
        return "${publicBase.trimEnd('/')}/files/$encoded"
    }
}
