import { decodeHtmlEntities } from "../fetch";
import { resolveWebUrl } from "@saqula/content";
import type { EmbedDefinition, EmbedInfo, EmbedTarget } from "./types";

export function hostOf(url: URL): string {
  return url.hostname.replace(/^www\./, "");
}

export function pathSegments(url: URL): string[] {
  return url.pathname.split("/").filter(Boolean).map(decodeSegment);
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function trustedEmbedSrc(
  value: string,
  base: string | URL,
  rules: { host: string; pathPrefix: string; https: "require" | "force" },
): string | null {
  const url = resolveWebUrl(decodeHtmlEntities(value), base);
  if (!url) return null;
  if (rules.https === "require" && url.protocol !== "https:") return null;
  if (rules.https === "force") url.protocol = "https:";
  if (url.hostname !== rules.host) return null;
  if (!url.pathname.startsWith(rules.pathPrefix)) return null;
  return url.href;
}

export function providerInfo(provider: EmbedDefinition, target: EmbedTarget): EmbedInfo {
  return {
    ...target,
    provider: provider.name,
    allow: target.allow ?? provider.allow,
    allowFullscreen: target.allowFullscreen ?? provider.allowFullscreen ?? true,
  };
}
