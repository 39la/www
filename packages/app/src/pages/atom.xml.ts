import { feedEndpoint, renderAtom } from "../lib/output/feed";

export const GET = feedEndpoint("atom", renderAtom);
