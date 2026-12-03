import type { APIRoute, GetStaticPaths } from "astro";
import { getContentPages, pageInfo, type PageEntry } from "../../lib/content/pages";
import { oembedResponse } from "../../lib/output/oembed";
import { pageOembed } from "../../lib/output/oembed-page";

export const getStaticPaths = (async () => {
  const pages = await getContentPages();

  return pages.map((entry) => ({
    params: { slug: pageInfo(entry).path.replace(/^\/+|\/+$/g, "") },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

/** `/oembed/<slug>.json`。Discord の oEmbed discovery 用。 */
export const GET: APIRoute<{ entry: PageEntry }> = ({ props }) =>
  oembedResponse(pageOembed(props.entry));
