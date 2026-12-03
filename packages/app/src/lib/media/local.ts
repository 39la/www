import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { detectImageType } from "./type";

const ROOT = path.join(process.cwd(), ".cache", "media");
const MAX_BYTES = 25 * 1024 * 1024;

interface CacheEntry {
  mtimeMs: number;
  size: number;
  pathname: string | null;
}

const cache = new Map<string, CacheEntry>();

export function ingestLocalImage(filePath: string): string | null {
  const absolute = path.resolve(filePath);

  let stat;
  try {
    stat = statSync(absolute);
  } catch {
    return null;
  }

  const cached = cache.get(absolute);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached.pathname;
  }

  if (!stat.isFile() || stat.size === 0 || stat.size > MAX_BYTES) {
    cache.set(absolute, { mtimeMs: stat.mtimeMs, size: stat.size, pathname: null });
    return null;
  }

  const bytes = readFileSync(absolute);
  const type = detectImageType(bytes, null);
  if (!type) {
    cache.set(absolute, { mtimeMs: stat.mtimeMs, size: stat.size, pathname: null });
    return null;
  }

  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  const pathname = `/media/${hash}.${type.extension}`;
  const target = path.join(ROOT, `${hash}.${type.extension}`);

  if (!existsSync(target)) {
    mkdirSync(ROOT, { recursive: true });
    writeFileSync(target, bytes);
  }

  cache.set(absolute, { mtimeMs: stat.mtimeMs, size: stat.size, pathname });
  return pathname;
}
