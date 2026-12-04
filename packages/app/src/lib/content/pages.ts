import { getCollection } from "astro:content";
import { contentFormats } from "../site/config";
import { redactFragmentBody } from "@saqula/content/fragments";
import type { Visibility } from "@saqula/content";
import type { PreviewMode } from "../dev/preview/contract";
import { previewMode } from "../dev/preview/state";
import { isIndexable, isListed, isPublished } from "../site/visibility";
import type { PageCatalog } from "@saqula/content/catalog";
import { createPageCatalog, resolvePageSet } from "./catalog-build";
import { writeCatalogManifest } from "./catalog-manifest";
import { dateTime, pageDates } from "@saqula/content/dates";
import {
  isCosensePage,
  pageDateSource,
  pageInfo,
  type LinkPageEntry,
  type PageEntry,
} from "./page-info";
import { collectCosenseUrlBlocks } from "@saqula/content/cosense";
import { extractMarkdownLinks } from "../links/extract";
import { contentVersion } from "./loader";
import { assertLinkTargets, assertNoRawHtmlLinks } from "./validations";

export type { ContentPageEntry, LinkPageEntry, PageEntry } from "./page-info";
export {
  entryPath,
  isCosensePage,
  isLinkPage,
  pageDateSource,
  pageInfo,
  pageViewModel,
} from "./page-info";

interface ContentSet {
  pages: PageEntry[];
  catalog: PageCatalog<PageEntry>;
}

interface Snapshot {
  version: number;
  mode: PreviewMode;
  content: Promise<ContentSet>;
}

let snapshot: Snapshot | undefined;

function currentSnapshot(): Snapshot {
  const version = contentVersion();
  const mode = previewMode();
  if (snapshot?.version !== version || snapshot.mode !== mode) {
    snapshot = { version, mode, content: loadContent() };
  }
  return snapshot;
}

/** 読み込まれているページをすべて取得する。 */
export async function getPages(): Promise<PageEntry[]> {
  return (await currentSnapshot().content).pages;
}

/** 現在のページ集合に対する catalog。graph と PageView が共有する。 */
export async function getPageCatalog(): Promise<PageCatalog<PageEntry>> {
  return (await currentSnapshot().content).catalog;
}

async function loadContent(): Promise<ContentSet> {
  const formats = new Set(contentFormats());
  const [pages, cosense, links] = await Promise.all([
    formats.has("markdown") ? getCollection("pages") : Promise.resolve([]),
    formats.has("cosense") ? getCollection("cosense") : Promise.resolve([]),
    formats.has("link") ? getCollection("links") : Promise.resolve([]),
  ]);

  const kept = resolvePageSet([...pages, ...cosense, ...links]);
  const catalog = createPageCatalog(kept);
  assertLinkTargets(kept, catalog);
  assertNoRawHtmlLinks(kept);

  try {
    await writeCatalogManifest(catalog);
  } catch (error) {
    console.warn("[content] catalog.json を書けませんでした", error);
  }

  return { pages: kept, catalog };
}

async function filterPages(
  keep: (entry: PageEntry, visibility: Visibility) => boolean,
): Promise<PageEntry[]> {
  const pages = await getPages();
  return pages.filter((entry) => keep(entry, pageInfo(entry).visibility));
}

/** ビルドに含めるページ。all プレビューでは build: false も含む。 */
export function getRoutablePages(): Promise<PageEntry[]> {
  return filterPages((_entry, visibility) => isPublished(visibility));
}

const urlBlockCache = new WeakMap<PageEntry, readonly string[]>();

export function pageUrlBlocks(entry: PageEntry): readonly string[] {
  const cached = urlBlockCache.get(entry);
  if (cached) return cached;

  const info = pageInfo(entry);
  const blocks = isCosensePage(entry)
    ? collectCosenseUrlBlocks(info.visibleBody)
    : extractMarkdownLinks(info.visibleBody, info.extension === "mdx" ? "mdx" : "markdown")
        .urlBlocks;
  const urls = blocks.flat();
  urlBlockCache.set(entry, urls);
  return urls;
}

/** 本文を持ち、一覧・フィード・OG の対象になるページ。`.ln` は含まない。 */
export function getPublishedPages(): Promise<PageEntry[]> {
  return filterPages(
    (entry, visibility) => isPublished(visibility) && entry.collection !== "links",
  );
}

/** トップ一覧・サイト内検索に出すページ。 */
export function getListedPages(): Promise<PageEntry[]> {
  return filterPages((entry, visibility) => isListed(visibility) && entry.collection !== "links");
}

/** sitemap に出すページ。 */
export function getIndexablePages(): Promise<PageEntry[]> {
  return filterPages(
    (entry, visibility) => isIndexable(visibility) && entry.collection !== "links",
  );
}

/** `.ln` の移動先ページ。存在は `loadContent` の時点で検証済み。 */
export async function resolveLinkTarget(entry: LinkPageEntry): Promise<PageEntry> {
  const catalog = await getPageCatalog();
  const resolution = catalog.resolve(entry.data.target, "alias");

  if (resolution.kind !== "page") {
    throw new Error(
      `.ln の移動先がありません: ${entry.filePath ?? entry.id} → ${entry.data.target}`,
    );
  }

  return resolution.page.entry;
}

/** raw 用の本文。隠れた範囲は `[redacted]` に置き換える。 */
export function pageRedactedBody(entry: PageEntry): { body: string; removed: number } {
  return redactFragmentBody(entry.body ?? "", pageInfo(entry).plan);
}

const titleCollator = new Intl.Collator("ja");

/** 名前順（日本語の照合規則、同じ名前は slug 順）。 */
export function sortPagesByTitle(pages: PageEntry[]): PageEntry[] {
  return [...pages].sort(comparePagesByTitle);
}

/** 更新日時の新しい順。日付の無いページは末尾。 */
export function sortPagesByUpdated(pages: PageEntry[]): Promise<PageEntry[]> {
  return sortPagesByDate(pages, "updated", "desc");
}

/** 作成日時の古い順。日付の無いページは末尾。 */
export function sortPagesByCreated(pages: PageEntry[]): Promise<PageEntry[]> {
  return sortPagesByDate(pages, "created", "asc");
}

function comparePagesByTitle(a: PageEntry, b: PageEntry): number {
  const left = pageInfo(a);
  const right = pageInfo(b);

  return (
    titleCollator.compare(left.title, right.title) || left.slug.localeCompare(right.slug, "ja")
  );
}

async function sortPagesByDate(
  pages: PageEntry[],
  key: "created" | "updated",
  direction: "asc" | "desc",
): Promise<PageEntry[]> {
  const dated = await Promise.all(
    pages.map(async (entry) => ({
      entry,
      time: dateTime((await pageDates(pageDateSource(entry)))[key]),
    })),
  );

  const isDated = (item: (typeof dated)[number]): item is { entry: PageEntry; time: number } =>
    item.time !== undefined;

  const sorted = dated.filter(isDated).sort((a, b) => {
    const delta = direction === "desc" ? b.time - a.time : a.time - b.time;
    return delta || comparePagesByTitle(a.entry, b.entry);
  });

  const undated = dated
    .filter((item) => !isDated(item))
    .map((item) => item.entry)
    .sort(comparePagesByTitle);

  return [...sorted.map(({ entry }) => entry), ...undated];
}
