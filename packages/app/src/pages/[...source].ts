import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { APIRoute, GetStaticPaths } from "astro";
import { getPublishedPages, pageInfo, type PageEntry } from "../lib/content/pages";
import { trimSlashes } from "@saqula/content/slug";
import { rawResponse } from "../lib/output/raw";
import { getOutDir } from "../lib/site/config";

const BATCH_CONCURRENCY = 24;

async function writeRawFiles(pages: readonly PageEntry[], outDir: string): Promise<void> {
  const jobs = pages.map((entry) => ({
    entry,
    file: path.join(outDir, trimSlashes(pageInfo(entry).sourcePath)),
  }));

  const workers = Array.from({ length: Math.min(BATCH_CONCURRENCY, jobs.length) }, async () => {
    while (true) {
      const job = jobs.shift();
      if (!job) return;

      const response = await rawResponse(job.entry);
      await mkdir(path.dirname(job.file), { recursive: true });
      await writeFile(job.file, await response.text());
    }
  });

  await Promise.all(workers);
}

export const getStaticPaths = (async () => {
  const pages = await getPublishedPages();

  if (import.meta.env.PROD) {
    await writeRawFiles(pages, path.resolve(process.cwd(), getOutDir()));
    return [];
  }

  return pages.map((entry) => ({
    params: { source: trimSlashes(pageInfo(entry).sourcePath) },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

/** `/<slug>/index.<ext>` の生データ。 */
export const GET: APIRoute<{ entry: PageEntry }> = ({ props }) => rawResponse(props.entry);
