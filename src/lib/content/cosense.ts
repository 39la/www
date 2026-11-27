import { parse as parseCosense, type Page } from "@cosense-toolbox/parser";
import { toPlainText } from "@cosense-toolbox/parser/compile";
import { collect } from "@cosense-toolbox/parser/utils";
import type { VisibilityInput } from "../visibility";

export interface CosenseData extends Record<string, unknown> {
  title: string;
  summary?: string;
  thumbnail?: string;
  visibility?: VisibilityInput;
}

/**
 * 同じ本文の再パースを避ける。
 *
 * AST は本文だけから決まるので、本文文字列をキーにする。
 * dev で編集を繰り返しても古い本文の AST が溜まり続けないよう、
 * 上限を超えたら古い順に捨てる。
 */
const MAX_CACHED_PAGES = 8192;
const pageCache = new Map<string, Page>();

/**
 * 本文に対応する Cosense の AST。返す AST は読み取り専用として扱う。
 *
 * タイトル・要約・画像・リンク・描画が同じ AST を共有する。
 */
export function getCosensePage(source: string): Page {
  const cached = pageCache.get(source);
  if (cached) return cached;

  const page = parseCosense(source);
  pageCache.set(source, page);

  if (pageCache.size > MAX_CACHED_PAGES) {
    const oldest = pageCache.keys().next().value;
    if (oldest !== undefined) pageCache.delete(oldest);
  }

  return page;
}

/**
 * Cosense 記法の本文からページのメタデータを作る。
 * frontmatter の title / summary / thumbnail / visibility を優先し、
 * タイトルが無ければ 1 行目、それも無ければファイル名を使う。
 */
export function describeCosense(
  source: string,
  frontmatter: Record<string, unknown>,
  fallbackTitle: string,
): CosenseData {
  const page = getCosensePage(source);
  const first = page.children[0];
  const firstLine = first?.type === "title" && first.value.trim() ? first.value.trim() : undefined;

  const title = stringField(frontmatter.title) ?? firstLine ?? fallbackTitle;
  const summary = stringField(frontmatter.summary);
  const thumbnail = stringField(frontmatter.thumbnail);
  const visibility = frontmatter.visibility as VisibilityInput | undefined;

  const data: CosenseData = { title };
  if (summary) data.summary = summary;
  if (thumbnail) data.thumbnail = thumbnail;
  if (visibility !== undefined) data.visibility = visibility;

  return data;
}

/** 要約に使う本文テキスト。タイトル行は除く。 */
export function cosensePlainText(source: string): string {
  return toPlainText(getCosensePage(source))
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ");
}

/** 本文中の画像 URL。出現順。 */
export function cosenseImageUrls(source: string): string[] {
  return collect(getCosensePage(source), "image").map((node) => node.src);
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
