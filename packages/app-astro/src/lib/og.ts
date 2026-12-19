import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { trimSlashes } from "@saqula/content";
import { createOg } from "@saqula/og";
import { isLinkPage, pageInfo, type PageEntry } from "./pages";
import { ogHtml, renderOgMarkup, siteOgHtml, OG_IMAGE } from "./og-render";

export { OG_IMAGE } from "./og-render";

const CACHE_ROOT = path.join(process.cwd(), ".cache", "og");

const BATCH_CONCURRENCY = 8;

export interface CachedOgImage {
  name: string;
  bytes: Uint8Array;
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

const og = createOg<string>({
  renderer: (html) => renderOgMarkup(html),
  digest: (html) => html,
  cacheDir: CACHE_ROOT,
  extension: OG_IMAGE.extension,
  validate: isWebp,
  concurrency: BATCH_CONCURRENCY,
});

export async function ensureOgImage(entry: PageEntry): Promise<CachedOgImage> {
  const image = await og.render(ogHtml(entry));
  return { name: image.fileName, bytes: image.bytes };
}

export async function ensureSiteOgImage(): Promise<CachedOgImage> {
  const image = await og.render(siteOgHtml());
  return { name: image.fileName, bytes: image.bytes };
}

export async function pruneOgCache(names: ReadonlySet<string>): Promise<void> {
  const keep = new Set(names);
  keep.add(og.fileName(siteOgHtml()));
  await og.prune(keep);
}

export async function writeOgImages(entries: readonly PageEntry[], outDir: string): Promise<void> {
  const targets = entries.filter((entry) => !isLinkPage(entry));
  if (targets.length === 0) return;

  const cacheNames = new Set<string>();
  const jobs = targets.map((entry) => {
    const html = ogHtml(entry);
    const name = og.fileName(html);
    cacheNames.add(name);

    return {
      entry,
      html,
      file: path.join(outDir, trimSlashes(pageInfo(entry).path), `og.${OG_IMAGE.extension}`),
    };
  });

  const workers = Array.from({ length: Math.min(BATCH_CONCURRENCY, jobs.length) }, async () => {
    while (true) {
      const job = jobs.shift();
      if (!job) return;

      try {
        const { bytes } = await og.render(job.html);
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
