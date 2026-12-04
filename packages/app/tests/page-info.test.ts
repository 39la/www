import { describe, expect, test } from "bun:test";
import { pageInfo, pageViewModel } from "../src/lib/content/page-info";
import type { ContentPageEntry } from "../src/lib/content/pages";

function entry(overrides: Record<string, unknown> = {}): ContentPageEntry {
  return {
    collection: "pages",
    id: "id",
    filePath: "virtual/a.md",
    body: "本文です。",
    data: {},
    ...overrides,
  } as unknown as ContentPageEntry;
}

describe("pageInfo", () => {
  test("パスと出力ファイル名を派生する", () => {
    const info = pageInfo(entry({ filePath: "virtual/Hello.md", data: { slug: "/greet/" } }));

    expect(info.title).toBe("Hello");
    expect(info.slug).toBe("greet");
    expect(info.path).toBe("/greet/");
    expect(info.extension).toBe("md");
    expect(info.format).toBe("markdown");
    expect(info.sourcePath).toBe("/greet/index.md");
    expect(info.rawName).toBe("greet.md");
    expect(info.url).toBe("https://example.com/greet/");
  });

  test("MDX は拡張子と形式を分けて持つ", () => {
    const info = pageInfo(entry({ filePath: "virtual/a.mdx", body: "" }));

    expect(info.extension).toBe("mdx");
    expect(info.format).toBe("mdx");
  });

  test("section が無ければ pages", () => {
    expect(pageInfo(entry()).section).toBe("pages");
    expect(pageInfo(entry({ data: { section: "01_diary" } })).section).toBe("01_diary");
  });

  test("要約は frontmatter を優先し、無ければ本文から作る", () => {
    expect(pageInfo(entry({ body: "本文です。" })).summary).toBe("本文です。");
    expect(pageInfo(entry({ data: { summary: "明示" } })).summary).toBe("明示");
    expect(pageInfo(entry({ body: "本文", data: { title: "本文" } })).summary).toBeUndefined();
  });

  test("サムネイルは frontmatter か本文の最初の画像", () => {
    expect(pageInfo(entry({ data: { thumbnail: "https://example.com/a.png" } })).thumbnail).toBe(
      "https://example.com/a.png",
    );
    expect(pageInfo(entry({ body: "![](https://example.com/b.png)" })).thumbnail).toBe(
      "https://example.com/b.png",
    );
    expect(
      pageInfo(entry({ body: "![](https://example.com/icon.svg)" })).thumbnail,
    ).toBeUndefined();
    expect(
      pageInfo(entry({ data: { thumbnail: "javascript:alert(1)" } })).thumbnail,
    ).toBeUndefined();
  });

  test("可視性は frontmatter を正規化する", () => {
    const info = pageInfo(entry({ data: { visibility: { build: false } } }));

    expect(info.visibility.build).toBe(false);
    expect(info.visibility.index).toBe(false);
  });

  test("Cosense は 1 行目をタイトルにする", () => {
    const info = pageInfo(
      entry({
        collection: "cosense",
        filePath: "virtual/a.csn",
        body: "1 行目\n本文",
      }),
    );

    expect(info.title).toBe("1 行目");
    expect(info.format).toBe("cosense");
    expect(info.extension).toBe("csn");
  });
});

describe("pageViewModel", () => {
  test("表示形をまとめ、要約が無ければ空文字にする", () => {
    const view = pageViewModel(entry({ body: "本文", data: { title: "本文" } }));

    expect(view.title).toBe("本文");
    expect(view.summary).toBe("");
    expect(view.url).toBe("https://example.com/a/");
    expect(view.extension).toBe("md");
  });
});
