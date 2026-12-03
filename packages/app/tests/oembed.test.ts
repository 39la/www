import { describe, expect, test } from "bun:test";
import { oembedPath, siteOembed } from "../src/lib/output/oembed";
import { OG_FALLBACK_PATH, OG_IMAGE } from "../src/lib/og/image";
import { absoluteUrl, SITE_AUTHOR, SITE_NAME } from "../src/lib/site";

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
    expect(data.provider_name).toBe(SITE_NAME);
    expect(data.provider_url).toBe(absoluteUrl("/"));
    expect(data.author_name).toBe(SITE_AUTHOR);
    expect(data.author_url).toBe(absoluteUrl("/about/"));
    expect(data.title).toBe(SITE_NAME);
    expect(data.thumbnail_url).toBe(absoluteUrl(OG_FALLBACK_PATH));
    expect(data.thumbnail_width).toBe(OG_IMAGE.width);
    expect(data.thumbnail_height).toBe(OG_IMAGE.height);
    expect(data.cache_age).toBe(86400);
  });
});
