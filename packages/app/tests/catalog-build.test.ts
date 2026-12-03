import { describe, expect, test } from "bun:test";
import { createPageCatalog, resolvePageSet } from "../src/lib/content/catalog-build";
import type { PageEntry } from "../src/lib/content/pages";

function entry(
  collection: "pages" | "cosense",
  name: string,
  overrides: Record<string, unknown> = {},
): PageEntry {
  return {
    collection,
    id: `${collection}/${name}`,
    filePath: `virtual/${name}`,
    body: `# ${name}\n`,
    data: {},
    ...overrides,
  } as unknown as PageEntry;
}

describe("createPageCatalog", () => {
  test("パス・slug・タイトル・ファイル名で解決する", () => {
    const catalog = createPageCatalog([
      entry("pages", "dir/Alpha.md", { data: { slug: "alpha" } }),
      entry("cosense", "01_diary/Beta.csn", { body: "Beta\n本文" }),
    ]);

    expect(catalog.resolve("/alpha/", "href").kind).toBe("page");
    expect(catalog.resolve("alpha", "wiki").kind).toBe("page");
    expect(catalog.resolve("Beta", "cosense").kind).toBe("page");
    expect(catalog.resolve("dir/Alpha", "wiki").kind).toBe("page");
  });

  test("形式を拡張子から決める", () => {
    const catalog = createPageCatalog([
      entry("pages", "a.mdx"),
      entry("cosense", "b.csn"),
      entry("pages", "c.ln", { body: "" }),
    ]);

    expect(catalog.pages.map((page) => page.format)).toEqual(["mdx", "cosense", "link"]);
  });
});

describe("resolvePageSet", () => {
  test("同じ URL のページは 1 つに畳む", () => {
    const kept = resolvePageSet([
      entry("cosense", "same.csn", { body: "same\n本文" }),
      entry("pages", "same.md"),
    ]);

    expect(kept).toHaveLength(1);
    expect(kept[0]!.collection).toBe("pages");
  });

  test("非公開ページは公開ページを隠さない", () => {
    const kept = resolvePageSet([
      entry("pages", "same.md", { data: { visibility: { build: false } } }),
      entry("cosense", "same.csn", { body: "same\n本文" }),
    ]);

    expect(kept).toHaveLength(1);
    expect(kept[0]!.collection).toBe("cosense");
  });
});
