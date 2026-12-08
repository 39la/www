import { mdxToMdast, markdownToMdast } from "satteri";
import { extractMarkdownLinksFromTree, type ExtractedLinks } from "./extract";

export type { ExtractedLinks } from "./extract";

/**
 * Markdown / MDX のリンクを、描画と同じ Sätteri の mdast から抽出する。
 *
 * Sätteri に依存するのはこのファイルだけ。mdast からの抽出は `extract.ts` が
 * Sätteri を知らずに行う。
 */
export function extractMarkdownLinks(source: string, format: "markdown" | "mdx"): ExtractedLinks {
  const tree =
    format === "mdx"
      ? mdxToMdast(source, { features: { wikilinks: true, directive: true } })
      : markdownToMdast(source, { features: { wikilinks: true, directive: true } });

  return extractMarkdownLinksFromTree(tree, source);
}
