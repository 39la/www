import { describe, expect, test } from "bun:test";
import { escapeHtml } from "@cosense-toolbox/parser/html";
import { DECORATION_MARKERS, renderCosense } from "../src";

describe("renderCosense の装飾", () => {
  test("サイズ装飾を見出しにせず、Scrapbox の level を付ける", () => {
    const { html, headings } = renderCosense("タイトル\n[** 見出し]\n[*** 大見出し]\n");

    expect(html).not.toContain("<h2");
    expect(html).not.toContain("<h3");
    expect(html).toContain('<span class="deco-*"><strong class="level-2">見出し</strong></span>');
    expect(html).toContain('<strong class="level-3">大見出し</strong>');
    expect(headings).toEqual([
      { depth: 3, slug: "見出し", text: "見出し" },
      { depth: 2, slug: "大見出し", text: "大見出し" },
    ]);
  });

  test("目次のアンカーは行に付く", () => {
    const { html } = renderCosense("タイトル\n[** 見出し]\n");

    expect(html).toContain('<p id="見出し">');
  });

  test("記号ごとの deco クラスを出す", () => {
    const { html } = renderCosense("タイトル\n[! 注意]\n[*- 両方]\n[+ プラス]\n[_ 下線]\n");

    expect(html).toContain('<span class="deco-!">注意</span>');
    expect(html).toContain('<span class="deco-* deco--"><strong><del>両方</del></strong></span>');
    expect(html).toContain('<span class="deco-+">プラス</span>');
    expect(html).toContain('<span class="deco-_"><u>下線</u></span>');
  });

  test("行全体のサイズ装飾だけが目次になる", () => {
    const { headings } = renderCosense("タイトル\n前置き [** 文中] です\n");

    expect(headings).toEqual([]);
  });

  test("装飾として読む記号はすべて deco- クラスになる", () => {
    for (const marker of DECORATION_MARKERS) {
      const { html } = renderCosense(`タイトル\n[${marker} テキスト]`);

      expect(html).toContain(`class="deco-${escapeHtml(marker)}"`);
    }
  });

  test("複数の記号は書いた順にクラスになる", () => {
    const { html } = renderCosense("タイトル\n[!*_ まとめて]");

    expect(html).toContain('class="deco-! deco-* deco-_"');
  });
});

describe("renderCosense の行構造", () => {
  test("インデントの無い行は段落、インデントされた行はリストにする", () => {
    const { html } = renderCosense("タイトル\n段落\n\t項目\n\t\t入れ子");

    expect(html).toBe(
      [
        "<h1>タイトル</h1>",
        "<p>段落</p>",
        "<ul>",
        "<li>項目",
        "<ul>",
        "<li>入れ子</li>",
        "</ul></li>",
        "</ul>",
      ].join("\n"),
    );
  });

  test("先頭の行もリストにしない", () => {
    const { html } = renderCosense("タイトル\n先頭\n\t子");

    expect(html).toContain("<p>先頭</p>");
    expect(html.indexOf("<p>先頭</p>")).toBeLessThan(html.indexOf("<ul>"));
  });

  test("同じ深さの行は同じリストに並ぶ", () => {
    const { html } = renderCosense("タイトル\n\tA\n\tB\n\tC");

    expect(html).toContain("<li>A</li>\n<li>B</li>\n<li>C</li>");
    expect(html.match(/<ul>/g)).toHaveLength(1);
  });

  test("空行の無い連続する行は 1 つの段落にする", () => {
    const { html } = renderCosense("タイトル\n一行目\n二行目\n三行目");

    expect(html).toContain("<p>一行目<br>二行目<br>三行目</p>");
  });

  test("空行は段落を分ける", () => {
    const { html } = renderCosense("タイトル\n上\n\n下");

    expect(html).toContain("<p>上</p>\n<p>下</p>");
  });

  test("子リストを持つ行で段落を閉じる", () => {
    const { html } = renderCosense("タイトル\n親A\n親B\n\t子\n親C");

    expect(html).toContain("<p>親A<br>親B</p>\n<ul>\n<li>子</li>\n</ul>\n<p>親C</p>");
  });

  test("続く引用は 1 つの blockquote にする", () => {
    const { html } = renderCosense("タイトル\n> 一行目\n> 二行目");

    expect(html).toContain("<blockquote><p>一行目<br>二行目</p></blockquote>");
  });

  test("続く等幅行は 1 つの pre にする", () => {
    const { html } = renderCosense("タイトル\n$ 一行目\n$ 二行目");

    expect(html).toContain("<pre><code>$ 一行目\n$ 二行目</code></pre>");
  });

  test("空行はリストの中の余白になる", () => {
    const { html } = renderCosense("タイトル\n\t上\n\n\t下");

    expect(html).toContain('data-blanks="1"');
    expect(html.indexOf("上")).toBeLessThan(html.indexOf('data-blanks="1"'));
    expect(html.indexOf('data-blanks="1"')).toBeLessThan(html.indexOf("下"));
  });

  test("空行が続けばそのぶん余白を残す", () => {
    const { html } = renderCosense("タイトル\n\t上\n\n\n\t下");

    expect(html.match(/data-blanks="2"/g)).toHaveLength(1);
  });

  test("末尾の改行は空行にしない", () => {
    const { html } = renderCosense("タイトル\n段落\n");

    expect(html).not.toContain("data-blanks");
  });

  test("コードブロックと表はインデントに応じてリストに入る", () => {
    const code = renderCosense(["タイトル", "\tcode:sample.ts", "\t\tconst a = 1;"].join("\n"));
    const table = renderCosense(["タイトル", "\ttable:name", "\t\tA\tB"].join("\n"));

    expect(code.html).toMatch(/<li><figure class="code-block">/);
    expect(table.html).toMatch(/<li><table class="table">/);
  });

  test("コードブロックは figcaption を名前にする region にする", () => {
    const { html } = renderCosense(["タイトル", "\tcode:sample.ts", "\t\tconst a = 1;"].join("\n"));

    expect(html).toMatch(/<figcaption id="code-caption-\d+">sample\.ts<\/figcaption>/);
    expect(html).toMatch(
      /<pre role="region" aria-labelledby="code-caption-\d+" tabindex="0"><code>/,
    );
  });

  test("ファイル名の無いコードブロックは aria-label で名付ける", () => {
    const { html } = renderCosense(["タイトル", "\tcode: ", "\t\tconst a = 1;"].join("\n"));

    expect(html).toContain('<pre role="region" aria-label="コード" tabindex="0">');
  });

  test("タイトルは行の外に置く", () => {
    const { html } = renderCosense("タイトル\n本文");

    expect(html.startsWith("<h1>タイトル</h1>\n")).toBe(true);
  });
});

