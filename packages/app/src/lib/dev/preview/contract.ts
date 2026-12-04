/**
 * dev プレビューの切り替え契約。
 *
 * サーバー（middleware / integration）とクライアント（dev toolbar / head script）の
 * 両方から読むので、Node API を持たないこのファイルに定数だけを置く。
 */

/** 2 つのプレビュー。 */
export const PREVIEW_MODES = ["all", "visibility"] as const;
export type PreviewMode = (typeof PREVIEW_MODES)[number];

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

export const PREVIEW_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 5c-5.5 0-9.6 4.5-10.9 6.4a1 1 0 0 0 0 1.2C2.4 14.5 6.5 19 12 19s9.6-4.5 10.9-6.4a1 1 0 0 0 0-1.2C21.6 9.5 17.5 5 12 5Zm0 12c-4 0-7.3-3.1-8.7-5 1.4-1.9 4.7-5 8.7-5s7.3 3.1 8.7 5c-1.4 1.9-4.7 5-8.7 5Zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 4a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>`;

export function isPreviewMode(value: unknown): value is PreviewMode {
  return PREVIEW_MODES.some((mode) => mode === value);
}
