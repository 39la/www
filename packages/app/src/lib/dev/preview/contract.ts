/**
 * dev プレビューの切り替え契約。
 *
 * サーバー（middleware / integration）とクライアント（dev toolbar / head script）の
 * 両方から読むので、Node API を持たないこのファイルに定数だけを置く。
 */

/** 2 つのプレビュー。 */
export type PreviewMode = "all" | "visibility";

/**
 * `all`: `.contentignore` を通ったコンテンツを、visibility を適用せずすべて見せる。
 * `visibility`: 本番ビルドと同じ条件で visibility を適用する。
 */
export const PREVIEW_MODES: readonly PreviewMode[] = ["all", "visibility"];

/** `<html>` に付ける属性。CSS と dev toolbar が現在のモードを読む。 */
export const PREVIEW_ATTRIBUTE = "data-preview-mode";

/** dev toolbar からモードを変えるための、dev 専用エンドポイント。 */
export const PREVIEW_ENDPOINT = "/__www-preview/mode";

/**
 * 起動直後のモード。
 *
 * dev は「書いたものを全部見る」を既定にする。`visibility` に切り替えると
 * 本番ビルドと同じ出力条件を確認できる。
 */
export const DEFAULT_PREVIEW_MODE: PreviewMode = "all";

export function isPreviewMode(value: unknown): value is PreviewMode {
  return value === "all" || value === "visibility";
}
