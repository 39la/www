import { describe, expect, test } from "bun:test";
import { render } from "./render";

describe("> [!TYPE] callouts", () => {
  test("GitHub alerts は既定タイトルを持つ", async () => {
    const html = await render("> [!NOTE]\n> 役に立つ情報");

    expect(html).toContain('<aside class="callout callout-note">');
    expect(html).toContain('<p class="callout-title">Note</p>');
    expect(html).toContain("<p>役に立つ情報</p>");
    expect(html).not.toContain("[!NOTE]");
  });

  test("マーカーと同じ行の本文は本文として扱う", async () => {
    const html = await render("> [!TIP] こうすると良い");

    expect(html).toContain('<aside class="callout callout-tip">');
    expect(html).toContain('<p class="callout-title">Tip</p>');
    expect(html).toContain("<p>こうすると良い</p>");
  });

  test("小文字の Obsidian callout は同じ行をタイトルにする", async () => {
    const html = await render("> [!note] タイトル\n> 本文。");

    expect(html).toContain('<aside class="callout callout-note">');
    expect(html).toContain('<p class="callout-title">タイトル</p>');
    expect(html).toContain("<p>本文。</p>");
    expect(html).not.toContain("タイトル\n");
  });

  test("タイトルが無ければ既定タイトルになる", async () => {
    const html = await render("> [!note]\n> 本文。");

    expect(html).toContain('<p class="callout-title">Note</p>');
    expect(html).toContain("<p>本文。</p>");
  });

  test("折りたたみは details になり、- は閉じ + は開く", async () => {
    const closed = await render("> [!warning]- 折りたたみ\n> 本文。");
    const opened = await render("> [!warning]+ 開いた状態\n> 本文。");

    expect(closed).toContain('<details class="callout callout-warning">');
    expect(closed).toContain('<summary class="callout-title">折りたたみ</summary>');
    expect(closed).not.toMatch(/<details[^>]*\bopen\b/);

    expect(opened).toMatch(/<details[^>]*\bopen\b/);
    expect(opened).toContain('<summary class="callout-title">開いた状態</summary>');
  });

  test("大文字 IMPORTANT は GitHub、小文字 important は Obsidian の tip", async () => {
    const github = await render("> [!IMPORTANT]\n> 重要");
    const obsidian = await render("> [!important]\n> 重要");

    expect(github).toContain("callout-important");
    expect(github).toContain('<p class="callout-title">Important</p>');
    expect(obsidian).toContain("callout-tip");
    expect(obsidian).toContain('<p class="callout-title">Tip</p>');
  });

  test("マーカー行のインライン要素を本文として保つ", async () => {
    const html = await render("> [!NOTE] See **this**\n> next line");

    expect(html).toContain("<p>See <strong>this</strong>\nnext line</p>");
  });

  test("Obsidian のタイトルにインライン要素を使える", async () => {
    const html = await render("> [!note] **Title**\n> body");

    expect(html).toContain('<p class="callout-title"><strong>Title</strong></p>');
    expect(html).toContain("<p>body</p>");
  });

  test("タイトルと本文が同じ行にあってもインライン要素を分けられる", async () => {
    const html = await render("> [!note] Title **bold**\n> body");

    expect(html).toContain('<p class="callout-title">Title <strong>bold</strong></p>');
    expect(html).toContain("<p>body</p>");
  });

  test("リストなどのブロックを本文として保つ", async () => {
    const html = await render("> [!NOTE]\n> - 一つ目\n> - 二つ目");

    expect(html).toContain('<div class="callout-content">');
    expect(html).toContain("<ul>");
    expect(html).toContain("<li>一つ目</li>");
  });

  test("callout でない blockquote は触らない", async () => {
    const html = await render("> ただの引用");

    expect(html).toContain("<blockquote>");
    expect(html).toContain("ただの引用");
  });

  test("showTitle: false でタイトルを省略できる", async () => {
    const html = await render("> [!NOTE]\n> 本文", { callouts: { showTitle: false } });

    expect(html).toContain('<aside class="callout callout-note">');
    expect(html).not.toContain("callout-title");
    expect(html).toContain("<p>本文</p>");
  });

  test("titles で既定タイトルを差し替えられる", async () => {
    const html = await render("> [!NOTE]\n> 本文", {
      callouts: { titles: { note: "補足" } },
    });

    expect(html).toContain('<p class="callout-title">補足</p>');
  });

  test("callouts: false では変換しない", async () => {
    const html = await render("> [!NOTE]\n> 本文", { callouts: false });

    expect(html).toContain("<blockquote>");
    expect(html).toContain("[!NOTE]");
    expect(html).not.toContain("callout");
  });
});
