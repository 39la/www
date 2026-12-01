import type { MiddlewareHandler } from "astro";
import { rewriteHtmlImages } from "./html";

/**
 * dev の HTML 応答を通りがけに書き換える。
 *
 * 本番は `astro:build:done` が同じ処理を dist の HTML に対して行う。
 * レンダラごとに画像の処理を足すのではなく、出力された `<img>` を
 * 一箇所で見るための dev 側の入口。
 */
export const onRequest: MiddlewareHandler = async (_context, next) => {
  const response = await next();
  const contentType = response.headers.get("content-type") ?? "";

  if (!contentType.includes("text/html") || !response.body) return response;

  const html = await response.text();
  const rewritten = await rewriteHtmlImages(html);

  const headers = new Headers(response.headers);
  // 本文を差し替えるので、元の Content-Length は使えない。
  headers.delete("content-length");

  return new Response(rewritten.html, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};
