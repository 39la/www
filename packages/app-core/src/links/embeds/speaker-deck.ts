import type { EmbedDefinition } from "./types";
import { tagAttribute } from "../fetch";
import { fetchJson } from "../fetch";
import { isRecord, stringValue } from "@saqula/content";
import { pathSegments, trustedEmbedSrc } from "./shared";

export const speakerDeck: EmbedDefinition = {
  name: "speakerdeck",
  hosts: ["speakerdeck.com"],
  allow: "fullscreen; picture-in-picture",
  async resolveAsync(url) {
    const segments = pathSegments(url);
    if (segments.length < 2) return null;
    if (segments[0] === "player" || segments[0] === "oembed.json") return null;

    const endpoint = new URL("https://speakerdeck.com/oembed.json");
    endpoint.searchParams.set("url", url.href);
    const data = await fetchJson(endpoint);
    const record = isRecord(data) ? data : undefined;
    const html = stringValue(record?.html);
    const title = stringValue(record?.title);
    const iframe = html ? /<iframe\b[^>]*>/i.exec(html)?.[0] : undefined;
    if (!iframe) return null;

    const src = tagAttribute(iframe, "src");
    const source = src
      ? trustedEmbedSrc(src, "https://speakerdeck.com", {
          host: "speakerdeck.com",
          pathPrefix: "/player/",
          https: "require",
        })
      : null;
    if (!source) return null;

    const width = Number(tagAttribute(iframe, "width"));
    const height = Number(tagAttribute(iframe, "height"));
    const sized = Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;

    return {
      src: source,
      title: title?.trim() || "Speaker Deck のスライド",
      ratio: sized ? `${width} / ${height}` : "4 / 3",
    };
  },
};
