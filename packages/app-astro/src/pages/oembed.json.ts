import type { APIRoute } from "astro";
import { siteOembed } from "@saqula/app-core";
import { json } from "../lib/http/response";
import { siteInfo } from "../lib/site";

export const GET: APIRoute = () => json(siteOembed(siteInfo));
