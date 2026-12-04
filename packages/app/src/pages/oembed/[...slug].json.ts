import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { APIRoute, GetStaticPaths } from "astro";
import {
  getPublishedPages,
  pageInfo,
  pageViewModel,
  type PageEntry,
} from "../../lib/content/pages";
import { trimSlashes } from "@saqula/content/slug";
import { oembedBase, oembedResponse, type OembedResponse } from "../../lib/output/oembed";
import { pageOgPath } from "../../lib/og";
import { absoluteUrl } from "../../lib/site";
import { getOutDir } from "../../lib/site/config";

const BATCH_CONCURRENCY = 24;

function oembedBody(entry: PageEntry): OembedResponse {
  return {
    ...oembedBase(),
    title: pageViewModel(entry).title,
    thumbnail_url: absoluteUrl(pageOgPath(entry)),
  };
}

async function writeOembedFiles(pages: readonly PageEntry[], outDir: string): Promise<void> {
  const jobs = pages.map((entry) => ({
    entry,
    file: path.join(outDir, "oembed", `${trimSlashes(pageInfo(entry).path)}.json`),
  }));

  const workers = Array.from({ length: Math.min(BATCH_CONCURRENCY, jobs.length) }, async () => {
    while (true) {
      const job = jobs.shift();
      if (!job) return;

      await mkdir(path.dirname(job.file), { recursive: true });
      await writeFile(job.file, JSON.stringify(oembedBody(job.entry)));
    }
  });

  await Promise.all(workers);
}

export const getStaticPaths = (async () => {
  const pages = await getPublishedPages();

  if (import.meta.env.PROD) {
    await writeOembedFiles(pages, path.resolve(process.cwd(), getOutDir()));
    return [];
  }

  return pages.map((entry) => ({
    params: { slug: trimSlashes(pageInfo(entry).path) },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

/** `/oembed/<slug>.json`。Discord の oEmbed discovery 用。 */
export const GET: APIRoute<{ entry: PageEntry }> = ({ props }) =>
  oembedResponse(oembedBody(props.entry));
