import { cosenseImageUrls } from "@saqula/cosense";
import { displayText } from "@osdlc/markdown-link";

const BARE_URL = /https?:\/\/\S+/giu;
const MARKDOWN_IMAGE_RE = /!\[[^\]]*\]\(\s*<?([^\s)>"']+)/gi;
const HTML_IMAGE_RE = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
const SUMMARY_MAX_CHARS = 140;

/** 裸の URL を空白にし、連続する空白を畳む。 */
export function stripBareUrls(text: string): string {
  return text.replace(BARE_URL, " ").replace(/\s+/g, " ").trim();
}

/** 本文から要約の元になるプレーンテキストを作る。 */
export function markdownPlainText(body: string): string {
  const withoutCode = body
    .replace(/^\s*(?:import|export)\s.+$/gm, "")
    .replace(/```[\s\S]*?```/g, " ");

  return displayText(withoutCode)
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
    .trim();
}

/** 要約を短く切る。文末ならその位置、そうでなければ末尾に `…` を付ける。 */
export function truncateExcerpt(text: string): string {
  const chars = Array.from(text);
  if (chars.length <= SUMMARY_MAX_CHARS) return text;

  const slice = chars.slice(0, SUMMARY_MAX_CHARS).join("");
  const cut = Math.max(slice.lastIndexOf("。"), slice.lastIndexOf(". "), slice.lastIndexOf("、"));

  return cut >= SUMMARY_MAX_CHARS * 0.6 ? slice.slice(0, cut + 1) : `${slice.trimEnd()}…`;
}

/** サムネイルに使える URL だけを残す。サイト内の絶対パスか http(s) の URL。 */
export function safeImageUrl(value: string | undefined): string | undefined {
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

/** 本文の最初の画像。アイコン画像は除く。 */
export function firstContentImage(
  body: string,
  cosense: boolean,
  resolve?: (url: string) => string | undefined,
): string | undefined {
  const urls = cosense ? cosenseImageUrls(body) : markdownImageUrls(body);

  for (const raw of urls) {
    const url = safeImageUrl(resolve?.(raw) ?? raw);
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
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    pathname = url.split(/[?#]/)[0] ?? url;
  }
  pathname = pathname.toLowerCase();
  return pathname.endsWith(".svg") || pathname.endsWith("/icon") || /\/icon\./.test(pathname);
}
