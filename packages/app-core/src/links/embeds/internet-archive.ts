import type { EmbedDefinition } from "./types";
import { fetchJson } from "../fetch";
import { isRecord } from "@saqula/content";
import { pathSegments } from "./shared";

export const internetArchive: EmbedDefinition = {
  name: "internet-archive",
  hosts: ["archive.org"],
  allow: "fullscreen",
  async resolveAsync(url) {
    const segments = pathSegments(url);
    const id = segments[0] === "details" || segments[0] === "embed" ? segments[1] : undefined;
    if (!id) return null;

    const data = await fetchJson(new URL(`https://archive.org/metadata/${encodeURIComponent(id)}`));
    const metadata = isRecord(data) && isRecord(data.metadata) ? data.metadata : undefined;
    if (metadata?.mediatype !== "movies") return null;

    const start = url.searchParams.get("start");
    const suffix = start ? `?${new URLSearchParams({ start })}` : "";
    return {
      src: `https://archive.org/embed/${encodeURIComponent(id)}${suffix}`,
      title: "Internet Archive の映像",
      height: "480",
    };
  },
};
