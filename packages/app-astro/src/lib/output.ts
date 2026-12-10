import { readFile } from "node:fs/promises";
import type { APIRoute } from "astro";
import { stringify as stringifyYaml } from "yaml";
import { feedContentType, renderFeeds, rawContentType, type FeedKind } from "@saqula/app-core";
import { splitFrontmatter } from "@saqula/content";
import { getPublishedPages, pageInfo, pageOf, pageRedactedBody, type PageEntry } from "./pages";
import { respond } from "./http/response";
import { siteInfo, SITE_LANGUAGE } from "./site";

export function feedEndpoint(kind: FeedKind): APIRoute {
  return async () => {
    const pages = (await getPublishedPages()).map(pageOf);
    const feeds = renderFeeds(pages, siteInfo);

    return respond(feeds[kind], {
      headers: { "Content-Type": feedContentType(kind) },
    });
  };
}

export async function rawResponse(entry: PageEntry): Promise<Response> {
  const info = pageInfo(entry);
  const original = entry.filePath ? await readFile(entry.filePath, "utf8") : (entry.body ?? "");
  const redacted = pageRedactedBody(entry);
  const output =
    redacted.removed > 0 ? `${redactedHeader(original, entry.filePath)}${redacted.body}` : original;

  return respond(output, {
    headers: {
      "Content-Type": rawContentType(info.page),
      "Content-Language": SITE_LANGUAGE,
      Link: `<${info.url}>; rel="canonical"`,
      ...(redacted.removed > 0 ? { "X-Content-Redacted": "true" } : {}),
    },
  });
}

function redactedHeader(original: string, filePath: string | undefined): string {
  const { data } = splitFrontmatter(original, filePath ?? "(raw)");
  const { visibility: _visibility, ...rest } = data;

  if (Object.keys(rest).length === 0) return "";

  return `---\n${stringifyYaml(rest).trimEnd()}\n---\n`;
}
