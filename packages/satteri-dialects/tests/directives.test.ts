import { describe, expect, test } from "bun:test";
import { render, renderMdx } from "./render";

describe("directive の取りこぼし", () => {
  test("text directive の中身を落とさない", async () => {
    const html = await render("本文 :note[大事] です");

    expect(html).toContain("大事");
    expect(html).toContain("本文");
  });

  test("leaf directive の中身を落とさない", async () => {
    const html = await render("::leaf[題]\n中身\n");

    expect(html).toContain("題");
    expect(html).toContain("中身");
  });

  test("containers: false でも ::: の中身を落とさない", async () => {
    const html = await render(":::message\n中身\n:::", { containers: false });

    expect(html).toContain("中身");
  });
});

describe("MDX", () => {
  test("MDX でも ::: の中身を落とさない", async () => {
    const code = await renderMdx(":::message\n大事な本文\n:::");

    expect(code).toContain("大事な本文");
  });

  test("MDX でも wikilink の URL を解決する", async () => {
    const code = await renderMdx("[[Note]]", {
      wikiLinks: {
        resolve: (target) => (target === "Note" ? { href: "/Note/" } : undefined),
      },
    });

    expect(code).toContain("/Note/");
  });

  test("MDX の callout は触らない", async () => {
    const code = await renderMdx("> [!note] 題\n> 本文");

    expect(code).toContain("[!note]");
    expect(code).toContain("本文");
  });
});
