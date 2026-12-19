import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  articleDescriptor,
  buildPageGraph,
  isReservedOutputPath,
  loadPages,
  openGraphLocale,
  resolvePageMetadata,
  type Page,
  type SiteConfig,
  type SiteInfo,
} from "../src";

const roots: string[] = [];

afterAll(async () => {
  await Promise.all(roots.map((dir) => rm(dir, { recursive: true, force: true })));
});

const site: SiteInfo = {
  url: "https://example.com",
  name: "Example",
  description: "desc",
  author: "me",
  locale: "en-US",
  ogImage: "/card.png",
};

function samplePage(overrides: Partial<Page> = {}): Page {
  return {
    source: "# T",
    body: "# T",
    data: {},
    filePath: "/content/t.md",
    relativePath: "t.md",
    path: "/t/",
    url: "https://example.com/t/",
    sourceUrl: "https://example.com/t/index.md",
    title: "T",
    titleFromBody: true,
    slug: "t",
    rawName: "t.md",
    extension: "md",
    format: "markdown",
    section: "notes",
    visibility: { build: true, unlisted: false, noindex: false, links: "resolve", media: "show" },
    redactedLines: 0,
    summary: "summary",
    ...overrides,
  } as Page;
}

describe("サイト設定の注入", () => {
  test("設定ファイル無しでも config を渡して読み込める", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "saqula-site-"));
    roots.push(root);
    await mkdir(path.join(root, "content"), { recursive: true });
    await writeFile(path.join(root, "content", "hello.md"), "# Hello\n\nbody\n");

    const config: SiteConfig = {
      site: {
        url: "https://notes.example",
        name: "Notes",
        description: "my notes",
        author: "alice",
        locale: "en",
      },
      content: { sources: [{ name: "notes", dir: "content" }] },
    };
    const result = await loadPages(root, { config });

    expect(result.errors).toEqual([]);
    expect(result.pages.map((page) => page.title)).toEqual(["Hello"]);
    expect(result.siteName).toBe("Notes");
    expect(result.siteLocale).toBe("en");
  });

  test("ロケールと OG 画像の既定を SiteInfo から解決する", () => {
    const metadata = resolvePageMetadata(site, {
      title: "T",
      description: "D",
      canonicalPath: "/t/",
      noindex: false,
      ogType: "article",
      ogImageAlt: "alt",
    });

    expect(metadata.openGraph?.locale).toBe("en_US");
    expect(metadata.openGraph?.image).toBe("https://example.com/card.png");
    expect(openGraphLocale("fr")).toBe("fr");
    expect(openGraphLocale("fr-CA")).toBe("fr_CA");
  });

  test("記事の説明文と slash ページ扱いを差し替えられる", () => {
    const page = samplePage({ section: "slashpages", summary: "" });
    const defaultDescriptor = articleDescriptor(page, site);
    expect(defaultDescriptor.metadata.description).toContain("のページです。");

    const custom = articleDescriptor(page, site, {
      slashSection: null,
      copy: {
        article: ({ title, siteName }) => `${title} on ${siteName}`,
        articleWithSection: ({ title, siteName, section }) =>
          `${title} in ${section} on ${siteName}`,
      },
    });
    expect(custom.metadata.openGraph?.type).toBe("article");
    expect(custom.metadata.description).toBe("T in Slashpages on Example");
  });

  test("予約ルートに追加のパスを指定できる", () => {
    expect(isReservedOutputPath("/og.webp/x")).toBe(true);
    expect(isReservedOutputPath("/custom/x")).toBe(false);
    expect(isReservedOutputPath("/custom/x", ["custom"])).toBe(true);
  });

  test("ページグラフの純粋なビルダーを公開している", () => {
    const graph = buildPageGraph([
      { id: "a", entry: { name: "A" }, links: ["b"] },
      { id: "b", entry: { name: "B" }, links: ["a", "a"] },
    ]);

    expect(graph.nodes.get("a")?.neighbors).toEqual([{ name: "B" }]);
    expect(graph.nodes.get("b")?.incomingIds).toEqual(["a"]);
    expect(graph.nodes.get("b")?.outgoingIds).toEqual(["a"]);
  });
});
