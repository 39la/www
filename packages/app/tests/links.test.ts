import { describe, expect, test } from "bun:test";
import type {
  HastContent,
  HastFilteredVisitor,
  HastNode,
  HastPluginDefinition,
  HastVisitorContext,
} from "satteri";
import { collectCosenseUrlBlocks } from "@saqula/content/cosense";
import { cardMarkup, renderUrlBlockSync } from "../src/lib/links/render";
import { embedMarkup, matchEmbed } from "../src/lib/links/embeds";
import { renderMarkupHtml } from "../src/lib/links/render";
import { linkHandlingPlugins, urlOnlyParagraph } from "../src/lib/links/markdown";
import { parseCardMetadata } from "../src/lib/links/fetch";
import { linkAttributes, normalizeUrl } from "../src/lib/links/url";

const SITE = "https://saqu.la";

describe("linkAttributes", () => {
  test("外部リンクは新しいタブで開き、referrer を送らない", () => {
    expect(linkAttributes("https://example.com/a", SITE)).toEqual({
      target: "_blank",
      rel: "noopener noreferrer",
    });
    expect(linkAttributes("//cdn.example.com/a.js", SITE)).toEqual({
      target: "_blank",
      rel: "noopener noreferrer",
    });
  });

  test("内部リンク・ページ内・mailto には何も付けない", () => {
    expect(linkAttributes("/foo/", SITE)).toEqual({});
    expect(linkAttributes("https://saqu.la/foo/", SITE)).toEqual({});
    expect(linkAttributes("#section", SITE)).toEqual({});
    expect(linkAttributes("mailto:saqula@example.com", SITE)).toEqual({});
  });
});

describe("normalizeUrl", () => {
  test("追跡クエリとフラグメントだけを落とす", () => {
    const url = normalizeUrl(
      new URL("https://example.com/a?utm_source=x&si=abc&b=2&fbclid=z#section"),
    );
    expect(url.href).toBe("https://example.com/a?b=2");
  });
});

describe("matchEmbed", () => {
  test("YouTube の開始位置と再生リストを引き継ぐ", () => {
    const embed = matchEmbed("https://www.youtube.com/watch?v=abc123&t=1m30s&list=PL123", SITE);
    expect(embed?.src).toContain("https://www.youtube-nocookie.com/embed/abc123");
    expect(embed?.src).toContain("start=90");
    expect(embed?.src).toContain("list=PL123");
  });

  test("YouTube の各 URL", () => {
    expect(matchEmbed("https://youtu.be/abc123?t=10", SITE)?.src).toContain("/embed/abc123");
    expect(matchEmbed("https://www.youtube.com/shorts/abc123", SITE)?.src).toContain(
      "/embed/abc123",
    );
    expect(matchEmbed("https://www.youtube.com/playlist?list=PL123", SITE)?.src).toContain(
      "/embed/videoseries?list=PL123",
    );
  });

  test("Spotify は種類ごとに高さが変わる", () => {
    const track = matchEmbed("https://open.spotify.com/intl-ja/track/abc123?si=x", SITE);
    expect(track?.src).toBe("https://open.spotify.com/embed/track/abc123");
    expect(track?.height).toBe("152");

    const album = matchEmbed("https://open.spotify.com/album/abc123", SITE);
    expect(album?.height).toBe("380");
  });

  test("SoundCloud はウィジェットに元 URL を渡す", () => {
    const embed = matchEmbed("https://soundcloud.com/user/sets/name?si=x", SITE);
    expect(embed?.src).toContain("w.soundcloud.com/player/");
    expect(embed?.src).toContain(encodeURIComponent("https://soundcloud.com/user/sets/name"));
    expect(embed?.height).toBe("166");
  });

  test("Vimeo と niconico", () => {
    expect(matchEmbed("https://vimeo.com/123456", SITE)?.src).toBe(
      "https://player.vimeo.com/video/123456",
    );
    expect(matchEmbed("https://www.nicovideo.jp/watch/sm9", SITE)?.src).toBe(
      "https://embed.nicovideo.jp/watch/sm9",
    );
  });

  test("外部でも対象外の URL は埋め込まない", () => {
    expect(matchEmbed("https://example.com/article", SITE)).toBeNull();
    expect(matchEmbed("https://github.com/user/repo", SITE)).toBeNull();
  });

  test("サイト内 URL は埋め込まない", () => {
    expect(matchEmbed("https://saqu.la/youtube.com/watch?v=abc", SITE)).toBeNull();
  });

  test("X の投稿", () => {
    expect(matchEmbed("https://x.com/user/status/1234567890", SITE)?.src).toBe(
      "https://platform.twitter.com/embed/Tweet.html?id=1234567890&dnt=true",
    );
    expect(matchEmbed("https://twitter.com/user/status/1234567890", SITE)?.src).toContain(
      "id=1234567890",
    );
    expect(matchEmbed("https://x.com/i/web/status/1234567890", SITE)?.src).toContain(
      "id=1234567890",
    );
    expect(matchEmbed("https://x.com/Amazakura0804", SITE)).toBeNull();
  });

  test("Internet Archive は同期判定では埋め込まない（メタデータで判定する）", () => {
    expect(matchEmbed("https://archive.org/details/lostfrog", SITE)).toBeNull();
    expect(matchEmbed("https://archive.org/details/macworld?start=10", SITE)).toBeNull();
    expect(matchEmbed("https://web.archive.org/web/2020/https://example.com", SITE)).toBeNull();
  });

  test("Instagram の投稿だけを埋め込む", () => {
    expect(matchEmbed("https://www.instagram.com/p/DMGptzDhRL0/?img_index=1", SITE)?.src).toBe(
      "https://www.instagram.com/p/DMGptzDhRL0/embed/captioned/",
    );
    expect(matchEmbed("https://www.instagram.com/sheeno3rin", SITE)).toBeNull();
  });

  test("Twitch のクリップは parent を含める", () => {
    const embed = matchEmbed(
      "https://www.twitch.tv/hiiragitsurugi/clip/ViscousCovertMuleYee",
      SITE,
    );
    expect(embed?.src).toContain("clip=ViscousCovertMuleYee");
    expect(embed?.src).toContain("parent=saqu.la");
    expect(embed?.src).toContain("parent=localhost");
    expect(matchEmbed("https://clips.twitch.tv/ViscousCovertMuleYee", SITE)?.src).toContain(
      "clip=ViscousCovertMuleYee",
    );
  });

  test("oEmbed が必要なサービスは同期判定では埋め込まない", () => {
    expect(matchEmbed("https://speakerdeck.com/user/slide", SITE)).toBeNull();
    expect(matchEmbed("https://artist.bandcamp.com/album/name", SITE)).toBeNull();
  });
});

