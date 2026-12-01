/*
 * 要約（meta description / og:description）の仕上げ。
 *
 * Cosense の URL ブロックや Markdown の裸 URL は、そのまま要約にすると
 * `https://...` で始まる description になる。検索結果やカードでは意味が
 * ないので、生成した要約からだけ落とす（frontmatter の summary は尊重する）。
 */

const BARE_URL = /https?:\/\/\S+/giu;

/** 裸の URL を空白にし、連続する空白を畳む。 */
export function stripBareUrls(text: string): string {
  return text.replace(BARE_URL, " ").replace(/\s+/g, " ").trim();
}
