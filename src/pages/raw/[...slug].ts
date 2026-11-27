import type { APIRoute, GetStaticPaths } from "astro";
import { getRawPages, type PageEntry } from "../../lib/pages";
import { rawResponse } from "../../lib/output/raw";
import { pageRawName } from "../../lib/site";

export const getStaticPaths = (async () => {
  const pages = await getRawPages();

  return pages.map((entry) => ({
    params: { slug: pageRawName(entry) },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

/** `/raw/<slug>.<ext>`。`/<slug>/index.<ext>` と同じ内容のフラットな別名。 */
export const GET: APIRoute<{ entry: PageEntry }> = ({ props }) => rawResponse(props.entry);
