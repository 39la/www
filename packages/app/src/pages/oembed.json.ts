import type { APIRoute } from "astro";
import { oembedResponse, siteOembed } from "../lib/output/oembed";

export const GET: APIRoute = () => oembedResponse(siteOembed());