describe("embedMarkup", () => {
  test("lazy iframe を出し、開くラベルは付けない", () => {
    const html = renderMarkupHtml(
      embedMarkup({
        provider: "youtube",
        src: "https://www.youtube-nocookie.com/embed/abc",
        title: "YouTube の動画",
        ratio: "16 / 9",
        allowFullscreen: true,
      }),
    );

    expect(html).toContain('<figure class="embed" data-provider="youtube"');
    expect(html).toContain('loading="lazy"');
    expect(html).not.toContain("<figcaption");
    expect(html).not.toContain("で開く");
  });
});

describe("parseCardMetadata", () => {
  test("OGP を優先し、相対画像を解決する", () => {
    const html = `<html><head>
      <title>Fallback title</title>
      <meta property="og:title" content="A &amp; B">
      <meta property="og:description" content="Description">
      <meta property="og:image" content="/images/og.png">
      <meta property="og:site_name" content="Example">
    </head></html>`;

    expect(parseCardMetadata(html, "https://example.com/posts/1")).toEqual({
      title: "A & B",
      description: "Description",
      image: "https://example.com/images/og.png",
      site: "Example",
    });
  });

  test("OGP が無ければ title と description にフォールバックする", () => {
    const html =
      "<html><head><title>  Page   title </title><meta name='description' content='Hello'></head></html>";
    const meta = parseCardMetadata(html, "https://example.com/posts/1");
    expect(meta.title).toBe("Page title");
    expect(meta.description).toBe("Hello");
    expect(meta.site).toBe("example.com");
  });

  test("タイトルが無ければ URL から作る", () => {
    const meta = parseCardMetadata("<html></html>", "https://example.com/posts/hello-world");
    expect(meta.title).toBe("hello world");
  });

  test("属性値の中の > でタグを切らない", () => {
    const meta = parseCardMetadata(
      '<meta property="og:title" content="a > b">',
      "https://example.com/",
    );
    expect(meta.title).toBe("a > b");
  });
});

describe("cardMarkup", () => {
  test("外部属性を付け、テキストをエスケープする", () => {
    const html = renderMarkupHtml(
      cardMarkup({
        href: "https://example.com/a?b=1&c=2",
        title: "<script>alert(1)</script>",
        description: "desc",
        site: "Example",
      })!,
    );

    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain('href="https://example.com/a?b=1&amp;c=2"');
  });
});

