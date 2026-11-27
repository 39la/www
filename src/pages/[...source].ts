import type { APIRoute, GetStaticPaths } from "astro";
import { getRawPages, type PageEntry } from "../lib/pages";
import { rawResponse } from "../lib/output/raw";
import { pageSourcePath } from "../lib/site";

export const getStaticPaths = (async () => {
  const pages = await getRawPages();

  return pages.map((entry) => ({
    params: { source: pageSourcePath(entry).replace(/^\//, "") },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

/** `/<slug>/index.<ext>`（英語は `/en/<slug>/index.<ext>`）の生データ。 */
export const GET: APIRoute<{ entry: PageEntry }> = ({ props }) => rawResponse(props.entry);
