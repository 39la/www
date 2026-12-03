import { feedEndpoint, renderJsonFeed } from "../lib/output/feed";

export const GET = feedEndpoint("json", renderJsonFeed);
