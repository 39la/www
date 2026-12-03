import { describe, expect, test } from "bun:test";
import { render, renderMdx } from "./render";

describe("Zenn の画像キャプション", () => {
  test("画像の直後の行の *caption* を figcaption にする", async () => {
    const html = await render("![](https://example.com/a.png)\n*キャプション*");

    expect(html).toContain('<figure class="image">');
    expect(html).toContain("<figcaption>キャプション</figcaption>");
    expect(html).toContain('<img src="https://example.com/a.png"');
    expect(html).not.toContain("<em>");
  });

  test("リンクで包んだ画像にもキャプションを付ける", async () => {
    const html = await render(
      "[![](https://example.com/a.png)](https://example.com)\n*キャプション*",
    );

    expect(html).toContain('<figure class="image">');
    expect(html).toContain('<a href="https://example.com">');
    expect(html).toContain("<figcaption>キャプション</figcaption>");
  });

  test("キャプションの中のインライン要素を残す", async () => {
    const html = await render(
      "![](https://example.com/a.png)\n*[リンク](https://example.com)の**説明***",
    );

    expect(html).toContain(
      '<figcaption><a href="https://example.com">リンク</a>の<strong>説明</strong></figcaption>',
    );
  });

  test("キャプションの中の wikilink も解決する", async () => {
    const html = await render("![](https://example.com/a.png)\n*[[Note]]を見る*", {
      wikiLinks: {
        resolve: (target) => (target === "Note" ? { href: "/Note/" } : undefined),
      },
    });

    expect(html).toContain('<figure class="image">');
    expect(html).toContain('<a href="/Note/">Note</a>を見る');
  });

  test("alt はキャプションにしない", async () => {
    const html = await render("![代替テキスト](https://example.com/a.png)");

    expect(html).toContain('alt="代替テキスト"');
    expect(html).not.toContain("figcaption");
  });

  test("空行を挟んだ *caption* は段落のまま", async () => {
    const html = await render("![](https://example.com/a.png)\n\n*キャプション*");

    expect(html).not.toContain("figure");
    expect(html).toContain("<em>キャプション</em>");
  });

  test("画像の前にテキストがある段落には適用しない", async () => {
    const html = await render("本文\n![](https://example.com/a.png)\n*キャプション*");

    expect(html).not.toContain("figure");
    expect(html).toContain("<em>キャプション</em>");
  });

  test("同じ行の *caption* はキャプションにしない", async () => {
    const html = await render("![](https://example.com/a.png) *キャプション*");

    expect(html).not.toContain("figure");
    expect(html).toContain("<em>キャプション</em>");
  });

  test("強勢（**caption**）はキャプションにしない", async () => {
    const html = await render("![](https://example.com/a.png)\n**キャプション**");

    expect(html).not.toContain("figure");
    expect(html).toContain("<strong>キャプション</strong>");
  });

  test("figures: false では変換しない", async () => {
    const html = await render("![](https://example.com/a.png)\n*キャプション*", {
      figures: false,
    });

    expect(html).not.toContain("figure");
    expect(html).toContain("<em>キャプション</em>");
  });

  test("figures.zenn: false では変換しない", async () => {
    const html = await render("![](https://example.com/a.png)\n*キャプション*", {
      figures: { zenn: false },
    });

    expect(html).not.toContain("figure");
    expect(html).toContain("<em>キャプション</em>");
  });

  test("MDX でも figure を作る", async () => {
    const code = await renderMdx("![](https://example.com/a.png)\n*キャプション*");

    expect(code).toContain("figure");
    expect(code).toContain("figcaption");
    expect(code).toContain("キャプション");
  });
});

describe("ローカル画像", () => {
  test("相対画像を resolver でサイト内 URL にする", async () => {
    const html = await render("![](./img.png)", {
      localImages: { resolve: (url) => (url === "./img.png" ? "/media/abc.png" : undefined) },
    });

    expect(html).toContain('<img src="/media/abc.png"');
  });

  test("MDX でも相対画像を resolver でサイト内 URL にする", async () => {
    const code = await renderMdx("![](./img.png)", {
      localImages: { resolve: (url) => (url === "./img.png" ? "/media/abc.png" : undefined) },
    });

    expect(code).toContain('src: "/media/abc.png"');
  });

  test("絶対 URL は resolver に渡さない", async () => {
    const html = await render("![](https://example.com/a.png)", {
      localImages: { resolve: () => "/media/abc.png" },
    });

    expect(html).toContain('src="https://example.com/a.png"');
  });
});