describe("urlOnlyParagraph", () => {
  type TestContent = Extract<HastContent, { type: "element" | "text" }>;
  type TestElement = Extract<HastContent, { type: "element" }>;

  const text = (value: string): TestContent => ({ type: "text", value });
  const link = (href: string, label = href): TestElement => ({
    type: "element",
    tagName: "a",
    properties: { href },
    children: [text(label)],
  });
  const paragraph = (children: TestContent[]): TestElement => ({
    type: "element",
    tagName: "p",
    properties: {},
    children,
  });

  test("URL だけの段落", () => {
    expect(urlOnlyParagraph(paragraph([link("https://example.com")]))).toEqual([
      "https://example.com",
    ]);
  });

  test("連続した URL を許可する", () => {
    const node = paragraph([
      link("https://a.example"),
      text("\n"),
      { type: "element", tagName: "br", properties: {}, children: [] },
      link("https://b.example"),
    ]);
    expect(urlOnlyParagraph(node)).toEqual(["https://a.example", "https://b.example"]);
  });

  test("表示名を変えたリンクや文章が混ざる段落は対象外", () => {
    expect(urlOnlyParagraph(paragraph([link("https://example.com", "Example")]))).toBeNull();
    expect(urlOnlyParagraph(paragraph([link("https://example.com"), text(" の記事")]))).toBeNull();
  });

  test("装飾されたリンクは対象外", () => {
    const node = paragraph([
      {
        type: "element",
        tagName: "a",
        properties: { href: "https://example.com" },
        children: [{ type: "element", tagName: "strong", properties: {}, children: [text("x")] }],
      },
    ]);
    expect(urlOnlyParagraph(node)).toBeNull();
  });
});

describe("linkHandlingPlugins", () => {
  type TestElement = Extract<HastNode, { type: "element" }>;

  function elementVisitor(plugin: HastPluginDefinition): HastFilteredVisitor<TestElement> {
    const element = plugin.element;
    if (!element) throw new Error("element visitor がありません");
    return Array.isArray(element) ? element[0]! : element;
  }

  interface FakeContext {
    parent?: (node: Readonly<HastNode>) => Readonly<HastNode> | undefined;
    setProperty?: (node: Readonly<HastNode>, key: string, value: unknown) => void;
    replaceNode?: (node: Readonly<HastNode>, newNode: HastContent | HastContent[]) => void;
  }

  function fakeContext(overrides: FakeContext): HastVisitorContext {
    return overrides as unknown as HastVisitorContext;
  }

  test("Markdown の外部リンクに属性を付ける", async () => {
    const anchor = linkHandlingPlugins(SITE)[0]!;
    const properties: Record<string, unknown> = {};

    await elementVisitor(anchor).visit(
      {
        type: "element",
        tagName: "a",
        properties: { href: "https://example.com" },
        children: [{ type: "text", value: "https://example.com" }],
      },
      fakeContext({
        setProperty(_node: Readonly<HastNode>, key: string, value: unknown) {
          properties[key] = value;
        },
      }),
    );

    expect(properties).toEqual({ target: "_blank", rel: "noopener noreferrer" });
  });

  test("引用の中の URL はカードにしない", async () => {
    const block = linkHandlingPlugins(SITE)[1]!;
    const linkNode: TestElement = {
      type: "element",
      tagName: "a",
      properties: { href: "https://www.youtube.com/watch?v=abc123" },
      children: [{ type: "text", value: "https://www.youtube.com/watch?v=abc123" }],
    };
    const paragraphNode: TestElement = {
      type: "element",
      tagName: "p",
      properties: {},
      children: [linkNode],
    };
    const blockquote: TestElement = {
      type: "element",
      tagName: "blockquote",
      properties: {},
      children: [paragraphNode],
    };

    let replaced = false;
    await elementVisitor(block).visit(
      paragraphNode,
      fakeContext({
        parent(node: Readonly<HastNode>) {
          return node === paragraphNode ? blockquote : undefined;
        },
        replaceNode() {
          replaced = true;
        },
      }),
    );

    expect(replaced).toBe(false);
  });
});

describe("collectCosenseUrlBlocks", () => {
  test("URL だけの行を集める", () => {
    const source = [
      "タイトル",
      "[https://example.com]",
      "[https://a.example] [https://b.example]",
      "[https://x.example 表示名]",
      "> [https://quote.example]",
    ].join("\n");

    expect(collectCosenseUrlBlocks(source)).toEqual([
      ["https://example.com"],
      ["https://a.example", "https://b.example"],
    ]);
  });
});

describe("renderUrlBlockSync", () => {
  test("OGP キャッシュが無くてもカードを出す", () => {
    const html = renderUrlBlockSync(["https://example.com/articles/hello"], SITE);
    expect(html).toContain('class="link-card box"');
    expect(html).toContain("example.com");
  });

  test("複数の URL はグループにする", () => {
    const html = renderUrlBlockSync(["https://example.com/a", "https://example.com/b"], SITE);
    expect(html).toContain('class="link-blocks"');
    expect(html?.match(/class="link-card box"/g)).toHaveLength(2);
  });

  test("埋め込み対象は OGP なしで iframe にする", () => {
    const html = renderUrlBlockSync(["https://www.youtube.com/watch?v=abc123"], SITE);
    expect(html).toContain("<iframe");
    expect(html).toContain("youtube-nocookie.com");
  });

  test("内部 URL が混ざったら変換しない", () => {
    expect(renderUrlBlockSync(["https://example.com", "/foo/"], SITE)).toBeUndefined();
  });
});
