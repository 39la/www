import { describe, expect, test } from "bun:test";
import { resolvePageMetadata } from "../src/lib/site";

describe("resolvePageMetadata", () => {
  test("article は section と日付を OGP に出す", () => {
    const metadata = resolvePageMetadata({
      title: "テスト",
      description: "説明",
      canonicalPath: "/test/",
      noindex: false,
      ogType: "article",
      ogImageAlt: "alt",
      source: "Scraps",
      sources: ["https://zenn.dev/saqula/articles/example"],
      publishedTime: "2026-01-01T00:00:00.000Z",
      modifiedTime: "2026-01-02T00:00:00.000Z",
      oembed: "https://saqu.la/oembed/test.json",
    });

    expect(metadata.openGraph?.section).toBe("Scraps");
    expect(metadata.sources).toEqual(["https://zenn.dev/saqula/articles/example"]);
    expect(metadata.oembed).toBe("https://saqu.la/oembed/test.json");
    expect(metadata.openGraph?.publishedTime).toBe("2026-01-01T00:00:00.000Z");
    expect(metadata.openGraph?.modifiedTime).toBe("2026-01-02T00:00:00.000Z");
  });

  test("website は記事用のフィールドを出さない", () => {
    const metadata = resolvePageMetadata({
      title: "トップ",
      description: "説明",
      canonicalPath: "/",
      noindex: false,
      ogType: "website",
      ogImageAlt: "alt",
      source: "Slashpages",
      sources: ["https://zenn.dev/saqula/articles/example"],
      publishedTime: "2026-01-01T00:00:00.000Z",
      modifiedTime: "2026-01-02T00:00:00.000Z",
    });

    expect(metadata.openGraph?.section).toBeUndefined();
    expect(metadata.sources).toBeUndefined();
    expect(metadata.openGraph?.publishedTime).toBeUndefined();
    expect(metadata.openGraph?.modifiedTime).toBeUndefined();
    expect(metadata.oembed).toBeUndefined();
  });
});
