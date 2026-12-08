import { describe, expect, test } from "bun:test";
import { describePage } from "../src/content/describe-page";
import { includeForFormats, pageFormat } from "@saqula/content";

describe("pageFormat", () => {
  test("拡張子から形式を決める", () => {
    expect(pageFormat("a/b.md")).toBe("markdown");
    expect(pageFormat("a/b.mdx")).toBe("mdx");
    expect(pageFormat("a/b.csn")).toBe("cosense");
    expect(pageFormat("a/b.ln")).toBe("link");
    expect(pageFormat("a/b.txt")).toBeUndefined();
    expect(pageFormat("a/b")).toBeUndefined();
  });
});

describe("describePage", () => {
  test("本文の見出し > frontmatter > ファイル名の順でタイトルを決める", () => {
    const heading = describePage({
      filePath: "dir/a.md",
      body: "# 見出し\n",
      data: { title: "FM" },
    });
    const frontmatter = describePage({ filePath: "dir/a.md", body: "本文", data: { title: "FM" } });
    const fallback = describePage({ filePath: "dir/ファイル名.md", body: "本文", data: {} });

    expect(heading.title).toBe("見出し");
    expect(heading.titleFromBody).toBe(true);
    expect(frontmatter.title).toBe("FM");
    expect(frontmatter.titleFromBody).toBe(false);
    expect(fallback.title).toBe("ファイル名");
  });

  test("Cosense は 1 行目をタイトルにする", () => {
    const page = describePage({
      filePath: "dir/a.csn",
      body: "1 行目\n2 行目",
      data: { title: "FM" },
    });

    expect(page.format).toBe("cosense");
    expect(page.extension).toBe("csn");
    expect(page.title).toBe("1 行目");
    expect(page.titleFromBody).toBe(true);
  });

  test(".ln は本文の見出しをタイトルにしない", () => {
    const page = describePage({ filePath: "old.ln", body: "target", data: { title: "旧" } });

    expect(page.format).toBe("link");
    expect(page.extension).toBe("ln");
    expect(page.title).toBe("旧");
  });

  test("slug は frontmatter を優先し、前後の / を落として NFC に揃える", () => {
    const page = describePage({
      filePath: "dir/a.md",
      relativePath: "dir/a.md",
      body: "",
      data: { slug: "/名前/" },
    });

    expect(page.stem).toBe("a");
    expect(page.slug).toBe("名前".normalize("NFC"));
    expect(page.routeSlug).toBe("名前".normalize("NFC"));
    expect(page.path).toBe(`/${"名前".normalize("NFC")}/`);
    expect(page.stems).toEqual(["a", "dir/a"]);
  });

  test("予約文字は URL とファイル名で使える文字に置き換える", () => {
    const page = describePage({ filePath: "a.md", body: "", data: { slug: "a#b?c%d" } });

    expect(page.path).toBe("/a＃b？c％d/");
  });

  test("形式を判定できないファイルはエラー", () => {
    expect(() => describePage({ filePath: "a.txt", body: "", data: {} })).toThrow();
  });
});

test("includeForFormats は形式ごとの既定 glob を返す", () => {
  expect(includeForFormats(["markdown", "link"])).toEqual(["**/*.{md,mdx}", "**/*.ln"]);
});
