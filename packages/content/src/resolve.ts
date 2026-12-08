/**
 * レンダリング時の内部リンク解決。
 *
 * Markdown / MDX の wikilink と Cosense の内部リンクは、どちらも
 * 「ページへリンクする」「テキストにする」「未解決として検索へ送る」の
 * 3 つに落ちる。構文ごとの追加情報（埋め込みの種類など）は `Extra` で足す。
 */
export type ResolvedLink<Extra = object> =
  | ({ href: string } & Extra)
  | { text: true; label?: string }
  | { missing: true; label?: string };

/** 未解決リンクの既定の遷移先。 */
export function searchHref(target: string): string {
  return `/?q=${encodeURIComponent(target)}`;
}
