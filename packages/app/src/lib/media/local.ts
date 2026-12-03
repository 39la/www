import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, type Stats } from "node:fs";
import path from "node:path";
import { contentSourceDirs } from "../site/config";
import { MAX_MEDIA_BYTES, MEDIA_ROOT, storeMediaBytes } from "./cache";
import { detectImageType } from "./type";

interface CacheEntry {
  mtimeMs: number;
  size: number;
  pathname: string | null;
}

const cache = new Map<string, CacheEntry>();
const sourceCache = new Map<string, string | null>();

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

/** content の `_media` に置いた画像を、`.cache/media` に取り込む。 */
export function ingestContentMedia(name: string): void {
  if (!/^[a-f0-9]{24}(?:-\d+q\d+)?\.[a-z0-9]+$/.test(name)) return;

  const target = path.join(MEDIA_ROOT, name);
  if (existsSync(target)) return;

  for (const dir of contentSourceDirs()) {
    const source = path.join(dir, "_media", name);
    try {
      if (!statSync(source).isFile()) continue;
      mkdirSync(MEDIA_ROOT, { recursive: true });
      copyFileSync(source, target);
      return;
    } catch {
      continue;
    }
  }
}

/** `scripts/localize-image.ts` が残した元 URL（ビューワーの「原本を開く」用）。 */
export function contentMediaSource(name: string): string | undefined {
  const key = name.slice(0, name.lastIndexOf("."));
  const cached = sourceCache.get(key);
  if (cached !== undefined) return cached ?? undefined;

  for (const dir of contentSourceDirs()) {
    try {
      const raw = readFileSync(path.join(dir, "_media", `${key}.json`), "utf8");
      const parsed = JSON.parse(raw) as { source?: unknown };
      const source = typeof parsed.source === "string" ? parsed.source : undefined;
      sourceCache.set(key, source ?? null);
      return source;
    } catch {
      continue;
    }
  }

  sourceCache.set(key, null);
  return undefined;
}
