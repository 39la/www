import { readFile } from "node:fs/promises";
import { pageExtension, pageLanguage, type PageEntry } from "../pages";
import { pageUrl } from "../site";

/** 生データのレスポンス。`.md` / `.mdx` は Markdown、`.csn` はプレーンテキスト。 */
export async function rawResponse(entry: PageEntry): Promise<Response> {
  const contentType =
    pageExtension(entry) === "csn" ? "text/plain; charset=utf-8" : "text/markdown; charset=utf-8";
  const body = entry.filePath ? await readFile(entry.filePath, "utf8") : (entry.body ?? "");

  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Content-Language": pageLanguage(entry),
      // 生データは HTML ページの別表現。canonical は HTML 側を指す。
      Link: `<${pageUrl(entry)}>; rel="canonical"`,
    },
  });
}
