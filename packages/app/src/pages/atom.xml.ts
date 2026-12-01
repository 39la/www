import type { APIRoute } from "astro";
import { feedContentType, getFeed, renderAtom } from "../lib/output/feed";

export const GET: APIRoute = async () => {
  const feed = await getFeed();

  return new Response(renderAtom(feed), {
    headers: { "Content-Type": feedContentType("atom") },
  });
};
