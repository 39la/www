import { mkdir, readdir, readFile, rm, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { trimSlashes } from "@saqula/content";
import { writeFileAtomic } from "@saqula/app-core";
import { isLinkPage, pageInfo, type PageEntry } from "./pages";
import { ogHtml, ogNameForHtml, renderOgMarkup, siteOgHtml, OG_IMAGE } from "./og-render";

export { OG_IMAGE } from "./og-render";

const CACHE_ROOT = path.join(process.cwd(), ".cache", "og");
const pending = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

const BATCH_CONCURRENCY = 8;

export interface CachedOgImage {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export function ensureOgImage(entry: PageEntry): Promise<CachedOgImage> {
  const html = ogHtml(entry);
  return ensureCached(ogNameForHtml(html), html);
}

export function ensureSiteOgImage(): Promise<CachedOgImage> {
  const html = siteOgHtml();
  return ensureCached(ogNameForHtml(html), html);
}

async function ensureCached(hash: string, html: string): Promise<CachedOgImage> {
  const name = `${hash}.${OG_IMAGE.extension}`;
  const file = path.join(CACHE_ROOT, name);

  const cached = await readCached(file);
  if (cached) return { name, bytes: cached };

  let task = pending.get(file);
  if (!task) {
    task = (async () => {
      const bytes = new Uint8Array(await renderOgMarkup(html));
      await writeFileAtomic(file, bytes);
      return bytes;
    })().finally(() => pending.delete(file));
    pending.set(file, task);
  }

  return { name, bytes: await task };
}

export async function pruneOgCache(names: ReadonlySet<string>): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(CACHE_ROOT);
  } catch (error) {
    if (isErrnoException(error, "ENOENT")) return;
    throw error;
  }

  const keep = new Set(names);
  keep.add(`${ogNameForHtml(siteOgHtml())}.${OG_IMAGE.extension}`);

  await Promise.all(
    entries.map(async (entry) => {
      const target = path.join(CACHE_ROOT, entry);
      if (entry.endsWith(`.${OG_IMAGE.extension}`)) {
        return keep.has(entry) ? undefined : unlink(target).catch(() => undefined);
      }

      return rm(target, { recursive: true, force: true }).catch(() => undefined);
    }),
  );
}

export async function writeOgImages(entries: readonly PageEntry[], outDir: string): Promise<void> {
  const targets = entries.filter((entry) => !isLinkPage(entry));
  if (targets.length === 0) return;

  const cacheNames = new Set<string>();
  const jobs = targets.map((entry) => {
    const name = `${ogNameForHtml(ogHtml(entry))}.${OG_IMAGE.extension}`;
    cacheNames.add(name);

    return {
      entry,
      file: path.join(outDir, trimSlashes(pageInfo(entry).path), `og.${OG_IMAGE.extension}`),
    };
  });

  const workers = Array.from({ length: Math.min(BATCH_CONCURRENCY, jobs.length) }, async () => {
    while (true) {
      const job = jobs.shift();
      if (!job) return;

      try {
        const { bytes } = await ensureOgImage(job.entry);
        await mkdir(path.dirname(job.file), { recursive: true });
        await writeFile(job.file, bytes);
      } catch (error) {
        throw new Error(`OG画像を生成できません: ${job.entry.filePath ?? job.entry.id}`, {
          cause: error,
        });
      }
    }
  });

  await Promise.all(workers);
  await pruneOgCache(cacheNames);
}

async function readCached(file: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
  try {
    const info = await stat(file);
    if (info.size < 8) return undefined;

    const data = new Uint8Array(await readFile(file));
    return isWebp(data) ? data : undefined;
  } catch (error) {
    if (isErrnoException(error, "ENOENT")) return undefined;
    throw error;
  }
}

function isErrnoException(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function isWebp(data: Uint8Array): boolean {
  return (
    data.length >= 12 &&
    data[0] === 0x52 &&
    data[1] === 0x49 &&
    data[2] === 0x46 &&
    data[3] === 0x46 &&
    data[8] === 0x57 &&
    data[9] === 0x45 &&
    data[10] === 0x42 &&
    data[11] === 0x50
  );
}
