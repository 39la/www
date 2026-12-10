import type { APIRoute } from "astro";
import { renderFeeds } from "@saqula/app-core";
import { getPages, pageOf } from "../content/pages";
import { respond } from "../http/response";
import { siteInfo } from "../site";

export type FeedKind = "rss" | "atom" | "json";

const FEEDS = {
  rss: { file: "feed.xml", type: "application/rss+xml" },
  atom: { file: "atom.xml", type: "application/atom+xml" },
  json: { file: "feed.json", type: "application/feed+json" },
} as const satisfies Record<FeedKind, { file: string; type: string }>;

export function feedPath(kind: FeedKind): string {
  return `/${FEEDS[kind].file}`;
}

export function feedContentType(kind: FeedKind): string {
  return `${FEEDS[kind].type}; charset=utf-8`;
}

export function feedEndpoint(kind: FeedKind): APIRoute {
  return async () => {
    const pages = (await getPages()).map(pageOf);
    const feeds = renderFeeds(pages, siteInfo);

    return respond(feeds[kind], {
      headers: { "Content-Type": feedContentType(kind) },
    });
  };
}
