import type { CollectionEntry } from "astro:content";
import { getCollection } from "astro:content";
import { contentFormats, getContent, resolveContentPath, type DuplicateMode } from "../site/config";
import { cosenseImageUrls, cosensePlainText, cosenseTitle } from "@saqula/astro-cosense";
import { displayText } from "@osdlc/markdown-link";
import {
  detectPageConflicts,
  reportConflicts,
  takeConflicts,
  type Conflict,
  type PageRef,
} from "../routing/conflicts";
import { pageDates as gitPageDates, type PageDates } from "./dates";
import {
  filterFragmentBody,
  planFragments,
  redactFragmentBody,
  type FragmentPlan,
} from "@saqula/astro-visibility/fragments";
import { cosenseSyntax } from "@saqula/astro-cosense/fragments";
import { markdownSyntax } from "@saqula/astro-visibility/markdown";
import { contentVersion } from "./loader";
import { findLinkProblems } from "./link";
import { PageCatalog, type CatalogFormat, type CatalogPage } from "./catalog";
import { extractMarkdownLinks } from "../links/extract";
import { writeCatalogManifest } from "./catalog-manifest";
import { stripBareUrls } from "./summary";
import { routeSlug } from "../routing/slug";
import { markdownTitle, resolveSlug, resolveTitle, type PageTitle } from "./naming";
import { isIndexable, isListed, isPublished, isRoutable, siteMarkers } from "../site/visibility";
import { absoluteUrl } from "../site";
import { DEFAULT_VISIBILITY, normalizeVisibility, type Visibility } from "@saqula/astro-visibility";
import type { PreviewMode } from "../dev/preview/contract";
import { previewMode } from "../dev/preview/state";
import path from "node:path";

type MarkdownPageEntry = CollectionEntry<"pages">;
type CosensePageEntry = CollectionEntry<"cosense">;
export type LinkPageEntry = CollectionEntry<"links">;
export type ContentPageEntry = MarkdownPageEntry | CosensePageEntry;
export type PageEntry = ContentPageEntry | LinkPageEntry;

let pagesCache: { version: number; mode: PreviewMode; promise: Promise<PageEntry[]> } | undefined;
let catalogCache:
  | { pages: PageEntry[]; mode: PreviewMode; catalog: PageCatalog<PageEntry> }
  | undefined;

/** 読み込まれているページをすべて取得する。 */
export function getPages(): Promise<PageEntry[]> {
  // loader が sync するたびに version が上がる。
  // build では一度だけ、dev では編集のたびに読み直す。
  // 同じ URL の重複解決も可視性で結果が変わるので、モードごとに持つ。
  const version = contentVersion();
  const mode = previewMode();
  if (pagesCache?.version !== version || pagesCache.mode !== mode) {
    pagesCache = { version, mode, promise: loadPages() };
  }
  return pagesCache.promise;
}

async function loadPages(): Promise<PageEntry[]> {
  const formats = new Set(contentFormats());
  const [pages, cosense, links] = await Promise.all([
    formats.has("markdown") ? getCollection("pages") : Promise.resolve([]),
    formats.has("cosense") ? getCollection("cosense") : Promise.resolve([]),
    formats.has("link") ? getCollection("links") : Promise.resolve([]),
  ]);

  const deduped = dedupePages([...pages, ...cosense, ...links]);
  const conflicts: Conflict[] = [
    ...takeConflicts(),
    ...deduped.conflicts,
    ...detectPageConflicts(deduped.entries.map(toPageRef)),
  ];

  const dropped = reportConflicts(conflicts, (conflict) =>
    conflict.kind === "duplicate-page"
      ? getContent().duplicates.mode === "error"
        ? "error"
        : "warn"
      : getContent().conflicts.mode === "error"
        ? "error"
        : "skip",
  );

  const kept = deduped.entries.filter((entry) => !dropped.has(entryPath(entry)));
  const catalog = createPageCatalog(kept);
  assertLinkTargets(kept, catalog);
  assertNoRawHtmlLinks(kept);
  catalogCache = { pages: kept, mode: previewMode(), catalog };
  try {
    await writeCatalogManifest(catalog, previewMode());
  } catch (error) {
    console.warn("[content] catalog.json を書けませんでした", error);
  }

  return kept;
}

/**
 * ページ集合から、解決の唯一の索引を作る。
 *
 * filePath は app ルート基準、source 相対は loader と同じ source 設定から作る。
 */
