import { readFile } from "node:fs/promises";
import { stringify as stringifyYaml } from "yaml";
import { splitFrontmatter } from "@saqula/content/frontmatter";
import { respond } from "../http/response";
import { pageInfo, pageRedactedBody, type PageEntry } from "../content/pages";
import { SITE_LANGUAGE } from "../site";

/** 生データのレスポンス。`.md` / `.mdx` は Markdown、`.csn` はプレーンテキスト。 */
export async function rawResponse(entry: PageEntry): Promise<Response> {
  const contentType =
    pageInfo(entry).extension === "csn"
      ? "text/plain; charset=utf-8"
      : "text/markdown; charset=utf-8";
  const original = entry.filePath ? await readFile(entry.filePath, "utf8") : (entry.body ?? "");
  const redacted = pageRedactedBody(entry);
  const output =
    redacted.removed > 0 ? `${redactedHeader(original, entry.filePath)}${redacted.body}` : original;

  return respond(output, {
    headers: {
      "Content-Type": contentType,
      "Content-Language": SITE_LANGUAGE,
      // 生データは HTML ページの別表現。canonical は HTML 側を指す。
      Link: `<${pageInfo(entry).url}>; rel="canonical"`,
      ...(redacted.removed > 0 ? { "X-Content-Redacted": "true" } : {}),
    },
  });
}

/**
 * 区間を隠した raw では、frontmatter の `visibility` も落とす。
 * 見出し名などの「何を隠したか」を出力に残さないため。
 */
function redactedHeader(original: string, filePath: string | undefined): string {
  const { data } = splitFrontmatter(original, filePath ?? "(raw)");
  const { visibility: _visibility, ...rest } = data;

  if (Object.keys(rest).length === 0) return "";

  return `---\n${stringifyYaml(rest).trimEnd()}\n---\n`;
}
