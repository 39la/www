import type { APIRoute } from "astro";
import { feedContentType, getFeed, renderRss } from "../lib/output/feed";

export const GET: APIRoute = async () => {
  const feed = await getFeed();

  return new Response(renderRss(feed), {
    headers: { "Content-Type": feedContentType("rss") },
  });
};
