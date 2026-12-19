import type { Visibility } from "@saqula/visibility";
import { dateTime, type PageDates } from "./dates";
import type { Page } from "./loader";

export interface PageDetails {
  title: string;
  titleFromBody: boolean;
  path: string;
  url: string;
  slug: string;
  routeSlug: string;
  source: string;
  section: string;
  visibility: Visibility;
  summary: string;
  thumbnail: string | undefined;
  body: string;
  format: Page["format"];
  extension: string;
  sourcePath: string;
  sourceUrl: string;
  rawName: string;
  target: string | undefined;
  sources: string[];
  dates: PageDates;
}

const detailsCache = new WeakMap<Page, PageDetails>();

export function pageDetails(page: Page): PageDetails {
  const cached = detailsCache.get(page);
  if (cached) return cached;

  const sources = Array.isArray(page.data.sources)
    ? page.data.sources.filter((value): value is string => typeof value === "string")
    : [];

  const details: PageDetails = {
    title: page.title,
    titleFromBody: page.titleFromBody,
    path: page.path,
    url: page.url,
    slug: page.slug,
    routeSlug: page.slug,
    source: page.source,
    section: page.section,
    visibility: page.visibility,
    summary: page.summary ?? "",
    thumbnail: page.thumbnail,
    body: page.body,
    format: page.format,
    extension: page.extension,
    sourcePath: `${page.path}index.${page.extension}`,
    sourceUrl: page.sourceUrl,
    rawName: `${page.slug}.${page.extension}`,
    target: page.target,
    sources,
    dates: { created: page.created, updated: page.updated },
  };

  detailsCache.set(page, details);
  return details;
}

export function pageOgPath(page: Page): string {
  return `${page.path}og.webp`;
}

export function rawContentType(page: Page): string {
  return page.extension === "csn" ? "text/plain; charset=utf-8" : "text/markdown; charset=utf-8";
}

const titleCollator = new Intl.Collator("ja");

export function comparePagesByTitle(a: Page, b: Page): number {
  return titleCollator.compare(a.title, b.title);
}

function dateComparator(
  key: "created" | "updated",
  direction: "asc" | "desc",
): (a: Page, b: Page) => number {
  return (a, b) => {
    const aTime = dateTime(a[key]);
    const bTime = dateTime(b[key]);

    if (aTime === undefined && bTime === undefined) return comparePagesByTitle(a, b);
    if (aTime === undefined) return 1;
    if (bTime === undefined) return -1;

    const delta = direction === "desc" ? bTime - aTime : aTime - bTime;
    return delta || comparePagesByTitle(a, b);
  };
}

export const comparePagesByUpdated = dateComparator("updated", "desc");

export const comparePagesByCreated = dateComparator("created", "asc");

export function sortPagesByTitle(pages: readonly Page[]): Page[] {
  return [...pages].sort(comparePagesByTitle);
}

export function sortPagesByUpdated(pages: readonly Page[]): Page[] {
  return [...pages].sort(comparePagesByUpdated);
}

export function sortPagesByCreated(pages: readonly Page[]): Page[] {
  return [...pages].sort(comparePagesByCreated);
}

export const RESERVED_OUTPUT_SEGMENTS: ReadonlySet<string> = new Set([
  "_astro",
  "_headers",
  ".well-known",
  ".vite",
  "assets",
  "atom.xml",
  "created",
  "feed.json",
  "feed.xml",
  "link-previews.json",
  "llms-full.txt",
  "llms.txt",
  "media",
  "name",
  "oembed",
  "oembed.json",
  "og.webp",
  "random",
  "raw",
  "robots.txt",
  "sitemap.xml",
  "404",
  "404.html",
]);

export function isReservedOutputPath(
  pagePath: string,
  additional: readonly string[] = [],
): boolean {
  const segment = pagePath.split("/")[1]?.toLowerCase() ?? "";
  if (RESERVED_OUTPUT_SEGMENTS.has(segment)) return true;
  return additional.some((value) => value.toLowerCase() === segment);
}

export function isReservedPage(page: Page): boolean {
  return isReservedOutputPath(page.path);
}
