import type { APIRoute } from "astro";
import { renderLlmsFull } from "@saqula/app-core";
import { getPublishedPages, pageOf } from "../lib/content/pages";
import { text } from "../lib/http/response";
import { siteInfo } from "../lib/site";

export const GET: APIRoute = async () =>
  text(renderLlmsFull((await getPublishedPages()).map(pageOf), siteInfo));
