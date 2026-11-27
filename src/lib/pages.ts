import type { CollectionEntry } from "astro:content";
import { getCollection } from "astro:content";
import { content, contentFormats } from "./config";
import { cosenseImageUrls, cosensePlainText } from "./content/cosense";
import {
  detectPageConflicts,
  reportConflicts,
  takeConflicts,
  type Conflict,
  type PageRef,
} from "./conflicts";
import { pageDates as gitPageDates, type PageDates } from "./content/dates";
import { contentVersion } from "./content/version";
import {
  DEFAULT_LANGUAGE,
  baseSlugFromId,
  languageFromId,
  languagePrefix,
  type Language,
} from "./language";
import {
  isFeedable,
  isIndexable,
  isListed,
  isLlms,
  isRaw,
  isRoutable,
  normalizeVisibility,
  type Visibility,
} from "./visibility";

export type MarkdownPageEntry = CollectionEntry<"pages">;
export type CosensePageEntry = CollectionEntry<"cosense">;
export type PageEntry = MarkdownPageEntry | CosensePageEntry;

/** 同じページに対する計算を一度だけにして、結果を覚えておく。 */
function memoize<Key extends object, Value>(compute: (key: Key) => Value): (key: Key) => Value {
  const cache = new WeakMap<Key, { value: Value }>();

  return (key) => {
    let slot = cache.get(key);
    if (!slot) {
      slot = { value: compute(key) };
      cache.set(key, slot);
    }
    return slot.value;
  };
}

let pagesCache: { version: number; promise: Promise<PageEntry[]> } | undefined;

/** 読み込まれているページをすべて取得する。 */
export function getPages(): Promise<PageEntry[]> {
  // loader が sync するたびに version が上がる。
  // build では一度だけ、dev では編集のたびに読み直す。
  const version = contentVersion();
  if (pagesCache?.version !== version) {
    pagesCache = { version, promise: loadPages() };
  }
  return pagesCache.promise;
}

async function loadPages(): Promise<PageEntry[]> {
  const formats = new Set(contentFormats());
  const [pages, cosense] = await Promise.all([
    formats.has("markdown") ? getCollection("pages") : Promise.resolve([]),
    formats.has("cosense") ? getCollection("cosense") : Promise.resolve([]),
  ]);

  const deduped = dedupePages([...pages, ...cosense]);
  const conflicts: Conflict[] = [
    ...takeConflicts(),
    ...deduped.conflicts,
    ...detectPageConflicts(deduped.entries.map(toPageRef), { defaultLanguage: DEFAULT_LANGUAGE }),
  ];

  const dropped = reportConflicts(conflicts, (conflict) =>
    conflict.kind === "duplicate-page"
      ? content.duplicates.mode === "error"
        ? "error"
        : "warn"
      : content.conflicts.mode === "error"
        ? "error"
        : "skip",
  );

  return deduped.entries.filter((entry) => !dropped.has(entryPath(entry)));
}

function toPageRef(entry: PageEntry): PageRef {
  return {
    source: entryPath(entry),
    slug: pageSlug(entry),
    url: pagePath(entry),
    language: pageLanguage(entry),
  };
}

/**
 * 同じ URL になるページを 1 つに畳む。
 * 内容が同じなら黙って捨て、違うなら `content.duplicates` の方針で選ぶ。
 */
