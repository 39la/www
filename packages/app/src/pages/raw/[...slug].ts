import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { APIRoute, GetStaticPaths } from "astro";
import { getPublishedPages, pageInfo, type PageEntry } from "../../lib/content/pages";
import { rawResponse } from "../../lib/output/raw";
import { getOutDir } from "../../lib/site/config";

const BATCH_CONCURRENCY = 8;

async function writeRawFiles(pages: readonly PageEntry[], outDir: string): Promise<void> {
  const jobs = pages.map((entry) => ({
    entry,
    file: path.join(outDir, "raw", pageInfo(entry).rawName),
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
    params: { slug: pageInfo(entry).rawName },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

/** `/raw/<slug>.<ext>`。`/<slug>/index.<ext>` と同じ内容のフラットな別名。 */
export const GET: APIRoute<{ entry: PageEntry }> = ({ props }) => rawResponse(props.entry);
