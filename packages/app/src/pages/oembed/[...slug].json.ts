import type { APIRoute, GetStaticPaths } from "astro";
import { getPublishedPages, pageInfo, type PageEntry } from "../../lib/content/pages";
import { trimSlashes } from "../../lib/routing/slug";
import { oembedResponse } from "../../lib/output/oembed";
import { pageOembed } from "../../lib/output/oembed-page";

export const getStaticPaths = (async () => {
  const pages = await getPublishedPages();

  return pages.map((entry) => ({
    params: { slug: trimSlashes(pageInfo(entry).path) },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

/** `/oembed/<slug>.json`。Discord の oEmbed discovery 用。 */
export const GET: APIRoute<{ entry: PageEntry }> = ({ props }) =>
  oembedResponse(pageOembed(props.entry));