function dedupePages(entries: PageEntry[]): { entries: PageEntry[]; conflicts: Conflict[] } {
  const groups = new Map<string, PageEntry[]>();

  for (const entry of entries) {
    const key = `${pageLanguage(entry)}\u0000${pageSlug(entry).toLowerCase()}`;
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
  const { mode } = content.duplicates;
  const preferredCollection = mode === "prefer-cosense" ? "cosense" : "pages";
  const winner = sorted.find((entry) => entry.collection === preferredCollection) ?? sorted[0]!;

  if (mode === "error") {
    conflicts.push({
      kind: "duplicate-page",
      subject: pagePath(winner),
      reason: `同じ URL になるページが複数あります: ${sorted.map(entryPath).join(", ")}`,
      hint: "content.duplicates.mode で解決するか、ファイル名を変えてください。",
    });
    return winner;
  }

  for (const entry of sorted) {
    if (entry === winner) continue;
    if (entry.body === winner.body && JSON.stringify(entry.data) === JSON.stringify(winner.data)) {
      continue;
    }

    conflicts.push({
      kind: "duplicate-page",
      subject: pagePath(winner),
      reason: `同じ URL のページを 1 つに畳みました（${entryPath(entry)} は内容が違います）`,
      hint: "content.duplicates.mode の採用方針で選んでいます。ファイル名を変えると解消します。",
      keep: entryPath(winner),
      drop: entryPath(entry),
    });
  }

  return winner;
}

function entryPath(entry: PageEntry): string {
  return entry.filePath ?? entry.id;
}

/** ページの可視性設定を既定値込みで返す。 */
export function pageVisibility(entry: PageEntry): Visibility {
  return normalizeVisibility(entry.data.visibility);
}

/** 可視性でページを絞り込む。 */
async function filterPages(keep: (visibility: Visibility) => boolean): Promise<PageEntry[]> {
  const pages = await getPages();
  return pages.filter((entry) => keep(pageVisibility(entry)));
}

/** 本番ビルドで生成するページ。dev では build: false も含む。 */
export function getRoutablePages(): Promise<PageEntry[]> {
  return filterPages(isRoutable);
}

/** トップ一覧・サイト内検索に出すページ。 */
export function getListedPages(): Promise<PageEntry[]> {
  return filterPages(isListed);
}

/** sitemap に出すページ。 */
export function getIndexablePages(): Promise<PageEntry[]> {
  return filterPages(isIndexable);
}

/** フィードに出すページ。 */
export function getFeedPages(): Promise<PageEntry[]> {
  return filterPages(isFeedable);
}

/** llms.txt / llms-full.txt に出すページ。 */
export function getLlmsPages(): Promise<PageEntry[]> {
  return filterPages(isLlms);
}

/** /raw を生成するページ。 */
export function getRawPages(): Promise<PageEntry[]> {
  return filterPages(isRaw);
}

/** Cosense 記法のページかどうか。 */
export function isCosensePage(entry: PageEntry): entry is CosensePageEntry {
  return entry.collection === "cosense";
}

const FILE_EXTENSION_RE = /\.(?:csn|md|mdx)$/i;

/** 拡張子を除いたファイル名。MDX の id はドットが落ちるので filePath を優先する。 */
const fileStem = memoize((entry: PageEntry): string => {
  const path = entry.filePath ?? entry.id;
  const name = path.split(/[\\/]/).at(-1) ?? path;
  return name.replace(FILE_EXTENSION_RE, "");
});

/** ページの言語。ファイル名の `.en` で判定する。 */
export const pageLanguage = memoize((entry: PageEntry): Language =>
  languageFromId(fileStem(entry)),
);

/**
 * URL に使う名前。ディレクトリと言語サフィックスを無視する。
 * macOS の NFD と Linux の NFC で同じ日本語名が別 slug にならないよう NFC に揃える。
 */
export const pageSlug = memoize((entry: PageEntry): string =>
  baseSlugFromId(fileStem(entry)).normalize("NFC"),
);

/** URL に埋め込む slug。 */
export const pageSlugPath = memoize((entry: PageEntry): string => encodeSlug(pageSlug(entry)));

/** ページの URL。some/notes/foo.mdx → /foo/、foo.en.mdx → /en/foo/ */
export const pagePath = memoize(
  (entry: PageEntry): string => `${languagePrefix(pageLanguage(entry))}/${pageSlugPath(entry)}/`,
);

export type PageFormat = "cosense" | "markdown";

/** HTML の data-format に出す本文の形式。 */
export function pageFormat(entry: PageEntry): PageFormat {
  return isCosensePage(entry) ? "cosense" : "markdown";
}

export type PageExtension = "csn" | "md" | "mdx";

const MDX_FILE_RE = /\.mdx$/i;

/** 生データの拡張子。 */
export function pageExtension(entry: PageEntry): PageExtension {
  if (isCosensePage(entry)) return "csn";
  return MDX_FILE_RE.test(entry.filePath ?? "") ? "mdx" : "md";
}

/** source 内の先頭ディレクトリ名。直下のファイルなら空文字。 */
export const pageSource = memoize((entry: PageEntry): string => entry.data.section ?? "");

/** 表示用のセクション名。空なら `pages`。 */
export const DEFAULT_SECTION = "pages";

export function pageSection(entry: PageEntry): string {
  return pageSource(entry) || DEFAULT_SECTION;
}

/** URL のパス部分で意味を持つ文字だけを逃がす。日本語や空白はそのままにする。 */
function encodeSlug(slug: string): string {
  return slug.replace(/[%#?]/g, (char) => encodeURIComponent(char));
}

const FIRST_HEADING_RE = /^#\s+(.+)$/m;
const CLOSING_HASHES_RE = /\s+#+\s*$/;

/**
 * ページタイトル。
 * frontmatter の `title` → Cosense の 1 行目 → Markdown 本文の最初の h1 → ファイル名。
 */
export const pageTitle = memoize((entry: PageEntry): string => {
  const explicit = entry.data.title?.trim();
  if (explicit) return explicit;
  if (isCosensePage(entry)) return pageSlug(entry);

  const heading = entry.body?.match(FIRST_HEADING_RE)?.[1];
  return heading?.replace(CLOSING_HASHES_RE, "").trim() || pageSlug(entry);
});

const SUMMARY_MAX_CHARS = 140;

/** カード・OGP・llms.txt に出す要約。frontmatter が無ければ本文から作る。 */
export const pageSummary = memoize((entry: PageEntry): string | undefined => {
  const explicit = entry.data.summary?.trim();
  if (explicit) return explicit;

  const body = entry.body ?? "";
  const text = isCosensePage(entry) ? cosensePlainText(body) : markdownPlainText(body);
  return text ? truncateExcerpt(text) : undefined;
});

/**
 * カードに出すサムネイル。
 *
 * frontmatter の `thumbnail` を優先し、無ければ本文の最初のリモート画像を使う。
 * 相対パスは本文のレンダリング時に解決されるため、ここでは扱わない
 * （ローカルの画像は `/images/...` のように public 基準で指定する）。
 */
export const pageThumbnail = memoize(
  (entry: PageEntry): string | undefined =>
    safeImageUrl(entry.data.thumbnail) ?? firstContentImage(entry),
);

function safeImageUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;

  // public 配下の絶対パス。プロトコル相対（//host）は許可しない。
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

/** 本文の最初のリモート画像。小さいアイコンや SVG は避ける。 */
function firstContentImage(entry: PageEntry): string | undefined {
  const body = entry.body ?? "";
  const urls = isCosensePage(entry) ? cosenseImageUrls(body) : markdownImageUrls(body);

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

/** safeImageUrl を通した URL が、小さいアイコン画像かどうか。 */
function isIconImage(url: string): boolean {
  const pathname = new URL(url).pathname.toLowerCase();
  return pathname.endsWith(".svg") || pathname.endsWith("/icon") || /\/icon\./.test(pathname);
}

/**
 * Markdown / MDX の本文から要約用のテキストを作る。
 * `entry.body` は frontmatter を除いた本文なので、そのまま解析してよい。
 */
function markdownPlainText(body: string): string {
  return body
    .replace(/^\s*(?:import|export)\s.+$/gm, "")
    .replace(/```[\s\S]*?```/g, " ")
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
    .trim();
}

/** 長すぎる要約を、なるべく文の切れ目で切る。 */
function truncateExcerpt(text: string): string {
  const chars = Array.from(text);
  if (chars.length <= SUMMARY_MAX_CHARS) return text;

  const slice = chars.slice(0, SUMMARY_MAX_CHARS).join("");
  const cut = Math.max(slice.lastIndexOf("。"), slice.lastIndexOf(". "), slice.lastIndexOf("、"));

  return cut >= SUMMARY_MAX_CHARS * 0.6 ? slice.slice(0, cut + 1) : `${slice.trimEnd()}…`;
}

/**
 * ページの日付。
 *
 * frontmatter の `date` / `updated` を優先し、無ければ git の author date を使う
 * （初コミット = created、最終コミット = updated）。git 管理下でなければ空になる。
 * 呼び出し側は値が無いことを前提に扱う（sitemap の lastmod などは省略する）。
 */
export async function pageDates(entry: PageEntry): Promise<PageDates> {
  const git = await gitPageDates(entryPath(entry));
  const explicitCreated = explicitDate(entry.data.date);
  const explicitUpdated = explicitDate(entry.data.updated);

  return {
    created: explicitCreated ?? git?.created,
    // 公開日だけ指定されたページは、更新日も同じ日として扱う。
    updated: explicitUpdated ?? git?.updated ?? explicitCreated,
  };
}

function explicitDate(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

const titleCollator = new Intl.Collator("ja");

/** タイトル順。 */
export function sortPages(pages: PageEntry[]): PageEntry[] {
  return pages
    .map((entry) => ({ entry, title: pageTitle(entry) }))
    .sort((a, b) => titleCollator.compare(a.title, b.title))
    .map(({ entry }) => entry);
}
