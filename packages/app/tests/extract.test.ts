import { describe, expect, test } from "bun:test";
import { extractMarkdownLinks } from "../src/lib/links/extract";

describe("extractMarkdownLinks", () => {
  test("wiki と Markdown リンクを区別する", () => {
    const links = extractMarkdownLinks("[[Foo]] [Example](https://example.com)", "markdown");

    expect(links.edges).toEqual([
      expect.objectContaining({ kind: "wiki", target: "Foo" }),
      expect.objectContaining({ kind: "markdown", href: "https://example.com" }),
    ]);
  });

  test("URL だけの段落と tight list を拾う", () => {
    const links = extractMarkdownLinks(
      "https://a.example\n\n- https://b.example\n\n文章 https://c.example\n",
      "markdown",
    );

    expect(links.urlBlocks).toEqual([["https://a.example"], ["https://b.example"]]);
  });

  test("引用と脚注の URL はカード対象にしない", () => {
    const links = extractMarkdownLinks(
      "> https://quote.example\n\n[^1]\n\n[^1]: https://note.example\n",
      "markdown",
    );

    expect(links.urlBlocks).toEqual([]);
  });

  test("MDX の静的 JSX はリンクとして拾い、動的 href は issue にする", () => {
    const links = extractMarkdownLinks(
      '<a href="https://static.example">static</a>\n\n<a href={info.path}>dynamic</a>\n',
      "mdx",
    );

    expect(links.edges).toEqual([
      expect.objectContaining({ kind: "markdown", href: "https://static.example" }),
    ]);
    expect(links.issues).toEqual([expect.objectContaining({ kind: "dynamic-jsx" })]);
  });

  test("生 HTML のアンカーは issue にする", () => {
    const links = extractMarkdownLinks('<a href="https://raw.example">raw</a>\n', "markdown");

    expect(links.issues).toEqual([
      expect.objectContaining({ kind: "raw-html", target: "https://raw.example" }),
    ]);
  });
});
