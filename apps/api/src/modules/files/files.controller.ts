import path from "node:path";
import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { LocalStorageAdapter } from "../../storage/storage.adapter.ts";

function contentType(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".mp4") return "video/mp4";
  if (ext === ".webm") return "video/webm";
  if (ext === ".mov") return "video/quicktime";
  if (ext === ".mp3") return "audio/mpeg";
  if (ext === ".wav") return "audio/wav";
  if (ext === ".m4a") return "audio/mp4";
  if (ext === ".aac") return "audio/aac";
  return "application/octet-stream";
}

@Controller("files")
export class FilesController {
  constructor(@Inject(LocalStorageAdapter) private readonly storage: LocalStorageAdapter) {}

  @Get("*")
  serveFile(@Req() req: Request, @Res() res: Response) {
    const pathname = decodeURIComponent(req.path);
    const rel = pathname.replace(/^\/files\//, "");
    const stat = this.storage.stat(rel);
    if (!stat) {
      res.status(404).json({ error: "文件不存在" });
      return;
    }

    const type = contentType(rel);
    const range = req.headers.range;
    if (range && stat.size > 0) {
      const match = /bytes=(\d+)-(\d*)/.exec(range);
      if (!match) {
        res.status(416).set("content-range", `bytes */${stat.size}`).end();
        return;
      }
      const start = Number(match[1]);
      const end = match[2] ? Number(match[2]) : Math.min(start + 1024 * 1024 - 1, stat.size - 1);
      if (start > end || end >= stat.size) {
        res.status(416).set("content-range", `bytes */${stat.size}`).end();
        return;
      }
      res.status(206);
      res.set({
        "content-type": type,
        "content-range": `bytes ${start}-${end}/${stat.size}`,
        "accept-ranges": "bytes",
        "content-length": String(end - start + 1),
        "cache-control": "no-store",
      });
      this.storage.createReadStream(rel, { start, end }).pipe(res);
      return;
    }

    res.status(200);
    res.set({
      "content-type": type,
      "content-length": String(stat.size),
      "accept-ranges": "bytes",
      "cache-control": "no-store",
    });
    this.storage.createReadStream(rel).pipe(res);
  }
}
