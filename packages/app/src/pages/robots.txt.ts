import type { APIRoute } from "astro";
import { text } from "../lib/http/response";
import { SITE_URL } from "../lib/site";

export const GET: APIRoute = () => {
  const body = ["User-agent: *", "Allow: /", "", `Sitemap: ${SITE_URL}/sitemap.xml`, ""].join("\n");

  return text(body);
};
