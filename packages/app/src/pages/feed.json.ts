import type { APIRoute } from "astro";
import { feedContentType, getFeed, renderJsonFeed } from "../lib/output/feed";

export const GET: APIRoute = async () => {
  const feed = await getFeed();

  return new Response(renderJsonFeed(feed), {
    headers: { "Content-Type": feedContentType("json") },
  });
};
