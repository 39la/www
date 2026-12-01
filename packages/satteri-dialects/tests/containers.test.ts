import { describe, expect, test } from "bun:test";
import { render } from "./render";

describe("::: containers", () => {
  test("Zenn の :::message", async () => {
    const html = await render(":::message\nこんにちは\n:::");

    expect(html).toContain('<aside class="message">');
    expect(html).toContain("<p>こんにちは</p>");
    expect(html).not.toContain(":::message");
  });

  test("Zenn の :::message alert", async () => {
    const html = await render(":::message alert\n警告\n:::");

    expect(html).toContain('<aside class="message message-alert">');
    expect(html).toContain("<p>警告</p>");
    expect(html).not.toContain(":::message");
  });

  test("Zenn の :::details は summary 付きの details になる", async () => {
    const html = await render(":::details タイトル\n中身\n:::");

    expect(html).toContain('<details class="details">');
    expect(html).toContain("<summary>タイトル</summary>");
    expect(html).toContain("<p>中身</p>");
  });

  test(":::details の label 形式もタイトルになる", async () => {
    const html = await render(":::details[タイトル]\n中身\n:::");

    expect(html).toContain("<summary>タイトル</summary>");
    expect(html).toContain("<p>中身</p>");
  });

  test(":::details{open} は開いた状態になる", async () => {
    const html = await render(":::details{open}\n中身\n:::");

    expect(html).toMatch(/<details[^>]*\bopen\b/);
    expect(html).toContain("<summary>Details</summary>");
  });

  test("ネストしたコンテナを両方変換する", async () => {
    const html = await render("::::details 外\n:::message alert\n中\n:::\n::::");

    expect(html).toContain('<details class="details">');
    expect(html).toContain('<aside class="message message-alert">');
    expect(html).toContain("<p>中</p>");
  });

  test("Qiita の :::note は severity をクラスに持つ", async () => {
    const html = await render(":::note warn\n注意\n:::");

    expect(html).toContain('<aside class="note note-warn">');
    expect(html).toContain("<p>注意</p>");
  });

  test("未知の ::: は内容を捨てずに警告対象にする", async () => {
    const html = await render(":::foo\n中身\n:::");

    expect(html).toContain('<div class="directive directive-unknown directive-foo">');
    expect(html).toContain("<p>中身</p>");
    expect(html).not.toContain(":::foo");
  });

  test("無効にしたコンテナは中身だけ残す", async () => {
    const html = await render(":::message\nこんにちは\n:::", {
      containers: { message: false },
    });

    expect(html).not.toContain("message");
    expect(html).toContain("<p>こんにちは</p>");
  });

  test("containers: false では blockquote だけ処理する", async () => {
    const html = await render(":::message\nこんにちは\n:::\n\n> [!NOTE]\n> 本文", {
      containers: false,
    });

    expect(html).not.toContain('<aside class="message">');
    expect(html).toContain('<aside class="callout callout-note">');
  });
});
