import type { PageCatalog } from "@saqula/content/catalog";
import { entryPath, isLinkPage, pageInfo, type PageEntry } from "./page-info";
import { findLinkProblems } from "@saqula/content/links";
import { extractMarkdownLinks } from "../links/extract";

/**
 * `.md` の生 HTML `<a>` を禁止する。生 HTML は hast の `<a>` にならず、
 * 外部属性もリンクグラフも適用されない。`.mdx` の JSX は対象外。
 */
export function assertNoRawHtmlLinks(entries: readonly PageEntry[]): void {
  const problems: string[] = [];

  for (const entry of entries) {
    const info = pageInfo(entry);
    if (info.extension !== "md") continue;

    const body = info.visibleBody;
    if (!/<a\b/i.test(body)) continue;

    for (const issue of extractMarkdownLinks(body, "markdown").issues) {
      if (issue.kind === "raw-html") {
        problems.push(`${entryPath(entry)}: ${issue.target}`);
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(
      [
        "[links] .md の生 HTML <a> は使えません。Markdown リンクに直してください。",
        ...problems.map((problem) => `  - ${problem}`),
      ].join("\n"),
    );
  }
}

/** `.ln` の移動先が実在するかを確かめる。 */
export function assertLinkTargets(
  entries: readonly PageEntry[],
  catalog: PageCatalog<PageEntry>,
): void {
  const links = entries.filter(isLinkPage).filter((entry) => pageInfo(entry).visibility.build);
  if (links.length === 0) return;

  const problems = findLinkProblems(
    links.map((entry) => {
      const info = pageInfo(entry);
      return { source: entryPath(entry), self: info.slug, target: entry.data.target };
    }),
    (target) => {
      const resolution = catalog.resolve(target, "alias");
      return resolution.kind === "page" ? resolution.page.path : undefined;
    },
  );

  if (problems.length > 0) {
    throw new Error(
      [
        "[content] .ln の移動先を解決できません",
        ...problems.map((problem) => `  - ${problem}`),
        "  slug はページの slug です（frontmatter の slug があればそれ）。パスやブラケットは書きません。",
      ].join("\n"),
    );
  }
}
