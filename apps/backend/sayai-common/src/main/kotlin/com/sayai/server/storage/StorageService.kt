package com.sayai.server.storage

import java.nio.file.Path

interface StorageService {
    val rootDir: Path
    fun relFrom(absPath: Path): String
    fun absFrom(relPath: String?): Path?
    fun resolveInside(relPath: String?): Path?
    fun writeBytes(relPath: String, data: ByteArray): String
    fun exists(relPath: String): Boolean
    fun size(relPath: String): Long
    fun remove(relPath: String?)
    fun publicUrl(publicBase: String, absPath: Path): String
}
