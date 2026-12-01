import type { MiddlewareHandler } from "astro";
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
export const onRequest: MiddlewareHandler = async (_context, next) => {
  const response = await next();
  const contentType = response.headers.get("content-type") ?? "";

  if (!contentType.includes("text/html") || !response.body) return response;

  const mode = previewMode();
  let html = await response.text();

  if (mode === "visibility") {
    const stripped = stripHiddenFragments(html);
    html = removeHiddenTocEntries(stripped.html, stripped.hiddenHeadingIds);
  }

  const headers = new Headers(response.headers);
  // 本文を差し替えるので、元の Content-Length は使えない。
  headers.delete("content-length");

  return new Response(injectPreviewMode(html, mode), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};