describe("renderCosense のアイコンと画像", () => {
  test("アイコンは Cosense のアイコン API を指す", () => {
    const { html } = renderCosense("タイトル\n[saqula.icon]\n", { project: "saqula" });

    expect(html).toContain('src="https://scrapbox.io/api/pages/saqula/saqula/icon"');
    expect(html).toContain('href="https://scrapbox.io/saqula/saqula"');
  });

  test("*N は N 個並べる", () => {
    const { html } = renderCosense("タイトル\n[saqula.icon*3]\n", { project: "saqula" });

    expect(html.match(/api\/pages\/saqula\/saqula\/icon/g)).toHaveLength(3);
  });

  test("[/project/user.icon] は記法のプロジェクトを使う", () => {
    const { html } = renderCosense("タイトル\n[/icons/hr.icon]\n");

    expect(html).toContain('src="https://scrapbox.io/api/pages/icons/hr/icon"');
    expect(html).toContain('href="https://scrapbox.io/icons/hr"');
  });

  test("プロジェクトが無ければテキストに落とす", () => {
    const { html } = renderCosense("タイトル\n[saqula.icon]\n");

    expect(html).toContain('<span class="icon">@saqula</span>');
  });

  test("[[...]] は deco-* / level-3 の画像になる", () => {
    const { html } = renderCosense("タイトル\n[[https://example.com/a.png]]\n");

    expect(html).toContain('<span class="deco-*"><strong class="level-3"><img');
    expect(html).not.toContain('class="is-large"');
  });

  test("[[...]] は動画でも deco-* / level-3 になる", () => {
    const { html } = renderCosense("タイトル\n[[https://example.com/a.mp4]]\n");

    expect(html).toContain('<span class="deco-*"><strong class="level-3"><video');
    expect(html).not.toContain('class="is-large"');
  });

  test("[:/...] はサイトに置いた画像になる", () => {
    const { html } = renderCosense("タイトル\n[:/images/a.png]\n");

    expect(html).toContain('src="/images/a.png"');
  });
});

describe("renderCosense のリンク", () => {
  test("href に使えない文字はパーセントエンコードする", () => {
    const { html } = renderCosense(
      'タイトル\nhttps://example.com/[a\nhttps://example.com/a?q="b"\\&x=1\n',
    );

    expect(html).toContain('href="https://example.com/%5Ba"');
    expect(html).toContain('href="https://example.com/a?q=%22b%22%5C&amp;x=1"');
  });

  test("パーセントエンコード済みの URL は変えない", () => {
    const { html } = renderCosense("タイトル\nhttps://example.com/a%20b?q=1&x=2\n");

    expect(html).toContain('href="https://example.com/a%20b?q=1&amp;x=2"');
  });
});
