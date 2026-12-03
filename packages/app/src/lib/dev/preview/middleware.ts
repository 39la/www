import { htmlResponse } from "../../html-response";
import { injectPreviewMode, removeHiddenTocEntries, stripHiddenFragments } from "./html";
import { previewMode } from "./state";

/**
 * dev の HTML に現在のプレビューモードを焼き込み、visibility モードでは
 * 非表示区間を DOM から取り除く。
 *
 * ページ側は prerender 扱いで cookie を読めないので、リクエストごとに
 * `<html data-preview-mode="...">` を差し替える。head に差し込む inline script と
 * dev toolbar はこの属性だけを見ればよい。
 *
 * 本番ビルドではこの middleware 自体を積まない。
 */
export const onRequest = htmlResponse((html) => {
  const mode = previewMode();

  if (mode !== "visibility") return injectPreviewMode(html, mode);

  const stripped = stripHiddenFragments(html);
  return injectPreviewMode(removeHiddenTocEntries(stripped.html, stripped.hiddenHeadingIds), mode);
});
