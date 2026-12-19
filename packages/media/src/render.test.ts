import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createMediaRenderer, type ImageResolver, type ResolvedImage } from "./render";

const cacheDir = await mkdtemp(path.join(tmpdir(), "saqula-media-test-"));
const renderer = createMediaRenderer({ cacheDir });
const rewriteHtmlImages = (html: string, resolve: ImageResolver) =>
  renderer.rewriteHtmlImages(html, resolve);

const resolved: ResolvedImage = {
  src: "/media/abc-400q82.webp",
  width: 400,
  height: 300,
  srcset: "/media/abc-400q82.webp 400w, /media/abc-800q82.webp 800w",
  sources: [
    {
      type: "image/webp",
      srcset: "/media/abc-400q82.webp 400w, /media/abc-800q82.webp 800w",
    },
  ],
  original: "/media/abc.png",
  source: "https://example.com/abc.png",
};

function resolveWith(image: ResolvedImage = resolved) {
  return async () => image;
}

function imgTags(html: string): string[] {
  return html.match(/<img\b[^>]*>/g) ?? [];
}

describe("rewriteHtmlImages", () => {
  test("leaves HTML without images untouched", async () => {
    const html = "<!doctype html><html><body><p>plain</p></body></html>";
    const result = await rewriteHtmlImages(html, resolveWith());
    expect(result.html).toBe(html);
    expect(result.used.size).toBe(0);
  });

  test("rewrites a content image into a picture and viewer link", async () => {
    const html = '<p>before</p><img src="/media/abc.png" alt=""><p>after</p>';
    const result = await rewriteHtmlImages(html, resolveWith());

    expect(result.html.startsWith('<p>before</p><a data-viewer=""')).toBe(true);
    expect(result.html.endsWith("</picture></a><p>after</p>")).toBe(true);
    expect(result.html).toContain('<picture><source type="image/webp"');
    expect(result.html).toContain('src="/media/abc-400q82.webp"');
    expect(result.html).toContain('srcset="/media/abc-400q82.webp 400w');
    expect(result.html).toContain('sizes="(min-width: 44rem) 44rem, 100vw"');
    expect(result.html).toContain('loading="lazy"');
    expect(result.html).toContain('data-original="/media/abc.png"');
    expect(result.html).toContain('data-source="https://example.com/abc.png"');
    expect(result.html).toContain('aria-label="画像を拡大"');

    expect(result.used.has("/media/abc-400q82.webp")).toBe(true);
    expect(result.used.has("/media/abc-800q82.webp")).toBe(true);
    expect(result.used.has("/media/abc.png")).toBe(true);
  });

  test("marks the first image inside an article as eager", async () => {
    const html = '<article><img src="/media/a.png"><img src="/media/b.png"></article>';
    const result = await rewriteHtmlImages(html, async (src) => ({
      ...resolved,
      src: src.replace(".png", "-400q82.webp"),
      srcset: undefined,
      sources: [],
      original: src,
    }));
    const tags = imgTags(result.html);

    expect(tags).toHaveLength(2);
    expect(tags[0]).toContain('loading="eager"');
    expect(tags[0]).toContain('fetchpriority="high"');
    expect(tags[1]).toContain('loading="lazy"');
    expect(tags[1]).not.toContain('fetchpriority="high"');
  });

  test("marks the first image inside main.index as eager", async () => {
    const html = '<main class="index"><img src="/media/a.png"></main>';
    const result = await rewriteHtmlImages(html, resolveWith());
    expect(imgTags(result.html)[0]).toContain('loading="eager"');
  });

  test("does not add a viewer link inside an existing anchor", async () => {
    const html = '<a href="/page/"><img src="/media/abc.png"></a>';
    const result = await rewriteHtmlImages(html, resolveWith());

    expect(result.html).not.toContain("data-viewer");
    expect(result.html).toContain("<picture>");
  });

  test("uses card sizes for page thumbnails", async () => {
    const html = '<span class="page-thumb"><img src="/media/abc.png"></span>';
    const result = await rewriteHtmlImages(html, resolveWith());
    expect(result.html).toContain('sizes="(min-width: 44rem) 7rem, 5rem"');
  });

  test("removes images that resolve to null", async () => {
    const html = '<p>a</p><img src="/media/gone.png"><p>b</p>';
    const result = await rewriteHtmlImages(html, async () => null);
    expect(result.html).toBe("<p>a</p><p>b</p>");
  });

  test("changes only the src when the resolver returns a string", async () => {
    const html = '<img src="/media/abc.png">';
    const result = await rewriteHtmlImages(html, async () => "/media/other.png");
    expect(result.html).toContain('src="/media/other.png"');
    expect(result.html).toContain('loading="lazy"');
    expect(result.html).not.toContain("<picture>");
    expect(result.used.has("/media/other.png")).toBe(true);
  });

  test("ignores comments, scripts and quoted attributes that look like images", async () => {
    const html = [
      '<!-- <img src="/media/comment.png"> -->',
      "<script>const x = \"<img src='/media/script.png'>\";</script>",
      '<img alt="a > b" src="/media/real.png">',
    ].join("");
    const result = await rewriteHtmlImages(html, resolveWith());

    expect(result.html).toContain('<!-- <img src="/media/comment.png"> -->');
    expect(result.html).toContain("<script>const x = \"<img src='/media/script.png'>\";</script>");
    expect(result.html).toContain('alt="a > b"');
    expect(result.used.has("/media/comment.png")).toBe(false);
    expect(result.used.has("/media/script.png")).toBe(false);
    expect(result.html.match(/<picture>/g)).toHaveLength(1);
  });

  test("preserves existing sizes and the rest of the document", async () => {
    const html =
      '<!doctype html><html><body><p>keep</p><img sizes="50vw" src="/media/abc.png"></body></html>';
    const result = await rewriteHtmlImages(html, resolveWith());
    expect(result.html.startsWith("<!doctype html><html><body><p>keep</p>")).toBe(true);
    expect(result.html.endsWith("</body></html>")).toBe(true);
    expect(result.html).toContain('sizes="50vw"');
  });
});
