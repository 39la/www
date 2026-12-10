import { pageViewModel, type PageEntry } from "../content/pages";
import { OG_IMAGE } from "./image";

export { OG_FALLBACK_PATH, OG_IMAGE } from "./image";
export { ensureOgImage, ensureSiteOgImage, pruneOgCache, type CachedOgImage } from "./cache";
export { writeOgImages } from "./batch";

/**
 * ページの OG 画像の URL。ページと同じ場所に `og.webp` として置く。
 *
 * サイト共通の `/og.webp` は canonical を持たないページ（404 など）用。
 */
export function pageOgPath(entry: PageEntry): string {
  return `${pageViewModel(entry).path}og.${OG_IMAGE.extension}`;
}
