import type { APIRoute, GetStaticPaths } from "astro";
import { getPublishedPages, pageInfo, type PageEntry } from "../lib/content/pages";
import { rawResponse } from "../lib/output/raw";

export const getStaticPaths = (async () => {
  const pages = await getPublishedPages();

  return pages.map((entry) => ({
    params: { source: pageInfo(entry).sourcePath.replace(/^\//, "") },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

/** `/<slug>/index.<ext>` の生データ。 */
export const GET: APIRoute<{ entry: PageEntry }> = ({ props }) => rawResponse(props.entry);
