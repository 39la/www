import { getCollection } from "astro:content";
import { collectCosenseUrlBlocks } from "@saqula/cosense";
import { createCatalog, type Page } from "@saqula/app-core";
import type { Visibility } from "@saqula/visibility";
import { isCosensePage, pageInfo, pageOf, type LinkPageEntry, type PageEntry } from "./page-info";

export type { ContentPageEntry, LinkPageEntry, PageEntry } from "./page-info";
export {
  entryPath,
  isCosensePage,
  pageOf,
  isLinkPage,
  pageInfo,
  pageViewModel,
  type PageInfo,
  type PageView,
} from "./page-info";

let snapshot: Promise<PageEntry[]> | undefined;
let entryOfPage: Map<Page, PageEntry> | undefined;

export function getPages(): Promise<PageEntry[]> {
  return (snapshot ??= loadEntries());
}

async function loadEntries(): Promise<PageEntry[]> {
  const [pages, cosense, links] = await Promise.all([
    getCollection("pages"),
    getCollection("cosense"),
    getCollection("links"),
  ]);

  const entries: PageEntry[] = [...pages, ...cosense, ...links];
  entryOfPage = new Map(entries.map((entry) => [pageOf(entry), entry]));
  return entries;
}

export function entryFor(page: Page): PageEntry {
  const entry = entryOfPage?.get(page);
  if (!entry) throw new Error(`entry が見つかりません: ${page.path}`);
  return entry;
}

const catalogProfile = { calls: 0, ms: 0 };

if (process.env.OX_PROFILE === "1") {
  process.once("exit", () => {
    console.log(
      `[profile:catalog] calls=${catalogProfile.calls} total=${catalogProfile.ms.toFixed(0)}ms`,
    );
  });
}

let catalogCache:
  | { entries: PageEntry[]; catalog: Awaited<ReturnType<typeof createCatalog>> }
  | undefined;

export async function getPageCatalog() {
  const started = performance.now();
  const entries = await getPages();
  const cached = catalogCache;
  const catalog = cached?.entries === entries ? cached.catalog : createCatalog(entries.map(pageOf));
  catalogCache = { entries, catalog };
  catalogProfile.calls += 1;
  catalogProfile.ms += performance.now() - started;
  return catalog;
}

function filterPages(keep: (visibility: Visibility, page: Page) => boolean): Promise<PageEntry[]> {
  return getPages().then((entries) =>
    entries.filter(
      (entry) => !isReserved(pageOf(entry)) && keep(pageInfo(entry).visibility, pageOf(entry)),
    ),
  );
}

function isPublished(visibility: Visibility): boolean {
  return visibility.build;
}

function isListed(visibility: Visibility): boolean {
  return visibility.build && visibility.index;
}

function isIndexable(visibility: Visibility): boolean {
  return visibility.build && !visibility.noindex;
}

const RESERVED = new Set([
  "_astro",
  "_headers",
  ".well-known",
  "404",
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
]);

function isReserved(page: Page): boolean {
  return RESERVED.has(page.slug);
}

export function getRoutablePages(): Promise<PageEntry[]> {
  return filterPages(isPublished);
}

export function getPublishedPages(): Promise<PageEntry[]> {
  return filterPages((visibility, page) => isPublished(visibility) && page.format !== "link");
}

export function getListedPages(): Promise<PageEntry[]> {
  return filterPages((visibility, page) => isListed(visibility) && page.format !== "link");
}

export function getIndexablePages(): Promise<PageEntry[]> {
  return filterPages((visibility, page) => isIndexable(visibility) && page.format !== "link");
}

const urlBlockCache = new WeakMap<PageEntry, readonly string[]>();

export function pageUrlBlocks(entry: PageEntry): readonly string[] {
  const cached = urlBlockCache.get(entry);
  if (cached) return cached;

  const page = pageOf(entry);
  const urls = isCosensePage(entry) ? collectCosenseUrlBlocks(page.body).flat() : [];
  urlBlockCache.set(entry, urls);
  return urls;
}

export async function resolveLinkTarget(entry: LinkPageEntry): Promise<PageEntry> {
  const page = pageOf(entry);
  if (!page.target) throw new Error(`.ln の移動先がありません: ${page.filePath}`);

  const catalog = await getPageCatalog();
  const resolution = catalog.resolve(page.target, "alias");
  if (resolution.kind !== "page") {
    throw new Error(`.ln の移動先がありません: ${page.filePath} → ${page.target}`);
  }

  return entryFor(resolution.page.entry);
}

export function pageRedactedBody(entry: PageEntry): { body: string; removed: number } {
  return { body: pageInfo(entry).visibleBody, removed: 0 };
}

const titleCollator = new Intl.Collator("ja");

export function sortPagesByTitle(pages: PageEntry[]): PageEntry[] {
  return [...pages].sort(comparePagesByTitle);
}

export async function sortPagesByUpdated(pages: PageEntry[]): Promise<PageEntry[]> {
  return sortPagesByDate(pages, "updated", "desc");
}

export async function sortPagesByCreated(pages: PageEntry[]): Promise<PageEntry[]> {
  return sortPagesByDate(pages, "created", "asc");
}

function comparePagesByTitle(a: PageEntry, b: PageEntry): number {
  return titleCollator.compare(pageInfo(a).title, pageInfo(b).title);
}

function timeOf(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}

function sortPagesByDate(
  pages: PageEntry[],
  key: "created" | "updated",
  direction: "asc" | "desc",
): PageEntry[] {
  const dated = pages
    .map((entry) => ({ entry, time: timeOf(pageInfo(entry).dates[key]) }))
    .filter((item): item is { entry: PageEntry; time: number } => item.time !== undefined);

  dated.sort((a, b) => {
    const delta = direction === "desc" ? b.time - a.time : a.time - b.time;
    return delta || comparePagesByTitle(a.entry, b.entry);
  });

  const undated = pages
    .filter((entry) => timeOf(pageInfo(entry).dates[key]) === undefined)
    .sort(comparePagesByTitle);

  return [...dated.map((item) => item.entry), ...undated];
}
