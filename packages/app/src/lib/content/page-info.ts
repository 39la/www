import path from "node:path";
import type { CollectionEntry } from "astro:content";
import { DEFAULT_VISIBILITY, normalizeVisibility, type Visibility } from "@saqula/content";
import { filterFragmentBody, planFragments, type FragmentPlan } from "@saqula/content/fragments";
import { cosenseSyntax } from "@saqula/content/cosense/fragments";
import { markdownSyntax } from "@saqula/content/markdown";
import { getContent, resolveContentPath } from "../site/config";
import { siteMarkers } from "../site/visibility";
import { absoluteUrl } from "../site";
import { toPosix } from "../posix";
import type { PreviewMode } from "../dev/preview/contract";
import { previewMode } from "../dev/preview/state";
import { describePage, type PageDescription } from "@saqula/content/describe-page";
import type { DateSource } from "@saqula/content/dates";
import {
  firstContentImage,
  markdownPlainText,
  safeImageUrl,
  stripBareUrls,
  truncateExcerpt,
} from "@saqula/content/summary";
import { cosensePlainText } from "@saqula/content/cosense";

type MarkdownPageEntry = CollectionEntry<"pages">;
type CosensePageEntry = CollectionEntry<"cosense">;
export type LinkPageEntry = CollectionEntry<"links">;
export type ContentPageEntry = MarkdownPageEntry | CosensePageEntry;
export type PageEntry = ContentPageEntry | LinkPageEntry;

/** Cosense 記法のページかどうか。 */
export function isCosensePage(entry: PageEntry): entry is CosensePageEntry {
  return entry.collection === "cosense";
}

/** リンクページ（`.ln`）かどうか。 */
export function isLinkPage(entry: PageEntry): entry is LinkPageEntry {
  return entry.collection === "links";
}

export function entryPath(entry: PageEntry): string {
  return entry.filePath ?? entry.id;
}

export function pageDateSource(entry: PageEntry): DateSource {
  return {
    filePath: entryPath(entry),
    created: entry.data.created,
    updated: entry.data.updated,
  };
}

/** ページ 1 つ分の派生値。計算は 1 回だけ。 */
export interface PageInfo extends PageDescription {
  entry: PageEntry;
  /** frontmatter の `section`（無ければ空）。 */
  source: string;
  /** 表示用のセクション名。空なら `pages`。 */
  section: string;
  visibility: Visibility;
  /** `/foo/index.md`。 */
  sourcePath: string;
  sourceUrl: string;
  /** `/foo/` の絶対 URL。 */
  url: string;
  /** `/raw/foo.md` のファイル名。 */
  rawName: string;
  readonly summary: string | undefined;
  readonly thumbnail: string | undefined;
  /** 区間プラン。本文を読むときだけ計算する。 */
  readonly plan: FragmentPlan;
  /** 非表示区間を除いた本文。 */
  readonly visibleBody: string;
}

export interface PageView {
  entry: PageEntry;
  path: string;
  url: string;
  title: string;
  section: string;
  extension: PageDescription["extension"];
  sourcePath: string;
  sourceUrl: string;
  rawName: string;
  readonly summary: string;
  readonly thumbnail: string | undefined;
  readonly visibility: Visibility;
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
    get summary() {
      return info.summary ?? "";
    },
    get thumbnail() {
      return info.thumbnail;
    },
    get visibility() {
      return info.visibility;
    },
  };
}

const DEFAULT_SECTION = "pages";

const ALL_VISIBLE_PLAN: FragmentPlan = {
  policies: [],
  spans: [],
  markerLines: new Set(),
  warnings: [],
};

const infoCache = new WeakMap<PageEntry, Map<PreviewMode, PageInfo>>();

/** ページの派生値をまとめて返す。同じ entry・同じモードなら 1 回だけ計算する。 */
export function pageInfo(entry: PageEntry): PageInfo {
  const mode = previewMode();
  let modes = infoCache.get(entry);
  if (!modes) {
    modes = new Map();
    infoCache.set(entry, modes);
  }

  let info = modes.get(mode);
  if (!info) {
    info = createPageInfo(entry, mode);
    modes.set(mode, info);
  }
  return info;
}

function createPageInfo(entry: PageEntry, mode: PreviewMode): PageInfo {
  const cosense = isCosensePage(entry);
  const description = describePage({
    filePath: entry.filePath ?? entry.id,
    relativePath: sourceRelativePath(entry.filePath ?? entry.id),
    body: entry.body ?? "",
    data: entry.data,
  });
  const source = entry.data.section ?? "";
  const visibility =
    mode === "all" ? DEFAULT_VISIBILITY : normalizeVisibility(entry.data.visibility);

  let plan: FragmentPlan | undefined;
  let visible: string | undefined;
  let summary: string | undefined;
  let summaryComputed = false;
  let thumbnail: string | undefined;
  let thumbnailComputed = false;

  const getPlan = (): FragmentPlan =>
    mode === "all"
      ? ALL_VISIBLE_PLAN
      : (plan ??= planFragments({
          body: entry.body ?? "",
          syntax: cosense ? cosenseSyntax : markdownSyntax,
          markers: siteMarkers,
        }));

  const getVisibleBody = (): string =>
    (visible ??= filterFragmentBody(entry.body ?? "", getPlan()));

  const info: PageInfo = {
    ...description,

    entry,
    source,
    section: source || DEFAULT_SECTION,
    visibility,
    sourcePath: `${description.path}index.${description.extension}`,
    sourceUrl: absoluteUrl(`${description.path}index.${description.extension}`),
    url: absoluteUrl(description.path),
    rawName: `${description.routeSlug}.${description.extension}`,

    get summary() {
      if (!summaryComputed) {
        summaryComputed = true;
        const explicit = entry.data.summary?.trim();
        if (explicit) {
          summary = explicit;
        } else {
          const body = getVisibleBody();
          const text = cosense ? cosensePlainText(body) : markdownPlainText(body);
          const cleaned = stripBareUrls(text);
          summary = cleaned && cleaned !== description.title ? truncateExcerpt(cleaned) : undefined;
        }
      }
      return summary;
    },

    get thumbnail() {
      if (!thumbnailComputed) {
        thumbnailComputed = true;
        thumbnail =
          safeImageUrl(entry.data.thumbnail) ?? firstContentImage(getVisibleBody(), cosense);
      }
      return thumbnail;
    },

    get plan() {
      return getPlan();
    },

    get visibleBody() {
      return getVisibleBody();
    },
  };

  return info;
}

function sourceRelativePath(filePath: string): string | undefined {
  const absolute = path.resolve(process.cwd(), filePath);

  for (const source of getContent().sources) {
    const relative = path.relative(resolveContentPath(source.dir), absolute);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) continue;
    return toPosix(relative);
  }

  return undefined;
}
