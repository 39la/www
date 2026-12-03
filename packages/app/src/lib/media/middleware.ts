import { htmlResponse } from "../html-response";
import { rewriteHtmlImages } from "./html";

/**
 * dev の HTML 応答を通りがけに書き換える。
 *
 * 本番は `astro:build:done` が同じ処理を dist の HTML に対して行う。
 * レンダラごとに画像の処理を足すのではなく、出力された `<img>` を
 * 一箇所で見るための dev 側の入口。
 */
export const onRequest = htmlResponse(async (html) => (await rewriteHtmlImages(html)).html);
