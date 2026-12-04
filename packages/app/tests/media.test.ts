import { describe, expect, test } from "bun:test";
import { rewriteHtmlImages, type ResolvedImage } from "../src/lib/media/render";
import { detectImageType } from "../src/lib/media/store";
import { variantWidths } from "../src/lib/media/render";

const PNG_MAGIC = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe("detectImageType", () => {
  test("先頭バイトを Content-Type より優先する", async () => {
    expect(await detectImageType(PNG_MAGIC, "application/octet-stream")).toEqual({
      mime: "image/png",
      extension: "png",
    });
  });

  test("Content-Type しか無い場合も既知の画像なら受ける", async () => {
    expect(await detectImageType(new Uint8Array(), "image/jpeg")).toEqual({
      mime: "image/jpeg",
      extension: "jpg",
    });
  });

  test("SVG はテキストから判定する", async () => {
    const svg = new TextEncoder().encode(
      '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>',
    );

    expect(await detectImageType(svg, "text/plain")).toEqual({
      mime: "image/svg+xml",
      extension: "svg",
    });
  });

  test("画像でないものは受けない", async () => {
    expect(
      await detectImageType(new TextEncoder().encode("<html></html>"), "text/html"),
    ).toBeUndefined();
  });
});

describe("rewriteHtmlImages", () => {
  const resolve = async (src: string): Promise<string | null> => {
    if (src === "https://blocked.example/a.png?x=1&y=2") return "/media/aaaa.png";
    if (src === "https://blocked.example/dead.png") return null;
    return src;
  };

  test("ブロックされた画像だけを置き換え、取得できない画像は消す", async () => {
    const html = [
      '<p><img src="https://blocked.example/a.png?x=1&amp;y=2" alt=""></p>',
      '<p><img src="https://safe.example/b.png" alt=""></p>',
      '<p><img src="https://blocked.example/dead.png" alt=""></p>',
    ].join("");

    const result = await rewriteHtmlImages(html, resolve);

    expect(result.html).toContain(
      '<img src="/media/aaaa.png" alt="" loading="lazy" decoding="async">',
    );
    expect(result.html).toContain(
      '<img src="https://safe.example/b.png" alt="" loading="lazy" decoding="async">',
    );
    expect(result.html).not.toContain("dead.png");
    expect([...result.used]).toEqual(["/media/aaaa.png"]);
  });

  test("script の中の文字列は画像として扱わない", async () => {
    const html =
      "<script>const template = '<img src=\"https://blocked.example/a.png?x=1&amp;y=2\">';</script>";

    const result = await rewriteHtmlImages(html, resolve);

    expect(result.html).toBe(html);
    expect(result.used.size).toBe(0);
  });

  test("変種がある画像は picture に包み、寸法と srcset を足す", async () => {
    const withVariants = async (src: string): Promise<ResolvedImage> =>
      src === "/media/abc.png"
        ? {
            src: "/media/abc-800q82.webp",
            width: 800,
            height: 600,
            srcset: "/media/abc-400q82.webp 400w, /media/abc-800q82.webp 800w",
            sources: [
              { type: "image/jxl", srcset: "/media/abc-800q70.jxl 800w" },
              { type: "image/webp", srcset: "/media/abc-800q82.webp 800w" },
            ],
          }
        : { src };

    const result = await rewriteHtmlImages('<img src="/media/abc.png" alt="">', withVariants);

    expect(result.html).toContain('<picture><source type="image/jxl"');
    expect(result.html).toContain('width="800" height="600"');
    expect(result.html).toContain('src="/media/abc-800q82.webp"');
    expect(result.html).toContain('sizes="(min-width: 44rem) 44rem, 100vw"');
    expect([...result.used].sort()).toEqual([
      "/media/abc-400q82.webp",
      "/media/abc-800q70.jxl",
      "/media/abc-800q82.webp",
    ]);
  });

  test("作者の width に合わせて height を比率で足す", async () => {
    const withVariants = async (src: string): Promise<ResolvedImage> =>
      src === "/media/abc.png"
        ? {
            src: "/media/abc-800q82.webp",
            width: 1600,
            height: 1200,
            srcset: "/media/abc-800q82.webp 800w",
            original: "/media/abc.png",
            source: "https://example.com/abc.png",
            sources: [{ type: "image/webp", srcset: "/media/abc-800q82.webp 800w" }],
          }
        : { src };

    const result = await rewriteHtmlImages(
      '<article><img src="/media/abc.png" width="300" alt="写真"></article>',
      withVariants,
    );

    expect(result.html).toContain('width="300"');
    expect(result.html).toContain('height="225"');
    expect(result.html).toContain('data-original="/media/abc.png"');
    expect(result.html).toContain('data-source="https://example.com/abc.png"');
    expect(result.html).toContain('<a data-viewer="" href="/media/abc.png"><picture>');
    expect(result.html).toContain("</picture></a>");
    expect([...result.used]).toContain("/media/abc.png");
  });

  test("変種が無いローカル画像も原本リンクで包む", async () => {
    const withOriginal = async (src: string) =>
      src === "/media/abc.png" ? { src: "/media/abc.png", original: "/media/abc.png" } : { src };

    const result = await rewriteHtmlImages('<img src="/media/abc.png" alt="写真">', withOriginal);

    expect(result.html).toBe(
      '<a data-viewer="" href="/media/abc.png"><img src="/media/abc.png" alt="写真" data-original="/media/abc.png" loading="lazy" decoding="async"></a>',
    );
  });

  test("alt が空の画像は名前を付けて包む", async () => {
    const withOriginal = async (src: string) =>
      src === "/media/abc.png" ? { src: "/media/abc.png", original: "/media/abc.png" } : { src };

    const result = await rewriteHtmlImages('<img src="/media/abc.png" alt="">', withOriginal);

    expect(result.html).toBe(
      '<a data-viewer="" href="/media/abc.png" aria-label="画像を拡大"><img src="/media/abc.png" alt="" data-original="/media/abc.png" loading="lazy" decoding="async"></a>',
    );
  });

  test("リンクの中の画像は包まない", async () => {
    const withOriginal = async (src: string) =>
      src === "/media/abc.png" ? { src: "/media/abc.png", original: "/media/abc.png" } : { src };

    const result = await rewriteHtmlImages(
      '<p><a href="https://example.com"><img src="/media/abc.png" alt=""></a></p>',
      withOriginal,
    );

    expect(result.html).not.toContain("data-viewer");
    expect(result.html).toContain('<a href="https://example.com">');
  });

  test("カード画像にはカード用の sizes を使う", async () => {
    const withVariants = async (src: string): Promise<ResolvedImage> =>
      src === "/media/abc.png"
        ? {
            src: "/media/abc-400q82.webp",
            width: 400,
            height: 300,
            srcset: "/media/abc-400q82.webp 400w",
            sources: [{ type: "image/webp", srcset: "/media/abc-400q82.webp 400w" }],
          }
        : { src };

    const result = await rewriteHtmlImages(
      '<img class="link-card-image" src="/media/abc.png" alt="">',
      withVariants,
    );

    expect(result.html).toContain('sizes="(min-width: 44rem) 7rem, 5rem"');
    expect(result.html).toContain('<source type="image/webp"');
  });

  test("最初の本文画像は eager、以降は lazy にする", async () => {
    const resolve = async (src: string) => ({ src });

    const result = await rewriteHtmlImages(
      '<article><img src="/media/a.png"><img src="/media/b.png"></article>',
      resolve,
    );

    expect(result.html).toContain(
      '<img src="/media/a.png" loading="eager" fetchpriority="high" decoding="async">',
    );
    expect(result.html).toContain('<img src="/media/b.png" loading="lazy" decoding="async">');
  });

  test("シングルクォートの src も置き換える", async () => {
    const html = "<img src='https://blocked.example/a.png?x=1&amp;y=2'>";

    const result = await rewriteHtmlImages(html, resolve);

    expect(result.html).toBe('<img src="/media/aaaa.png" loading="lazy" decoding="async">');
  });

  test("完全な HTML 文書でも書き換える", async () => {
    const withOriginal = async (src: string) =>
      src === "/media/abc.png" ? { src: "/media/abc.png", original: "/media/abc.png" } : { src };

    const result = await rewriteHtmlImages(
      '<!DOCTYPE html><html><head><title>x</title></head><body><article><img src="/media/abc.png" alt=""></article></body></html>',
      withOriginal,
    );

    expect(result.html).toStartWith("<!DOCTYPE html>");
    expect(result.html).toContain(
      '<a data-viewer="" href="/media/abc.png" aria-label="画像を拡大">',
    );
  });

  test("template の中の画像は扱わない", async () => {
    const html = '<template><img src="/media/abc.png" alt=""></template>';

    const result = await rewriteHtmlImages(html, async (src) => ({ src }));

    expect(result.html).toBe(html);
  });
});

describe("variantWidths", () => {
  test("極小の元画像は変種を作らない", () => {
    expect(variantWidths(119)).toEqual([]);
  });

  test("しきい値以上で WIDTHS 未満なら原寸 1 段だけを返す", () => {
    expect(variantWidths(120)).toEqual([120]);
    expect(variantWidths(303)).toEqual([303]);
    expect(variantWidths(399)).toEqual([399]);
  });

  test("元画像より小さい WIDTHS に原寸を足して昇順に返す", () => {
    expect(variantWidths(400)).toEqual([400]);
    expect(variantWidths(800)).toEqual([400, 800]);
    expect(variantWidths(2000)).toEqual([400, 800, 1600]);
  });
});
