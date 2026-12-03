import { pageViewModel, type PageEntry } from "../content/pages";
import { OG_IMAGE } from "./image";
import { ogHtml, ogNameForHtml } from "./render";

export { OG_FALLBACK_PATH, OG_IMAGE } from "./image";
export { renderOgImage } from "./render";
export { ensureOgImage, ensureSiteOgImage, pruneOgCache, type CachedOgImage } from "./cache";
export { writeOgImages } from "./batch";

/**
 * OGP 画像のファイル名。
 *
 * 実際に描画する HTML そのものと、描画オプション・レンダラ／フォントの実版から
 * 決まる。テンプレート・テーマ・サイト情報のどれを変えても URL が変わるので、
 * 手で上げる版は持たない。
 */
export function pageOgName(entry: PageEntry): string {
  return ogNameForHtml(ogHtml(entry));
}

/**
 * ページの OG 画像の URL。ページと同じ場所に `og.webp` として置く。
 *
 * サイト共通の `/og.webp` は canonical を持たないページ（404 など）用。
 */
export function pageOgPath(entry: PageEntry): string {
  return `${pageViewModel(entry).path}og.${OG_IMAGE.extension}`;
}
