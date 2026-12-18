/**
 * リンクの共通判定。Markdown と Cosense の両方がここだけを見る。
 *
 * 「外部リンクを新しいタブで開く」「noopener noreferrer を付ける」といった
 * サイト全体のポリシーはこのファイルに集約する。Cosense レンダラや
 * Markdown の hast プラグインが個別に rel を組み立てない。
 */

/** 外部リンクの開き方。サイト全体で変えるならここだけ。 */
export const EXTERNAL_TARGET = "_blank";

/** 外部リンクに付ける rel。`noreferrer` は referrer を送らない意味も持つ。 */
export const EXTERNAL_REL = "noopener noreferrer";

const INVALID_URL_CHARACTERS = /["<>`{}|\\^[\] ]/g;

/** `href` や `src` に入れられない文字をパーセントエンコードする。 */
export function encodeUrl(value: string): string {
  return value.replace(
    INVALID_URL_CHARACTERS,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
  );
}

/** URL の同一性・OGP 取得から落とす追跡用クエリ。 */
const TRACKING_PARAMETERS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "igshid",
  "si",
  "spm",
  "yclid",
  "_ga",
]);

/** `value` を `base` 基準で解決する。http(s) 以外と解析できない値は null。 */
export function resolveWebUrl(value: string, base: string | URL): URL | null {
  try {
    const url = new URL(value, base);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** `href` をサイト URL 基準で解決する。http(s) 以外とページ内アンカーは null。 */
export function parseWebUrl(href: string, siteUrl: string): URL | null {
  const value = href.trim();
  if (!value || value.startsWith("#") || value.startsWith("?")) return null;
  return resolveWebUrl(value, siteUrl);
}

export function isSameOrigin(url: URL, siteUrl: string): boolean {
  try {
    return url.origin === new URL(siteUrl).origin;
  } catch {
    return false;
  }
}

/** サイト外への http(s) リンクか。 */
export function isExternalUrl(href: string, siteUrl: string): boolean {
  const url = parseWebUrl(href, siteUrl);
  return url !== null && !isSameOrigin(url, siteUrl);
}

/**
 * 外部リンクに付ける属性。内部リンク、mailto などには何も返さない。
 *
 * Markdown の hast プラグインと Cosense レンダラの両方がこの関数を使う。
 */
export function linkAttributes(href: string, siteUrl: string): Record<string, string> {
  if (!isExternalUrl(href, siteUrl)) return {};
  return { target: EXTERNAL_TARGET, rel: EXTERNAL_REL };
}

/** 追跡クエリとフラグメントを落とした URL。取得と同一性判定に使う。 */
export function normalizeUrl(input: URL): URL {
  const url = new URL(input.href);
  url.hash = "";

  for (const key of new Set(url.searchParams.keys())) {
    if (TRACKING_PARAMETERS.has(key.toLowerCase()) || key.toLowerCase().startsWith("utm_")) {
      url.searchParams.delete(key);
    }
  }

  url.searchParams.sort();
  return url;
}

/** `href` を解決して正規化した URL。http(s) 以外は null。 */
export function normalizedUrlOf(href: string, siteUrl: string): URL | null {
  const url = parseWebUrl(href, siteUrl);
  return url ? normalizeUrl(url) : null;
}

/** 同じ URL とみなせるか。末尾スラッシュ・既定ポート・エンコードの差を吸収する。 */
export function sameUrl(left: string, right: string): boolean {
  return comparableUrl(left) === comparableUrl(right);
}

function comparableUrl(value: string): string {
  try {
    return new URL(value).href.replace(/\/+$/, "");
  } catch {
    return value.trim().replace(/\/+$/, "");
  }
}

const GENERIC_SEGMENTS = new Set([
  "item",
  "items",
  "page",
  "pages",
  "article",
  "articles",
  "explore",
  "result",
  "results",
  "share",
  "app",
  "index",
  "home",
  "en",
  "ja",
  "docs",
  "doc",
  "news",
  "post",
  "posts",
  "p",
  "watch",
  "video",
  "videos",
]);

/**
 * OGP が無い URL から、カードのタイトルに使える最小限の文字列を作る。
 *
 * パス全体を連結すると `item` や `web / 2001... / https: / / ...` のような
 * 意味のないタイトルになるので、最後の意味のあるセグメントだけを使う。
 */
export function fallbackTitle(url: URL): string {
  const query = url.searchParams.get("q") ?? url.searchParams.get("search_query");
  if (query && query.trim() && query.length <= 80) return query.trim();

  let pathname = url.pathname;
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    pathname = url.pathname;
  }

  const segments = pathname.split("/").filter(Boolean);
  const candidate = [...segments].reverse().find((segment) => {
    const clean = segment.replace(/\.(?:html?|php|pdf|md|mdx|csn)$/iu, "");
    if (!clean) return false;
    if (/^\d+$/u.test(clean)) return false;
    if (GENERIC_SEGMENTS.has(clean.toLowerCase())) return false;
    if (/^[a-f0-9]{8,}$/iu.test(clean)) return false;
    if (/^\d{4}-\d{2}-\d{2}$/u.test(clean)) return false;
    return clean !== "https:" && clean !== "http:";
  });

  if (!candidate) return url.host;

  const title = candidate
    .replace(/\.(?:html?|php|pdf|md|mdx|csn)$/iu, "")
    .replace(/[-_]+/gu, " ")
    .trim();
  return title.length >= 3 || /[^\u0020-\u007E]/u.test(title) ? title : url.host;
}
