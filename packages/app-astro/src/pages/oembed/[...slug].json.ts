import type { APIRoute, GetStaticPaths } from "astro";
import { pageOembed } from "@saqula/app-core";
import { trimSlashes } from "@saqula/content";
import { getPublishedPages, pageInfo, pageOf, type PageEntry } from "../../lib/content/pages";
import { json } from "../../lib/http/response";
import { siteInfo } from "../../lib/site";

export const getStaticPaths = (async () => {
  const pages = await getPublishedPages();

  return pages.map((entry) => ({
    params: { slug: trimSlashes(pageInfo(entry).path) },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<{ entry: PageEntry }> = ({ props }) =>
  json(pageOembed(pageOf(props.entry), siteInfo));
