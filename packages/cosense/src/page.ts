import { parse as parseCosense, type Page } from "@cosense-toolbox/parser";
import { publicMedia } from "@cosense-toolbox/parser/extensions";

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

  // `[:/images/a.png]` をサイトに置いたファイルとして読む（Cosense Web には無い記法）。
  const page = parseCosense(source, { extensions: [publicMedia()] });
  pageCache.set(source, page);

  if (pageCache.size > MAX_CACHED_PAGES) {
    const oldest = pageCache.keys().next().value;
    if (oldest !== undefined) pageCache.delete(oldest);
  }

  return page;
}
