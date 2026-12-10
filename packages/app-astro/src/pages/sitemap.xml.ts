import type { APIRoute } from "astro";
import { renderSitemap } from "@saqula/app-core";
import { getPublishedPages, pageOf } from "../lib/pages";
import { xml } from "../lib/http/response";
import { siteInfo } from "../lib/site";

export const GET: APIRoute = async () =>
  xml(renderSitemap((await getPublishedPages()).map(pageOf), siteInfo));
