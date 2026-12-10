import type { CollectionEntry } from "astro:content";
import type { Page } from "@saqula/app-core";
import type { Visibility } from "@saqula/visibility";
import type { PageDates } from "@saqula/app-core";

export type MarkdownPageEntry = CollectionEntry<"pages">;
export type CosensePageEntry = CollectionEntry<"cosense">;
export type LinkPageEntry = CollectionEntry<"links">;
export type ContentPageEntry = MarkdownPageEntry | CosensePageEntry;
export type PageEntry = ContentPageEntry | LinkPageEntry;

function isPage(value: unknown): value is Page {
  return (
    typeof value === "object" &&
    value !== null &&
    "path" in value &&
    "title" in value &&
    "body" in value
  );
}

export function pageOf(entry: PageEntry): Page {
  const page: unknown = entry.data.page;
  if (!isPage(page)) throw new Error("ページのデータが壊れています");
  return page;
}

export function isCosensePage(entry: PageEntry): entry is CosensePageEntry {
  return entry.collection === "cosense";
}

export function isLinkPage(entry: PageEntry): entry is LinkPageEntry {
  return entry.collection === "links";
}

export function entryPath(entry: PageEntry): string {
  return pageOf(entry).filePath;
}

export interface PageInfo {
  entry: PageEntry;
  page: Page;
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
  visibleBody: string;
  format: Page["format"];
  extension: string;
  sourcePath: string;
  sourceUrl: string;
  rawName: string;
  target: string | undefined;
  sources: string[];
  dates: PageDates;
}

const cache = new WeakMap<PageEntry, PageInfo>();

export function pageInfo(entry: PageEntry): PageInfo {
  const cached = cache.get(entry);
  if (cached) return cached;

  const page = pageOf(entry);
  const info: PageInfo = {
    entry,
    page,
    title: page.title,
    titleFromBody: page.titleFromBody,
    path: page.path,
    url: page.url,
    slug: page.slug,
    routeSlug: page.slug,
    source: page.source,
    section: page.section || "pages",
    visibility: page.visibility,
    summary: page.summary ?? "",
    thumbnail: page.thumbnail,
    visibleBody: page.body,
    format: page.format,
    extension: page.extension,
    sourcePath: `${page.path}index.${page.extension}`,
    sourceUrl: page.sourceUrl,
    rawName: `${page.slug}.${page.extension}`,
    target: page.target,
    sources: Array.isArray(page.data.sources)
      ? page.data.sources.filter((value): value is string => typeof value === "string")
      : [],
    dates: { created: page.created, updated: page.updated },
  };

  cache.set(entry, info);
  return info;
}

export interface PageView {
  entry: PageEntry;
  path: string;
  url: string;
  title: string;
  section: string;
  extension: string;
  sourcePath: string;
  sourceUrl: string;
  rawName: string;
  summary: string;
  thumbnail: string | undefined;
  visibility: Visibility;
}

export function pageViewModel(entry: PageEntry): PageView {
  const info = pageInfo(entry);

  return {
    entry,
    path: info.path,
    url: info.url,
    title: info.title,
    section: info.section,
    extension: info.extension,
    sourcePath: info.sourcePath,
    sourceUrl: info.sourceUrl,
    rawName: info.rawName,
    summary: info.summary,
    thumbnail: info.thumbnail,
    visibility: info.visibility,
  };
}
