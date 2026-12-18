import { getCollection } from "astro:content";
import type { CollectionEntry } from "astro:content";
import { splitFrontmatter } from "@saqula/content";
import { collectCosenseUrlBlocks } from "@saqula/cosense";
import {
  buildRelatedGraph,
  comparePagesByCreated,
  comparePagesByTitle,
  comparePagesByUpdated,
  createCatalog,
  isReservedPage,
  pageDetails,
  relatedFor,
  type Page,
  type PageDetails,
  type PageGraph,
} from "@saqula/app-core";
import type { Visibility } from "@saqula/visibility";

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

export interface PageInfo extends PageDetails {
  entry: PageEntry;
  page: Page;
}

const infoCache = new WeakMap<PageEntry, PageInfo>();

export function pageInfo(entry: PageEntry): PageInfo {
  const cached = infoCache.get(entry);
  if (cached) return cached;

  const page = pageOf(entry);
  const info: PageInfo = { entry, page, ...pageDetails(page) };
  infoCache.set(entry, info);
  return info;
}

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
      (entry) => !isReservedPage(pageOf(entry)) && keep(pageInfo(entry).visibility, pageOf(entry)),
    ),
  );
}

function isPublished(visibility: Visibility): boolean {
  return visibility.build;
}

function isListed(visibility: Visibility): boolean {
  return visibility.build && !visibility.unlisted;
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
  const page = pageInfo(entry).page;
  return { body: splitFrontmatter(page.source, page.path).body, removed: page.redactedLines };
}

export function sortPagesByTitle(pages: PageEntry[]): PageEntry[] {
  return [...pages].sort((a, b) => comparePagesByTitle(pageOf(a), pageOf(b)));
}

export function sortPagesByUpdated(pages: PageEntry[]): PageEntry[] {
  return [...pages].sort((a, b) => comparePagesByUpdated(pageOf(a), pageOf(b)));
}

export function sortPagesByCreated(pages: PageEntry[]): PageEntry[] {
  return [...pages].sort((a, b) => comparePagesByCreated(pageOf(a), pageOf(b)));
}

export interface TwoHopGroup {
  hub: PageEntry;
  entries: readonly PageEntry[];
}

export interface RelatedLinks {
  outgoing: readonly PageEntry[];
  incoming: readonly PageEntry[];
  twoHop: TwoHopGroup[];
}

let graphCache: { pages: PageEntry[]; graph: PageGraph<Page> } | undefined;

async function getLinkGraph(entries: PageEntry[]): Promise<PageGraph<Page>> {
  if (graphCache?.pages === entries) return graphCache.graph;

  const graph = buildRelatedGraph(entries.map((entry) => pageInfo(entry).page));
  graphCache = { pages: entries, graph };
  return graph;
}

export async function getRelatedLinks(entry: PageEntry): Promise<RelatedLinks> {
  const pages = await getPages();
  const graph = await getLinkGraph(pages);
  const related = relatedFor(pageInfo(entry).page, graph);

  return {
    outgoing: related.outgoing.map(entryFor),
    incoming: related.incoming.map(entryFor),
    twoHop: related.twoHop.map((group) => ({
      hub: entryFor(group.hub),
      entries: group.entries.map(entryFor),
    })),
  };
}
