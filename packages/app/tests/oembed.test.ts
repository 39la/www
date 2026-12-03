import { describe, expect, test } from "bun:test";
import { oembedPath, siteOembed } from "../src/lib/output/oembed";

describe("oembedPath", () => {
  test("トップは /oembed.json", () => {
    expect(oembedPath("/")).toBe("/oembed.json");
  });

  test("ページは /oembed/<slug>.json", () => {
    expect(oembedPath("/foo/")).toBe("/oembed/foo.json");
    expect(oembedPath("/foo/bar/")).toBe("/oembed/foo/bar.json");
  });

  test("＃ などの route slug をそのまま保つ", () => {
    expect(oembedPath("/＃プロセカ/")).toBe("/oembed/＃プロセカ.json");
  });
});

describe("siteOembed", () => {
  test("Discord が使う link レスポンス", () => {
    const data = siteOembed();

    expect(data.version).toBe("1.0");
    expect(data.type).toBe("link");
    expect(data.provider_name).toBe("saqula");
    expect(data.provider_url).toBe("https://saqu.la/");
    expect(data.author_url).toBe("https://saqu.la/about/");
    expect(data.thumbnail_url).toBe("https://saqu.la/og.webp");
    expect(data.thumbnail_width).toBe(1200);
    expect(data.thumbnail_height).toBe(630);
    expect(data.cache_age).toBe(86400);
  });
});
