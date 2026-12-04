import type { EmbedDefinition } from "./types";
import { fetchJson } from "../network";
import { pathSegments } from "./shared";

export const internetArchive: EmbedDefinition = {
  name: "internet-archive",
  hosts: ["archive.org"],
  allow: "fullscreen",
  async resolveAsync(url) {
    const segments = pathSegments(url);
    const id = segments[0] === "details" || segments[0] === "embed" ? segments[1] : undefined;
    if (!id) return null;

    const metadata = await fetchJson<{ metadata?: { mediatype?: string } }>(
      new URL(`https://archive.org/metadata/${encodeURIComponent(id)}`),
    );
    if (metadata?.metadata?.mediatype !== "movies") return null;

    const start = url.searchParams.get("start");
    const suffix = start ? `?${new URLSearchParams({ start })}` : "";
    return {
      src: `https://archive.org/embed/${encodeURIComponent(id)}${suffix}`,
      title: "Internet Archive の映像",
      height: "480",
    };
  },
};
