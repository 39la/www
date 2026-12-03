import { readFileSync, statSync, type Stats } from "node:fs";
import path from "node:path";
import { MAX_MEDIA_BYTES, storeMediaBytes } from "./cache";
import { detectImageType } from "./type";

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

  const pathname = storeImage(absolute, stat);
  cache.set(absolute, { mtimeMs: stat.mtimeMs, size: stat.size, pathname });
  return pathname;
}

function storeImage(absolute: string, stat: Stats): string | null {
  if (!stat.isFile() || stat.size === 0 || stat.size > MAX_MEDIA_BYTES) return null;

  const bytes = readFileSync(absolute);
  const type = detectImageType(bytes, null);
  return type ? storeMediaBytes(bytes, type) : null;
}
