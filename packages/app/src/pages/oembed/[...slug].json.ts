import type { APIRoute, GetStaticPaths } from "astro";
import {
  getPublishedPages,
  pageInfo,
  pageViewModel,
  type PageEntry,
} from "../../lib/content/pages";
import { trimSlashes } from "../../lib/routing/slug";
import { oembedBase, oembedResponse } from "../../lib/output/oembed";
import { pageOgPath } from "../../lib/og";
import { absoluteUrl } from "../../lib/site";

export const getStaticPaths = (async () => {
  const pages = await getPublishedPages();

  return pages.map((entry) => ({
    params: { slug: trimSlashes(pageInfo(entry).path) },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

/** `/oembed/<slug>.json`。Discord の oEmbed discovery 用。 */
export const GET: APIRoute<{ entry: PageEntry }> = ({ props }) => {
  const entry = props.entry;

  return oembedResponse({
    ...oembedBase(),
    title: pageViewModel(entry).title,
    thumbnail_url: absoluteUrl(pageOgPath(entry)),
  });
};
