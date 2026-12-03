import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ImageType } from "./type";

export const MEDIA_ROOT = path.join(process.cwd(), ".cache", "media");
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

export function storeMediaBytes(bytes: Uint8Array, type: ImageType): string {
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  const pathname = `/media/${hash}.${type.extension}`;
  const filePath = path.join(MEDIA_ROOT, `${hash}.${type.extension}`);

  if (!existsSync(filePath)) {
    mkdirSync(MEDIA_ROOT, { recursive: true });
    const temporary = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    writeFileSync(temporary, bytes);
    renameSync(temporary, filePath);
  }

  return pathname;
}
