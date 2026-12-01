import { describe, expect, test } from "bun:test";
import { render, renderMdx } from "./render";

const count = (html: string, needle: string): number => html.split(needle).length - 1;

describe("インライン脚注 ^[...]", () => {
  test("本文の参照と末尾の定義になる", async () => {
    const html = await render("本文^[脚注の中身]です。");

    expect(html).toContain("data-footnote-ref");
    expect(html).toContain("脚注の中身");
    expect(html).toContain('<section data-footnotes class="footnotes">');
    expect(html).not.toContain("^[");
  });

  test("脚注の中の強調とリンクを保つ", async () => {
    const html = await render("本文^[インラインの*脚注*と[リンク](https://example.com)]です。");

    expect(html).toContain("<em>脚注</em>");
    expect(html).toContain('<a href="https://example.com">リンク</a>');
    expect(html).not.toContain("^[");
  });

  test("複数の脚注は現れた順に番号が付く", async () => {
    const html = await render("^[一つ目]と^[二つ目]");

    expect(count(html, "data-footnote-ref")).toBe(2);
    expect(html.indexOf("一つ目")).toBeLessThan(html.indexOf("二つ目"));
  });

  test("強調の中の脚注も参照になる", async () => {
    const html = await render("**太字^[中の注]**");

    expect(html).toContain("<strong>太字");
    expect(html).toContain("中の注");
    expect(html).not.toContain("^[");
  });

  test("脚注の中の強調を定義に移しても壊れない", async () => {
    const html = await render("^[前 **中** 後]");

    expect(html).toContain("前 <strong>中</strong> 後");
    expect(html).not.toContain("^[");
  });

  test("脚注の中の wikilink も解決される", async () => {
    const html = await render("本文^[[[Note]]と*強調*]です。", {
      wikiLinks: {
        resolve: (target) => (target === "Note" ? { href: "/Note/", kind: "note" } : undefined),
      },
    });

    expect(html).toContain('<a href="/Note/">Note</a>');
    expect(html).toContain("<em>強調</em>");
    expect(html).not.toContain("^[");
  });

  test("通常の GFM 脚注と混ぜても参照順に並ぶ", async () => {
    const html = await render("本文[^a]と^[インライン]。\n\n[^a]: 定義。");

    expect(count(html, "data-footnote-ref")).toBe(2);
    expect(html).toContain("定義。");
    expect(html).toContain("インライン");
    expect(html).not.toContain("^[");
  });

  test("既存の定義 ID と衝突しない", async () => {
    const html = await render("^[新規]\n\n[^inline-1]: 既存");

    expect(html).toContain('id="user-content-fn-inline-2"');
    expect(html).not.toContain("^[");
  });

  test("参照だけの [^inline-1] とも衝突しない", async () => {
    const html = await render("本文[^inline-1]と^[新規]");

    expect(html).toContain('id="user-content-fn-inline-2"');
  });

  test("エスケープした ^[ はそのまま残す", async () => {
    const html = await render("\\^[脚注ではない]");

    expect(html).toContain("^[脚注ではない]");
    expect(html).not.toContain("data-footnotes");
  });

  test("コードの中は変換しない", async () => {
    const inline = await render("`^[code]`");
    const block = await render("```\n^[code]\n```");

    expect(inline).toContain("<code>^[code]</code>");
    expect(block).toContain("^[code]");
    expect(block).not.toContain("data-footnotes");
  });

  test("リンクの中の ^[ は触らない", async () => {
    const html = await render("[^[リンクの中]](https://example.com)");

    expect(html).toContain("^[リンクの中]");
    expect(html).not.toContain("data-footnotes");
  });

  test("見出しの中は変換しない（目次と slug を汚さない）", async () => {
    const html = await render("## 見出し^[注]");

    expect(html).toContain("^[注]");
    expect(html).not.toContain("data-footnotes");
  });

  test("footnotes: false で無効にできる", async () => {
    const html = await render("本文^[注]です。", { footnotes: false });

    expect(html).toContain("^[注]");
    expect(html).not.toContain("data-footnotes");
  });

  test("MDX でも参照になる", async () => {
    const code = await renderMdx("本文^[注]です。");

    expect(code).toContain("data-footnote-ref");
    expect(code).toContain("注");
  });
});