export function createPageCatalog(entries: readonly PageEntry[]): PageCatalog<PageEntry> {
  return new PageCatalog(
    entries.map((entry) => {
      const info = pageInfo(entry);
      return {
        id: entryPath(entry),
        entry,
        filePath: entryPath(entry),
        slug: info.slug,
        path: info.path,
        title: info.title,
        format: catalogFormat(info),
        stems: catalogStems(entry),
        visibility: info.visibility,
      } satisfies CatalogPage<PageEntry>;
    }),
  );
}

/** 現在のページ集合に対する catalog。graph と PageView が共有する。 */
export async function getPageCatalog(): Promise<PageCatalog<PageEntry>> {
  const pages = await getPages();
  const mode = previewMode();
  if (catalogCache?.pages === pages && catalogCache.mode === mode) {
    return catalogCache.catalog;
  }

  const catalog = createPageCatalog(pages);
  catalogCache = { pages, mode, catalog };
  return catalog;
}

function catalogFormat(info: PageInfo): CatalogFormat {
  if (info.format === "cosense") return "cosense";
  if (info.format === "link") return "link";
  return info.extension === "mdx" ? "mdx" : "markdown";
}

function catalogStems(entry: PageEntry): string[] {
  const stems = new Set<string>([fileStem(entry)]);
  const filePath = entry.filePath;
  if (!filePath) return [...stems];

  const absolute = path.resolve(process.cwd(), filePath);
  for (const source of getContent().sources) {
    const relative = path.relative(resolveContentPath(source.dir), absolute);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) continue;
    const posix = relative.split(path.sep).join("/");
    stems.add(posix.replace(FILE_EXTENSION_RE, ""));
  }

  return [...stems];
}

/**
 * `.md` の生 HTML `<a>` を禁止する。
 *
 * 生 HTML は hast の `<a>` にならず、外部属性もリンクグラフも適用されない。
 * `.mdx` の JSX は mdast プラグインで link に戻すので対象外。
 */
