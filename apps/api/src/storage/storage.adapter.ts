import fs from "node:fs";
import path from "node:path";
import { Injectable } from "@nestjs/common";
import { getConfig } from "../config.ts";

export interface StorageAdapter {
  readonly rootDir: string;
  relFrom(absPath: string): string;
  absFrom(relPath: string | null | undefined): string | null;
  resolveInside(relPath: string): string | null;
  writeBuffer(relPath: string, data: Buffer): string;
  exists(relPath: string): boolean;
  stat(relPath: string): fs.Stats | null;
  createReadStream(relPath: string, opts?: { start?: number; end?: number }): fs.ReadStream;
  remove(relPath: string): void;
  publicUrl(publicBase: string, absPath: string): string;
}

@Injectable()
export class LocalStorageAdapter implements StorageAdapter {
  readonly rootDir: string;

  constructor() {
    this.rootDir = getConfig().dataDir;
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  relFrom(absPath: string): string {
    return path.relative(this.rootDir, absPath).split(path.sep).join("/");
  }

  absFrom(relPath: string | null | undefined): string | null {
    if (!relPath) return null;
    return path.isAbsolute(relPath) ? relPath : path.join(this.rootDir, relPath);
  }

  resolveInside(relPath: string): string | null {
    if (!relPath || relPath.includes("\0")) return null;
    const base = path.resolve(this.rootDir);
    const abs = path.resolve(base, relPath);
    if (abs !== base && !abs.startsWith(base + path.sep)) return null;
    if (abs.endsWith(".sqlite") || abs.endsWith(".sqlite-wal") || abs.endsWith(".sqlite-shm")) return null;
    return abs;
  }

  writeBuffer(relPath: string, data: Buffer): string {
    const abs = this.resolveInside(relPath);
    if (!abs) throw new Error("非法的存储路径");
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, data);
    return relPath;
  }

  exists(relPath: string): boolean {
    const abs = this.resolveInside(relPath);
    return Boolean(abs && fs.existsSync(abs) && fs.statSync(abs).isFile());
  }

  stat(relPath: string): fs.Stats | null {
    const abs = this.resolveInside(relPath);
    if (!abs || !fs.existsSync(abs)) return null;
    const st = fs.statSync(abs);
    return st.isFile() ? st : null;
  }

  createReadStream(relPath: string, opts?: { start?: number; end?: number }): fs.ReadStream {
    const abs = this.resolveInside(relPath);
    if (!abs) throw new Error("文件不存在");
    return fs.createReadStream(abs, opts);
  }

  remove(relPath: string): void {
    const abs = this.resolveInside(relPath);
    if (abs) fs.rmSync(abs, { force: true });
  }

  publicUrl(publicBase: string, absPath: string): string {
    const rel = this.relFrom(absPath)
      .split("/")
      .map((part) => encodeURIComponent(part))
      .join("/");
    return `${publicBase}/files/${rel}`;
  }
}
