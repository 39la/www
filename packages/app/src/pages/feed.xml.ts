import { feedEndpoint, renderRss } from "../lib/output/feed";

export const GET = feedEndpoint("rss", renderRss);
