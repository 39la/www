import type { APIRoute, GetStaticPaths } from "astro";
import { getPublishedPages, pageInfo, type PageEntry } from "../../lib/content/pages";
import { rawResponse } from "../../lib/output/raw";

export const getStaticPaths = (async () => {
  const pages = await getPublishedPages();

  return pages.map((entry) => ({
    params: { slug: pageInfo(entry).rawName },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

/** `/raw/<slug>.<ext>`。`/<slug>/index.<ext>` と同じ内容のフラットな別名。 */
export const GET: APIRoute<{ entry: PageEntry }> = ({ props }) => rawResponse(props.entry);
