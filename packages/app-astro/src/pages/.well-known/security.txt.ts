import type { APIRoute } from "astro";
import { securityTxt } from "@saqula/app-core";
import { text } from "../../lib/http/response";
import { getSite } from "../../lib/site/config";
import { siteInfo } from "../../lib/site";

export const GET: APIRoute = () => text(securityTxt(siteInfo, getSite().security));
