import { describe, expect, test } from "bun:test";
import { createLinkCards, linkAttributes } from "./index";

const siteUrl = "https://example.com";

describe("createLinkCards", () => {
  test("無効時も外部 URL のフォールバックカードを返す", async () => {
    const cards = createLinkCards({ enabled: false });
    const resolved = await cards.resolve(
      "https://other.example/articles/hello-world?utm_source=x",
      siteUrl,
    );

    expect(resolved.content.type).toBe("card");
    if (resolved.content.type === "card") {
      expect(resolved.content.title).toBe("hello world");
      expect(resolved.content.site).toBe("other.example");
      expect(resolved.content.description).toBe("");
    }
    expect(resolved.key).toBe("https://other.example/articles/hello-world");
  });

  test("同期版は同じ入力を同じカードにし、サイト内リンクはカードにしない", () => {
    const cards = createLinkCards({ enabled: false });
    const external = cards.resolveSync("https://other.example/a", siteUrl);
    expect(external.content.type).toBe("card");
    expect(cards.resolveSync("https://other.example/a", siteUrl)).toEqual(external);
    expect(cards.resolveSync("/internal/", siteUrl).content.type).toBe("card");
    expect(cards.renderUrlBlockSync(["/internal/"], siteUrl)).toBeUndefined();
    expect(cards.renderUrlBlockSync(["https://other.example/a"], siteUrl)).toContain("link-card");
  });

  test("埋め込みは無効時でも同期的に解決できる", () => {
    const cards = createLinkCards({ enabled: false });
    const resolved = cards.resolveSync("https://www.youtube.com/watch?v=dQw4w9WgXcQ", siteUrl);
    expect(resolved.content.type).toBe("embed");
    if (resolved.content.type === "embed") {
      expect(resolved.content.provider).toBe("youtube");
      expect(resolved.content.src).toContain("youtube");
    }
  });

  test("Hast 版の URL ブロックは要素として返す", async () => {
    const cards = createLinkCards({ enabled: false });
    const nodes = await cards.urlBlockHast(["https://other.example/a"], siteUrl);
    expect(nodes).toHaveLength(1);
    expect(nodes?.[0]).toMatchObject({ type: "element", tagName: "a" });
    expect(await cards.urlBlockHast(["https://example.com/internal"], siteUrl)).toBeUndefined();
  });

  test("外部リンクの属性判定は純粋関数のまま", () => {
    expect(linkAttributes("https://other.example/", siteUrl)).toEqual({
      target: "_blank",
      rel: "noopener noreferrer",
    });
    expect(linkAttributes("/internal/", siteUrl)).toEqual({});
    expect(linkAttributes("mailto:a@example.com", siteUrl)).toEqual({});
  });
});