function assertNoRawHtmlLinks(entries: readonly PageEntry[]): void {
  const problems: string[] = [];

  for (const entry of entries) {
    const info = pageInfo(entry);
    if (info.extension !== "md") continue;

    const body = info.visibleBody;
    if (!/<a\b/i.test(body)) continue;

    for (const issue of extractMarkdownLinks(body, "markdown").issues) {
      if (issue.kind === "raw-html") {
        problems.push(`${entryPath(entry)}: ${issue.target}`);
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(
      [
        "[links] .md の生 HTML <a> は使えません。Markdown リンクに直してください。",
        ...problems.map((problem) => `  - ${problem}`),
      ].join("\n"),
    );
  }
}

/**
 * `.ln` の移動先が実在するかを確かめる。
 *
 * ここで止めることで、ファイルを置いた時点で壊れた誘導ページが
 * ビルドエラーになる。対象は配信される `.ln` だけで、移動先も
 * 配信対象でなければならない（隠れたページへの誘導は 404 になる）。
 * dev の all プレビューでは全ページが配信対象なので、全部を検証する。
 */
function assertLinkTargets(entries: readonly PageEntry[], catalog: PageCatalog<PageEntry>): void {
  const links = entries.filter(isLinkPage).filter((entry) => pageInfo(entry).visibility.build);
  if (links.length === 0) return;

  const problems = findLinkProblems(
    links.map((entry) => ({
      source: entryPath(entry),
      self: pageInfo(entry).slug,
      target: entry.data.target,
    })),
    (target) => {
      const resolution = catalog.resolve(target, "alias");
      return resolution.kind === "page" ? resolution.page.path : undefined;
    },
  );

  if (problems.length > 0) {
    throw new Error(
      [
        "[content] .ln の移動先を解決できません",
        ...problems.map((problem) => `  - ${problem}`),
        "  slug はページの slug です（frontmatter の slug があればそれ）。パスやブラケットは書きません。",
      ].join("\n"),
    );
  }
}

function toPageRef(entry: PageEntry): PageRef {
  return {
    source: entryPath(entry),
    slug: pageInfo(entry).slug,
    url: pageInfo(entry).path,
  };
}

/**
 * 同じ URL になるページを 1 つに畳む。
 * 内容が同じなら黙って捨て、違うなら `content.duplicates` の方針で選ぶ。
 */
function dedupePages(entries: PageEntry[]): { entries: PageEntry[]; conflicts: Conflict[] } {
  const groups = new Map<string, PageEntry[]>();

  for (const entry of entries) {
    const key = pageInfo(entry).routeSlug.toLowerCase();
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }

  if (groups.size === entries.length) return { entries, conflicts: [] };

  const conflicts: Conflict[] = [];
  const resolved = [...groups.values()].map((group) =>
    group.length === 1 ? group[0]! : resolveDuplicate(group, conflicts),
  );

  return { entries: resolved, conflicts };
}

function resolveDuplicate(group: PageEntry[], conflicts: Conflict[]): PageEntry {
  const sorted = [...group].sort((a, b) => entryPath(a).localeCompare(entryPath(b)));
  const { mode } = getContent().duplicates;

  // 非公開ページが公開ページを隠さないよう、build: true を優先する。
  const buildable = sorted.filter((entry) => pageInfo(entry).visibility.build);
  const candidates = buildable.length > 0 ? buildable : sorted;
  const winner = chooseByMode(candidates, mode);

  if (candidates.length < sorted.length) {
    for (const entry of sorted) {
      if (candidates.includes(entry)) continue;
      // 本文が同じなら黙って捨てる。違うなら、どちらを残したかだけ知らせる。
      if (entry.body === winner.body) continue;
      console.warn(
        `[content] 非公開の重複ページを無視しました: ${entryPath(entry)} (${pageInfo(entry).path})`,
      );
    }
  }

  if (mode === "error") {
    if (candidates.length > 1) {
      conflicts.push({
        kind: "duplicate-page",
        subject: pageInfo(winner).path,
        reason: `同じ URL になるページが複数あります: ${candidates.map(entryPath).join(", ")}`,
        hint: "content.duplicates.mode で解決するか、ファイル名を変えてください。",
      });
    }
    return winner;
  }

  for (const entry of candidates) {
    if (entry === winner) continue;
    if (entry.body === winner.body && JSON.stringify(entry.data) === JSON.stringify(winner.data)) {
      continue;
    }

    conflicts.push({
      kind: "duplicate-page",
      subject: pageInfo(winner).path,
      reason: `同じ URL のページを 1 つに畳みました（${entryPath(entry)} は内容が違います）`,
      hint: "content.duplicates.mode の採用方針で選んでいます。ファイル名を変えると解消します。",
      keep: entryPath(winner),
      drop: entryPath(entry),
    });
  }

  return winner;
}

function chooseByMode(candidates: PageEntry[], mode: DuplicateMode): PageEntry {
  const preferredCollection = mode === "prefer-cosense" ? "cosense" : "pages";
  return candidates.find((entry) => entry.collection === preferredCollection) ?? candidates[0]!;
}

function entryPath(entry: PageEntry): string {
  return entry.filePath ?? entry.id;
}

/** ページ 1 つ分の派生値。計算は 1 回だけ。 */
interface PageInfo {
  entry: PageEntry;
  /** 生の slug。リンク解決と表示に使う。 */
  slug: string;
  /** URL と出力パスに使う slug。予約文字は安全な文字に置き換え済み。 */
  routeSlug: string;
  /** `/foo/` */
  path: string;
  format: PageFormat;
  extension: PageExtension;
  /** frontmatter の `section`（無ければ空）。 */
  source: string;
  /** 表示用のセクション名。空なら `pages`。 */
  section: string;
  title: string;
  /** 本文がタイトルの h1 を描くか。false なら ContentLayout が h1 を出す。 */
  titleFromBody: boolean;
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

const infoCache = new WeakMap<PageEntry, Map<PreviewMode, PageInfo>>();

/**
 * ページの派生値をまとめて返す。同じ entry・同じモードなら 1 回だけ計算する。
 *
 * visibility を適用した値と、適用しない dev プレビューの値は別物なので、
 * モードごとにキャッシュを持つ。
 */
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

type PageFormat = "cosense" | "link" | "markdown";
type PageExtension = "csn" | "ln" | "md" | "mdx";

const DEFAULT_SECTION = "pages";
const MDX_FILE_RE = /\.mdx$/i;
const FILE_EXTENSION_RE = /\.(?:csn|ln|md|mdx)$/i;

/**
 * 区間を一切隠さないプラン。
 *
 * `filterFragmentBody` / `redactFragmentBody` は spans と markerLines が空なら
 * 本文をそのまま返すので、all プレビューではこれを使う。
 */
const ALL_VISIBLE_PLAN: FragmentPlan = {
  policies: [],
  spans: [],
  markerLines: new Set(),
  warnings: [],
  lineCount: 0,
};

function createPageInfo(entry: PageEntry, mode: PreviewMode): PageInfo {
  const cosense = isCosensePage(entry);
  const link = isLinkPage(entry);
  const stem = fileStem(entry);
  const slug = resolveSlug(entry.data.slug, stem).normalize("NFC");
  const route = routeSlug(slug);
  const path = `/${route}/`;
  const format: PageFormat = cosense ? "cosense" : link ? "link" : "markdown";
  const extension: PageExtension = cosense
    ? "csn"
    : link
      ? "ln"
      : MDX_FILE_RE.test(entry.filePath ?? "")
        ? "mdx"
        : "md";
  const source = entry.data.section ?? "";
  // all プレビューでは visibility を丸ごと無視する。contentignore は loader の
  // 段階で既に効いているので、ここに来るページはすべて表示対象になる。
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

  const title = titleFor(entry, stem);

  const info: PageInfo = {
    entry,
    slug,
    routeSlug: route,
    path,
    format,
    extension,
    source,
    section: source || DEFAULT_SECTION,
    title: title.title,
    titleFromBody: title.fromBody,
    visibility,
    sourcePath: `${path}index.${extension}`,
    sourceUrl: absoluteUrl(`${path}index.${extension}`),
    url: absoluteUrl(path),
    rawName: `${route}.${extension}`,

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
          summary = cleaned && cleaned !== title.title ? truncateExcerpt(cleaned) : undefined;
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

/**
 * 可視性でページを絞り込む。
 *
 * エントリも渡すのは、`.ln` を一覧・フィードから外すため。
 * リンクページは本文を持たないので、ページの一覧に混ぜると空の項目になる。
 */
async function filterPages(
  keep: (entry: PageEntry, visibility: Visibility) => boolean,
): Promise<PageEntry[]> {
  const pages = await getPages();
  return pages.filter((entry) => keep(entry, pageInfo(entry).visibility));
}

/** ビルドに含めるページ。all プレビューでは build: false も含む。 */
export function getRoutablePages(): Promise<PageEntry[]> {
  return filterPages((_entry, visibility) => isRoutable(visibility));
}

/**
 * 本文を持つページ。
 *
 * `.ln` は含まない。リンクページは誘導のためだけに存在し、
 * OG 画像・リンクプレビュー・グラフの対象にはならない。
 */
export function getContentPages(): Promise<PageEntry[]> {
  return filterPages((entry, visibility) => isRoutable(visibility) && !isLinkPage(entry));
}

/** トップ一覧・サイト内検索に出すページ。 */
export function getListedPages(): Promise<PageEntry[]> {
  return filterPages((entry, visibility) => isListed(visibility) && !isLinkPage(entry));
}

/** sitemap に出すページ。 */
export function getIndexablePages(): Promise<PageEntry[]> {
  return filterPages((entry, visibility) => isIndexable(visibility) && !isLinkPage(entry));
}

/** ビルドに含めるページ（フィード / llms / raw の共通条件）。 */
export function getPublishedPages(): Promise<PageEntry[]> {
  return filterPages((entry, visibility) => isPublished(visibility) && !isLinkPage(entry));
}

/** Cosense 記法のページかどうか。 */
export function isCosensePage(entry: PageEntry): entry is CosensePageEntry {
  return entry.collection === "cosense";
}

/** リンクページ（`.ln`）かどうか。 */
export function isLinkPage(entry: PageEntry): entry is LinkPageEntry {
  return entry.collection === "links";
}

/**
 * `.ln` の移動先ページ。
 *
 * 存在は `loadPages` の時点で検証済み。dev でファイルを消した直後など、
 * 一覧が入れ替わった瞬間だけここで落ちる。
 */
export async function resolveLinkTarget(entry: LinkPageEntry): Promise<PageEntry> {
  const target = entry.data.target;
  const catalog = await getPageCatalog();
  const resolution = catalog.resolve(target, "alias");

  if (resolution.kind !== "page") {
    throw new Error(`.ln の移動先がありません: ${entryPath(entry)} → ${target}`);
  }

  return resolution.page.entry;
}

/** raw 用の本文。隠れた範囲は `[redacted]` に置き換える。 */
export function pageRedactedBody(entry: PageEntry): { body: string; removed: number } {
  return redactFragmentBody(entry.body ?? "", pageInfo(entry).plan);
}

/**
 * ページの日付。frontmatter の `created` / `updated` を優先し、
 * 無い方だけ git（管理外ならファイルの時刻）で補う。
 */
export async function pageDates(entry: PageEntry): Promise<PageDates> {
  const explicitCreated = explicitDate(entry.data.created);
  const explicitUpdated = explicitDate(entry.data.updated);

  // 両方あれば git / stat を読まない。Cosense 由来のページはここで済む。
  if (explicitCreated && explicitUpdated) {
    return { created: explicitCreated, updated: explicitUpdated };
  }

  const fallback = await gitPageDates(entryPath(entry));

  return {
    created: explicitCreated ?? fallback?.created,
    updated: explicitUpdated ?? fallback?.updated ?? explicitCreated,
  };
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
  // 同名ページは slug で決める（同じ URL は重複解決で既に畳まれている）。
  return (
    titleCollator.compare(pageInfo(a).title, pageInfo(b).title) ||
    pageInfo(a).slug.localeCompare(pageInfo(b).slug, "ja")
  );
}

/**
 * 日付順。
 *
 * `desc` は新しい順、`asc` は古い順。どちらも日付の無いページは末尾に回す
 * （git 管理外のページを「最古」として先頭に出すと意味が変わるため）。
 */
async function sortPagesByDate(
  pages: PageEntry[],
  key: "created" | "updated",
  direction: "asc" | "desc",
): Promise<PageEntry[]> {
  const dated = await Promise.all(
    pages.map(async (entry) => ({ entry, time: dateTime((await pageDates(entry))[key]) })),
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

function dateTime(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}

/** 拡張子を除いたファイル名。MDX の id はドットが落ちるので filePath を優先する。 */
function fileStem(entry: PageEntry): string {
  const path = entry.filePath ?? entry.id;
  const name = path.split(/[\\/]/).at(-1) ?? path;
  return name.replace(FILE_EXTENSION_RE, "");
}

/**
 * 表示用のタイトル。
 *
 * 本文の見出し（Markdown は最初の h1、Cosense は 1 行目）が最優先で、
 * 無ければ frontmatter の `title`、それも無ければファイル名。
 * 本文から取れたかどうかは `fromBody` で返し、レイアウトの h1 を出すかどうかに使う。
 */
function titleFor(entry: PageEntry, stem: string): PageTitle {
  return resolveTitle(
    {
      heading: isCosensePage(entry)
        ? cosenseTitle(entry.body ?? "")
        : markdownTitle(entry.body ?? ""),
      frontmatterTitle: entry.data.title,
    },
    stem,
  );
}

function safeImageUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;

  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const MARKDOWN_IMAGE_RE = /!\[[^\]]*\]\(\s*<?(https?:\/\/[^\s)>"']+)/gi;
const HTML_IMAGE_RE = /<img\b[^>]*\bsrc\s*=\s*["'](https?:\/\/[^"']+)["']/gi;

function firstContentImage(body: string, cosense: boolean): string | undefined {
  const urls = cosense ? cosenseImageUrls(body) : markdownImageUrls(body);

  for (const raw of urls) {
    const url = safeImageUrl(raw);
    if (url && !isIconImage(url)) return url;
  }

  return undefined;
}

function markdownImageUrls(body: string): string[] {
  const matches = [...body.matchAll(MARKDOWN_IMAGE_RE), ...body.matchAll(HTML_IMAGE_RE)].sort(
    (a, b) => (a.index ?? 0) - (b.index ?? 0),
  );

  return matches
    .map((match) => match[1])
    .filter((url): url is string => typeof url === "string" && url.length > 0);
}

function isIconImage(url: string): boolean {
  const pathname = new URL(url).pathname.toLowerCase();
  return pathname.endsWith(".svg") || pathname.endsWith("/icon") || /\/icon\./.test(pathname);
}

function markdownPlainText(body: string): string {
  const withoutCode = body
    .replace(/^\s*(?:import|export)\s.+$/gm, "")
    .replace(/```[\s\S]*?```/g, " ");

  return (
    displayText(withoutCode)
      // Markdown 方言のコンテナ・callout マーカーは要約に残さない。
      .replace(/^\s*:{3,}[^\n]*$/gm, " ")
      .replace(/\[![^\]]+\][-+]?[ \t]*/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[\[([^\]|]*)(?:\|[^\]]*)?\]\]/g, "$1")
      .replace(/\[\^[^\]]+\]/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/^#{1,6}\s+.*$/gm, " ")
      .replace(/^[>\-*+]\s+/gm, " ")
      .replace(/^\d+\.\s+/gm, " ")
      .replace(/[*_~`]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

const SUMMARY_MAX_CHARS = 140;

function truncateExcerpt(text: string): string {
  const chars = Array.from(text);
  if (chars.length <= SUMMARY_MAX_CHARS) return text;

  const slice = chars.slice(0, SUMMARY_MAX_CHARS).join("");
  const cut = Math.max(slice.lastIndexOf("。"), slice.lastIndexOf(". "), slice.lastIndexOf("、"));

  return cut >= SUMMARY_MAX_CHARS * 0.6 ? slice.slice(0, cut + 1) : `${slice.trimEnd()}…`;
}

function explicitDate(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}
