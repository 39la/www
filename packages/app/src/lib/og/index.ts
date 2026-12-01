import { createHash } from "node:crypto";
import type { PageEntry } from "../content/pages";
import { ogHtml, OG_RENDER_OPTIONS, RENDERER_FINGERPRINT } from "./render";

export { renderOgImage } from "./render";
export { ensureOgImage, pruneOgCache, type CachedOgImage } from "./cache";
export { writeOgImages } from "./batch";

/**
 * OGP 画像のファイル名。
 *
 * 実際に描画する HTML そのものと、描画オプション・レンダラ／フォントの実版から
 * 決まる。テンプレート・テーマ・サイト情報のどれを変えても URL が変わるので、
 * 手で上げる版は持たない。
 */
export function pageOgName(entry: PageEntry): string {
  return createHash("sha1")
    .update(ogHtml(entry))
    .update("\n")
    .update(JSON.stringify(OG_RENDER_OPTIONS))
    .update("\n")
    .update(RENDERER_FINGERPRINT)
    .digest("hex")
    .slice(0, 16);
}

export function pageOgPath(entry: PageEntry): string {
  return `/og/${pageOgName(entry)}.png`;
}
