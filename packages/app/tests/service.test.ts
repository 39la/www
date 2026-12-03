import { beforeEach, describe, expect, test } from "bun:test";
import { clearLinkCache, resolveLink, resolveLinkSync } from "../src/lib/links/service";

const SITE = "https://saqu.la";

describe("link service", () => {
  beforeEach(() => clearLinkCache());

  test("同期解決でも直接埋め込みは iframe になる", () => {
    const resolved = resolveLinkSync("https://www.youtube.com/watch?v=abc123", SITE);
    expect(resolved.content.type).toBe("embed");
    if (resolved.content.type !== "embed") return;
    expect(resolved.content.src).toContain("youtube-nocookie.com");
    expect(resolved.href).toBe("https://www.youtube.com/watch?v=abc123");
  });

  test("OGP が無い URL は URL から作ったカードになる", () => {
    const resolved = resolveLinkSync("https://example.com/posts/hello-world", SITE);
    expect(resolved.content).toMatchObject({
      type: "card",
      title: "hello world",
      description: "",
      image: null,
      site: "example.com",
    });
  });

  test("解決結果は正規化キーと元の href を分けて持つ", async () => {
    const href = "https://www.youtube.com/watch?v=abc123&utm_source=x";
    const resolved = await resolveLink(href, SITE);

    expect(resolved.href).toBe(href);
    expect(resolved.key).toBe("https://www.youtube.com/watch?v=abc123");
    expect(resolved.content.type).toBe("embed");
  });

  test("サイト内 URL は解決しない", () => {
    const resolved = resolveLinkSync("https://saqu.la/foo/", SITE);
    expect(resolved.content.type).toBe("card");
    expect(resolved.key).toBe("https://saqu.la/foo/");
  });
});
