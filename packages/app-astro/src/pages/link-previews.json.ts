import type { APIRoute } from "astro";
import { linkPreviews } from "@saqula/app-core";
import { getPublishedPages, pageOf } from "../lib/pages";
import { json } from "../lib/http/response";

export const GET: APIRoute = async () => {
  const pages = await getPublishedPages();

  return json(linkPreviews(pages.map(pageOf)), { "Cache-Control": "public, max-age=3600" });
};
