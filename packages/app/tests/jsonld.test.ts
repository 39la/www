import { describe, expect, test } from "bun:test";
import type { Graph } from "schema-dts";
import { resolvePageMetadata } from "../src/lib/site";
import { buildJsonLd } from "../src/lib/output/jsonld";

function graph(value: Graph | undefined): Record<string, unknown>[] {
  return (value?.["@graph"] as unknown as Record<string, unknown>[]) ?? [];
}

describe("buildJsonLd", () => {
  test("Article の mainEntityOfPage が graph 内の WebPage を指す", () => {
    const metadata = resolvePageMetadata({
      title: "テスト",
      description: "説明",
      canonicalPath: "/test/",
      noindex: false,
      ogType: "article",
      ogImageAlt: "alt",
      source: "Scraps",
      publishedTime: "2026-01-01T00:00:00.000Z",
      modifiedTime: "2026-01-02T00:00:00.000Z",
    });
    const nodes = graph(buildJsonLd(metadata));
    const url = metadata.canonical;

    const webPage = nodes.find((node) => node["@type"] === "WebPage");
    const article = nodes.find((node) => node["@type"] === "Article");

    expect(webPage?.["@id"]).toBe(url);
    expect(webPage?.datePublished).toBe("2026-01-01T00:00:00.000Z");
    expect(article?.mainEntityOfPage).toEqual({ "@type": "WebPage", "@id": url });
    expect(article?.articleSection).toBe("Scraps");
  });

  test("WebSite に言語、記事に日付が入る", () => {
    const metadata = resolvePageMetadata({
      title: "テスト",
      description: "説明",
      canonicalPath: "/test/",
      noindex: false,
      ogType: "article",
      ogImageAlt: "alt",
      publishedTime: "2026-01-01T00:00:00.000Z",
    });
    const nodes = graph(buildJsonLd(metadata));

    expect(nodes.find((node) => node["@type"] === "WebSite")?.inLanguage).toBe("ja");
    expect(nodes.find((node) => node["@type"] === "Article")?.datePublished).toBe(
      "2026-01-01T00:00:00.000Z",
    );
  });

  test("website は WebPage を 1 つだけ出す", () => {
    const metadata = resolvePageMetadata({
      title: "トップ",
      description: "説明",
      canonicalPath: "/",
      noindex: false,
      ogType: "website",
      ogImageAlt: "alt",
    });
    const nodes = graph(buildJsonLd(metadata));

    expect(nodes.filter((node) => node["@type"] === "WebPage")).toHaveLength(1);
    expect(nodes.some((node) => node["@type"] === "Article")).toBe(false);
  });

  test("元記事は Article の citation に入る", () => {
    const sources = [
      "https://zenn.dev/saqula/articles/example",
      "https://qiita.com/saqula/items/example",
    ];
    const metadata = resolvePageMetadata({
      title: "テスト",
      description: "説明",
      canonicalPath: "/test/",
      noindex: false,
      ogType: "article",
      ogImageAlt: "alt",
      sources,
    });
    const nodes = graph(buildJsonLd(metadata));

    expect(nodes.find((node) => node["@type"] === "Article")?.citation).toEqual(sources);
  });

  test("canonical が無いページと noindex のページは JSON-LD を出さない", () => {
    expect(
      buildJsonLd(
        resolvePageMetadata({
          title: "404",
          description: "なし",
          noindex: true,
          ogType: "website",
          ogImageAlt: "alt",
        }),
      ),
    ).toBeUndefined();

    expect(
      buildJsonLd(
        resolvePageMetadata({
          title: "ランダム",
          description: "説明",
          canonicalPath: "/random/",
          noindex: true,
          ogType: "website",
          ogImageAlt: "alt",
        }),
      ),
    ).toBeUndefined();
  });
});
