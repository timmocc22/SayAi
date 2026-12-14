import fs from "node:fs";
import path from "node:path";

export function relFrom(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join("/");
}

export function absFrom(root: string, rel: string | null | undefined): string | null {
  if (!rel) return null;
  return path.isAbsolute(rel) ? rel : path.join(root, rel);
}

export function resolveInside(root: string, rel: string): string | null {
  if (!rel || rel.includes("\0")) return null;
  const base = path.resolve(root);
  const abs = path.resolve(base, rel);
  if (abs !== base && !abs.startsWith(base + path.sep)) return null;
  if (abs.endsWith(".sqlite") || abs.endsWith(".sqlite-wal") || abs.endsWith(".sqlite-shm")) return null;
  return abs;
}

export function decodeDataUrl(input: string): { mime: string; data: Buffer } | null {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(input.trim());
  if (!match) return null;
  const mime = (match[1] || "application/octet-stream").toLowerCase();
  const payload = match[3] || "";
  const data = match[2] ? Buffer.from(payload, "base64") : Buffer.from(decodeURIComponent(payload), "utf8");
  if (!data.length) return null;
  return { mime, data };
}

export function extForMime(mime: string): string {
  if (mime.includes("png")) return ".png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return ".jpg";
  if (mime.includes("webp")) return ".webp";
  if (mime.includes("gif")) return ".gif";
  if (mime.includes("wav")) return ".wav";
  if (mime.includes("mpeg") || mime.includes("mp3")) return ".mp3";
  if (mime.includes("mp4") || mime.includes("m4a")) return ".m4a";
  if (mime.includes("aac")) return ".aac";
  if (mime.includes("webm")) return ".webm";
  if (mime.includes("ogg")) return ".ogg";
  return ".bin";
}

export function dataUriFromFile(file: string): string {
  const ext = path.extname(file).toLowerCase();
  const mime =
    ext === ".jpg" || ext === ".jpeg"
      ? "image/jpeg"
      : ext === ".webp"
        ? "image/webp"
        : ext === ".gif"
          ? "image/gif"
          : "image/png";
  return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
}

export function fileUrl(publicBase: string, root: string, abs: string): string {
  const rel = relFrom(root, abs)
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
  return `${publicBase}/files/${rel}`;
}
