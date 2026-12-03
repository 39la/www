import { cosenseTitle } from "@saqula/astro-cosense";
import type { CatalogFormat } from "./catalog";
import { trimSlashes } from "../routing/slug";

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^ {0,3}#[ \t]+(.*)$/;
const CLOSING_HASHES_RE = /[ \t]+#+[ \t]*$/;
const PAGE_EXTENSION = /\.(?:csn|ln|md|mdx)$/i;
const ORDER_PREFIX = /^\d+_/;

/** Markdown 本文の最初の h1。コードブロックの中の `#` は読み飛ばす。 */
export function markdownTitle(body: string): string | undefined {
  let fence: string | undefined;

  for (const line of body.split(/\r?\n/)) {
    const marker = FENCE_RE.exec(line);
    if (marker) {
      const char = marker[1]![0];
      if (!fence) fence = char;
      else if (fence === char && !marker[2]!.trim()) fence = undefined;
      continue;
    }
    if (fence) continue;

    const match = HEADING_RE.exec(line);
    if (!match) continue;

    const text = match[1]!.replace(CLOSING_HASHES_RE, "").trim();
    if (text) return text;
  }

  return undefined;
}

/** タイトルと、その出どころ。 */
export interface PageTitle {
  title: string;
  /** タイトルを本文の見出しから取ったか。true なら本文が h1 を描く。 */
  fromBody: boolean;
}

/** 本文の見出し。Cosense は 1 行目、Markdown は最初の h1。`.ln` は本文を持たない。 */
function pageHeading(body: string, format: CatalogFormat): string | undefined {
  if (format === "cosense") return cosenseTitle(body);
  if (format === "link") return undefined;
  return markdownTitle(body);
}

/** 表示用のタイトル。本文の見出し > frontmatter > ファイル名。 */
export function resolveTitle(
  input: {
    /** 本文の見出し。無ければ `undefined`。 */
    heading?: string;
    frontmatterTitle?: string;
  },
  fallback: string,
): PageTitle {
  const heading = input.heading?.trim();
  if (heading) return { title: heading, fromBody: true };

  return { title: input.frontmatterTitle?.trim() || fallback, fromBody: false };
}

/** 表示用のタイトル。本文の見出し > frontmatter > ファイル名。 */
export function pageTitle(
  body: string,
  format: CatalogFormat,
  frontmatterTitle: string | undefined,
  fallback: string,
): PageTitle {
  return resolveTitle({ heading: pageHeading(body, format), frontmatterTitle }, fallback);
}

/** 拡張子を除いたファイル名。MDX の id はドットが落ちるので filePath を優先する。 */
export function fileStem(filePath: string): string {
  const name = filePath.split(/[\\/]/).at(-1) ?? filePath;
  return name.replace(PAGE_EXTENSION, "");
}

/** URL の slug。frontmatter > ファイル名。前後の `/` は落とす。 */
export function resolveSlug(explicit: string | undefined, fallback: string): string {
  return trimSlashes(explicit?.trim() ?? "") || fallback;
}

/** `02_scraps` → `Scraps`、`01_diary` → `Diary`。 */
export function sectionLabel(section: string): string {
  const label = section.replace(ORDER_PREFIX, "").replace(/[_-]+/g, " ").trim();
  if (!label) return section;
  return label.charAt(0).toUpperCase() + label.slice(1);
}
