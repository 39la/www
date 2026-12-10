import type { APIRoute } from "astro";
import { renderRobots } from "@saqula/app-core";
import { text } from "../lib/http";
import { siteInfo } from "../lib/site";

export const GET: APIRoute = () => text(renderRobots(siteInfo));
