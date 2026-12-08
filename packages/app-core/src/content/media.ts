import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { resolveMedia, type ResolvedImage } from "@saqula/app-media";
import { MEDIA_ROOT } from "@saqula/app-media";

export function createLocalizeImage(contentSourceDirs: () => string[]) {
  const sourceCache = new Map<string, string | null>();

  function ingestContentMedia(name: string): void {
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

  function contentMediaSource(name: string): string | undefined {
    const key = name.slice(0, name.lastIndexOf("."));
    const cached = sourceCache.get(key);
    if (cached !== undefined) return cached ?? undefined;

    for (const dir of contentSourceDirs()) {
      try {
        const raw = readFileSync(path.join(dir, "_media", `${key}.json`), "utf8");
        const parsed: unknown = JSON.parse(raw);
        const source =
          isRecord(parsed) && typeof parsed.source === "string" ? parsed.source : undefined;
        sourceCache.set(key, source ?? null);
        return source;
      } catch {
        continue;
      }
    }

    sourceCache.set(key, null);
    return undefined;
  }

  return async function localizeImage(src: string): Promise<ResolvedImage | null> {
    if (!src.startsWith("/media/")) return { src };

    const name = path.basename(src);
    ingestContentMedia(name);
    return resolveMedia(src, contentMediaSource(name));
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
