/**
 * content store の更新回数。
 *
 * loader が sync を完了するたびに増やし、ページ一覧・翻訳・リンクグラフの
 * キャッシュを無効化する。dev では編集のたびに、build では最初の sync で
 * 一度だけ増える。
 */
let version = 0;

export function contentVersion(): number {
  return version;
}

export function bumpContentVersion(): void {
  version += 1;
}
