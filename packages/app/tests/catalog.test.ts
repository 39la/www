import { describe, expect, test } from "bun:test";
import { PageCatalog, type CatalogPage } from "../src/lib/content/catalog";
import type { Visibility } from "@saqula/astro-visibility";

const visible: Visibility = {
  build: true,
  index: true,
  noindex: false,
  links: "resolve",
  media: "show",
};

function page(
  overrides: Partial<CatalogPage<number>> & Pick<CatalogPage<number>, "id">,
): CatalogPage<number> {
  return {
    entry: Number(overrides.id),
    filePath: `content/${overrides.id}.md`,
    slug: overrides.id,
    path: `/${overrides.id}/`,
    title: overrides.id,
    format: "markdown",
    stems: [overrides.id],
    visibility: visible,
    ...overrides,
  };
}

describe("PageCatalog", () => {
  test("wiki はパス・ファイル名・タイトル・slug の順で解決する", () => {
    const catalog = new PageCatalog([
      page({ id: "a", title: "Alpha", stems: ["a", "dir/a"] }),
      page({ id: "b", title: "Bee", slug: "b-slug" }),
    ]);

    expect(catalog.resolve("dir/a", "wiki").kind).toBe("page");
    expect(catalog.resolve("Alpha", "wiki").kind).toBe("page");
    expect(catalog.resolve("b-slug", "wiki").kind).toBe("page");
    expect(catalog.resolve("/b/", "wiki").kind).toBe("page");
  });

  test("cosense はタイトル優先", () => {
    const catalog = new PageCatalog([
      page({ id: "a", title: "Title", stems: ["stem"] }),
      page({ id: "b", title: "Other", stems: ["Title"] }),
    ]);

    const resolution = catalog.resolve("Title", "cosense");
    expect(resolution.kind).toBe("page");
    expect(resolution.kind === "page" ? resolution.page.id : undefined).toBe("a");
  });

  test("href はパスだけを見る", () => {
    const catalog = new PageCatalog([page({ id: "a", title: "Alpha" })]);

    expect(catalog.resolve("/a/", "href").kind).toBe("page");
    expect(catalog.resolve("Alpha", "href").kind).toBe("missing");
  });

  test("alias は slug だけを見て、.ln は解決しない", () => {
    const catalog = new PageCatalog([
      page({ id: "a", title: "Alpha" }),
      page({ id: "old", format: "link", title: "old" }),
    ]);

    expect(catalog.resolve("a", "alias").kind).toBe("page");
    expect(catalog.resolve("old", "alias").kind).toBe("missing");
    expect(catalog.resolve("a", "wiki").kind).toBe("page");
    expect(catalog.resolve("old", "wiki").kind).toBe("missing");
  });

  test("可視性を解決に反映する", () => {
    const catalog = new PageCatalog([
      page({ id: "text", visibility: { ...visible, links: "text" } }),
      page({ id: "missing", visibility: { ...visible, links: "missing" } }),
      page({ id: "hidden", visibility: { ...visible, build: false } }),
    ]);

    expect(catalog.resolve("text", "wiki").kind).toBe("text");
    expect(catalog.resolve("missing", "wiki").kind).toBe("missing");
    expect(catalog.resolve("hidden", "wiki").kind).toBe("missing");
  });

  test("重複候補はタイトル一致を優先し、ambiguous を返す", () => {
    const catalog = new PageCatalog([
      page({ id: "csn", title: "same", stems: ["same"], format: "cosense" }),
      page({ id: "mdx", title: "Different", stems: ["same"] }),
    ]);

    const resolution = catalog.resolve("same", "wiki");
    expect(resolution.kind).toBe("page");
    if (resolution.kind !== "page") return;
    expect(resolution.page.id).toBe("csn");
    expect(resolution.ambiguous).toBe(true);
  });

  test("serialize / fromJSON で同じ解決結果になる", () => {
    const catalog = new PageCatalog([page({ id: "a", title: "Alpha" })]);
    const restored = PageCatalog.fromJSON(catalog.toJSON());

    expect(restored.resolve("Alpha", "wiki").kind).toBe("page");
  });
});
