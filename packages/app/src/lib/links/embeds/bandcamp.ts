import type { EmbedDefinition } from "./types";
import { parseMetaTags } from "../html-meta";
import { fetchHtml } from "../network";
import { pathSegments, trustedEmbedSrc } from "./shared";

export const bandcamp: EmbedDefinition = {
  name: "bandcamp",
  hostSuffix: ".bandcamp.com",
  allow: "autoplay",
  async resolveAsync(url) {
    const segments = pathSegments(url);
    const kind = segments[0];
    if (kind !== "album" && kind !== "track") return null;
    if (!segments[1]) return null;

    const page = await fetchHtml(url, {
      retryWhen: (html) => !(html.length > 4096 && html.includes("og:video")),
      fallbackToCurl: true,
    });
    const video = page ? bandcampVideoMeta(page.html) : null;
    if (!video) return null;

    const source = trustedEmbedSrc(video.src, url, {
      host: "bandcamp.com",
      pathPrefix: "/EmbeddedPlayer/",
      https: "force",
    });
    if (!source) return null;

    return {
      src: source,
      title: kind === "album" ? "Bandcamp のアルバム" : "Bandcamp のトラック",
      height: video.height || "120",
    };
  },
};

function bandcampVideoMeta(html: string): { src: string; height?: string } | null {
  const meta = parseMetaTags(html);
  const src = meta.get("og:video");
  return src ? { src, height: meta.get("og:video:height") } : null;
}
