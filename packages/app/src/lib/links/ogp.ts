import {
  decodeHtmlEntities,
  htmlText,
  isChallengeTitle,
  parseMetaTags,
  titleTag,
} from "./html-meta";
import { fetchHtml } from "./network";
import { fallbackTitle, resolveWebUrl } from "./url";

export interface ParsedMetadata {
  title: string;
  description: string;
  image: string | null;
  site: string;
}

export async function fetchCardMetadata(key: string): Promise<ParsedMetadata | null> {
  const page = await fetchHtml(key);
  return page ? parseCardMetadata(page.html, page.finalUrl) : null;
}

export function parseCardMetadata(html: string, finalUrl: string): ParsedMetadata {
  const meta = parseMetaTags(html);
  const url = resolveWebUrl(finalUrl, finalUrl);
  const host = url?.host ?? finalUrl;

  const rawTitle = htmlText(pick(meta, "og:title", "twitter:title") ?? titleTag(html));
  const candidateTitle = rawTitle && !isChallengeTitle(rawTitle) ? rawTitle : "";
  const title = /^https?:\/\//iu.test(candidateTitle)
    ? url
      ? fallbackTitle(url)
      : host
    : candidateTitle || (url ? fallbackTitle(url) : host);
  const description = limit(
    htmlText(pick(meta, "og:description", "twitter:description", "description")),
    400,
  );
  const resolvedImage = resolveImage(
    pick(
      meta,
      "og:image:secure_url",
      "og:image",
      "og:image:url",
      "twitter:image",
      "twitter:image:src",
    ),
    finalUrl,
  );
  const image = resolvedImage && resolvedImage !== finalUrl ? resolvedImage : null;
  const rawSite = htmlText(pick(meta, "og:site_name")) || host;
  const site = /^https?:\/\//iu.test(rawSite) ? host : rawSite;

  return { title: limit(title, 200), description, image, site };
}

const graphemes = new Intl.Segmenter("ja", { granularity: "grapheme" });

function limit(value: string, length: number): string {
  const segments = [...graphemes.segment(value)].map((segment) => segment.segment);
  return segments.length > length ? `${segments.slice(0, length - 1).join("")}…` : value;
}

function pick(meta: Map<string, string>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = meta.get(key);
    if (value) return value;
  }
  return undefined;
}

function resolveImage(value: string | undefined, finalUrl: string): string | null {
  if (!value) return null;
  return resolveWebUrl(decodeHtmlEntities(value), finalUrl)?.href ?? null;
}
