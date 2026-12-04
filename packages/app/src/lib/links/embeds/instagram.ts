import type { EmbedDefinition, EmbedTarget } from "./types";
import { fetchJson } from "../network";
import { pathSegments } from "./shared";

export const instagram: EmbedDefinition = {
  name: "instagram",
  hosts: ["instagram.com"],
  allow: "encrypted-media; fullscreen; picture-in-picture",
  resolve(url) {
    const src = instagramSrc(url);
    return src ? { src, title: "Instagram の投稿", height: "600" } : null;
  },
  async resolveAsync(url) {
    const src = instagramSrc(url);
    if (!src) return null;

    const endpoint = new URL("https://www.instagram.com/api/v1/oembed/");
    endpoint.searchParams.set("url", url.href);
    const data = await fetchJson<{ thumbnail_width?: number; thumbnail_height?: number }>(endpoint);

    const thumbWidth = Number(data?.thumbnail_width);
    const thumbHeight = Number(data?.thumbnail_height);
    if (!(thumbWidth > 0 && thumbHeight > 0)) return null;

    const width = 658;
    const total = Math.round(width * (thumbHeight / thumbWidth) + 260);

    return { src, title: "Instagram の投稿", ratio: `${width} / ${total}` };
  },
};

function instagramSrc(url: URL): string | null {
  const [kind, code] = pathSegments(url);
  if (!kind || !code || (kind !== "p" && kind !== "reel" && kind !== "tv")) return null;

  return `https://www.instagram.com/${kind}/${encodeURIComponent(code)}/embed/captioned/`;
}
