import { describe, expect, test } from "bun:test";
import { prepareOxSource, transformOxDialects, type OxMarkdownNode } from "../src/ox";

function textNodes(node: OxMarkdownNode): string[] {
  if (node.type === "text" && typeof node.value === "string") return [node.value];
  return (node.children ?? []).flatMap(textNodes);
}

function htmlValues(node: OxMarkdownNode): string[] {
  const own = node.type === "html" && typeof node.value === "string" ? [node.value] : [];
  return [...own, ...(node.children ?? []).flatMap(htmlValues)];
}

describe("ox-content アダプタ", () => {
  test("コンテナを共通の HTML 契約に展開する", () => {
    const prepared = prepareOxSource(
      ":::message alert\n警告\n:::\n\n:::details タイトル\n中身\n:::\n\n:::foo\n未知\n:::\n",
    );

    expect(prepared.warnings).toEqual(["未対応の :::foo です。内容をそのまま出力します。"]);
    expect(prepared.source).toContain('<aside class="message message-alert">');
    expect(prepared.source).toContain('<details class="details"><summary>タイトル</summary>');
    expect(prepared.source).toContain('<div class="details-content">');
    expect(prepared.source).toContain('<div class="directive directive-unknown directive-foo">');
    expect(prepared.source).not.toContain(":::");
  });

  test("containers: false では中身だけを残す", () => {
    const prepared = prepareOxSource(":::message\n中身\n:::\n", { containers: false });
    expect(prepared.source).not.toContain("<aside");
    expect(prepared.source).toContain("中身");
    expect(prepared.source).not.toContain(":::");
  });

  test("分割されたテキストをまとめて callout と wikilink を変換する", () => {
    const ast: OxMarkdownNode = {
      type: "root",
      children: [
        {
          type: "blockquote",
          children: [
            {
              type: "paragraph",
              children: [
                { type: "text", value: "[" },
                { type: "text", value: "!NOTE]" },
                { type: "text", value: "\n本文" },
              ],
            },
          ],
        },
        {
          type: "paragraph",
          children: [
            { type: "text", value: "[" },
            { type: "text", value: "[Note]] と [" },
            { type: "text", value: "[Missing]]" },
          ],
        },
      ],
    };

    const output = transformOxDialects(ast, {
      wikiLinks: { resolve: (target) => (target === "Note" ? { href: "/Note/" } : undefined) },
    });
    const html = htmlValues(output).join("");
    const text = textNodes(output).join("");

    expect(html).toContain('<aside class="callout callout-note">');
    expect(html).toContain('<p class="callout-title">');
    expect(html).toContain('<a href="/?q=Missing" class="is-missing">');
    expect(JSON.stringify(output)).toContain('"url":"/Note/"');
    expect(text).toContain("Note");
    expect(text).toContain("本文");
  });

  test("画像埋め込みのサイズを属性に変換する", () => {
    const ast: OxMarkdownNode = {
      type: "root",
      children: [{ type: "paragraph", children: [{ type: "text", value: "![[img.png|300]]" }] }],
    };
    const output = transformOxDialects(ast, {
      wikiLinks: {
        resolve: (target) =>
          target === "img.png" ? { href: "/img.png", kind: "attachment" } : undefined,
      },
    });

    expect(htmlValues(output).join("")).toBe('<img src="/img.png" alt="" width="300">');
  });
});
