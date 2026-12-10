import type { APIRoute } from "astro";
import { renderSitemap } from "@saqula/app-core";
import { getPages, pageOf } from "../lib/content/pages";
import { xml } from "../lib/http/response";
import { siteInfo } from "../lib/site";

export const GET: APIRoute = async () =>
  xml(renderSitemap((await getPages()).map(pageOf), siteInfo));
