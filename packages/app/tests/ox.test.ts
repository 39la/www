import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import type { Page, PageCatalog } from "@saqula/app-core";
import { createLinkCards } from "@saqula/link-cards";
import { renderOx } from "../src/render/ox";

const root = fileURLToPath(new URL("../", import.meta.url));

const catalog = {
  resolve(target: string) {
    if (target === "Existing") {
      return { kind: "page", target, page: { path: "/existing/" } };
    }
    return { kind: "missing", target };
  },
} as unknown as PageCatalog<Page>;

function compact(html: string): string {
  return html.replace(/>\s+</g, "><");
}

function render(source: string) {
  return renderOx(
    root,
    source,
    `${root}content/ox-test.md`,
    catalog,
    "https://example.com",
    createLinkCards({ enabled: false }),
  );
}

describe("renderOx", () => {
  test("ox-content の Markdown 機能を既存の契約に合わせて描画する", async () => {
    const source = `# 見出し

行1
行2

:::message alert
注意
:::

> [!NOTE]
> コールアウト

[[Existing]] と [[Missing]]

脚注^[インライン]です。

\`\`\`ts
const value = 1;
\`\`\`
`;

    const result = await render(source);
    const html = compact(result.html);

    expect(html).toContain('<h1 id="見出し">');
    expect(html).toContain('class="header-anchor"');
    expect(html).toContain('<aside class="message message-alert">');
    expect(html).toContain(
      '<aside class="callout callout-note"><p class="callout-title">Note</p><div class="callout-content">',
    );
    expect(html).toContain('<a href="/existing/">Existing</a>');
    expect(html).toContain('class="is-missing"');
    expect(html).toContain('<section class="footnotes"');
    expect(html).toContain('<a href="#fnref-inline-1" aria-label="Back to reference 1">↩</a>');
    expect(result.html).toContain('<pre class="astro-code');
    expect(result.html).toContain("<br>");
    expect(result.toc).toEqual([{ depth: 1, text: "見出し", slug: "見出し", children: [] }]);
  });

  test("::: コンテナのクラスと本文ラッパーを既存の契約に合わせる", async () => {
    const source = `:::message
こんにちは
:::

:::message alert
警告
:::

:::message 独自タイトル
本文
:::

:::note info
補足
:::

:::note warn
注意
:::

:::note alert
重要
:::

:::details 詳細
中身
:::`;

    const { html: raw } = await render(source);
    const html = compact(raw);

    expect(html).toContain('<aside class="message">');
    expect(html).toContain('class="message message-alert"');
    expect(html).toContain('class="note note-info"');
    expect(html).toContain('class="note note-warn"');
    expect(html).toContain('class="note note-alert"');
    expect(html).not.toContain("ox-container-title");
    expect(html).not.toContain("独自タイトル");
    expect(html).toContain(
      '<details class="details"><summary>詳細</summary><div class="details-content">',
    );
    expect(html).toContain("<p>中身</p>");
  });

  test("Obsidian callout のタイトル・折りたたみ・別名を扱う", async () => {
    const source = `> [!note] **Title** bold
> body

> [!warning]- 折りたたみ
> 中身

> [!warning]+ 開いた状態
> 中身

> [!important]
> 重要

> [!hint] ヒント
> 本文

> [!fail] 失敗
> 本文

> [!quote] 引用
> 本文

> [!NOTE] See **this**
> next line`;

    const { html: raw } = await render(source);
    const html = compact(raw);

    expect(html).toContain(
      '<aside class="callout callout-note"><p class="callout-title"><strong>Title</strong> bold</p><div class="callout-content">',
    );
    expect(html).toContain("<p>body</p>");
    expect(html).toContain(
      '<details class="callout callout-warning"><summary class="callout-title">折りたたみ</summary><div class="callout-content">',
    );
    expect(html).toContain(
      '<details class="callout callout-warning" open><summary class="callout-title">開いた状態</summary>',
    );
    expect(html).toContain('<aside class="callout callout-tip"><p class="callout-title">Tip</p>');
    expect(html).toContain(
      '<aside class="callout callout-tip"><p class="callout-title">ヒント</p>',
    );
    expect(html).toContain(
      '<aside class="callout callout-failure"><p class="callout-title">失敗</p>',
    );
    expect(html).toContain(
      '<aside class="callout callout-quote"><p class="callout-title">引用</p>',
    );
    expect(raw).toContain("<p>See <strong>this</strong>\nnext line</p>");
    expect(raw).not.toContain("[!note]");
    expect(raw).not.toContain("[!hint]");
  });

  test("未対応の ::: は内容を保った directive にし、コードフェンス内は触らない", async () => {
    const source = `:::foo
**中身**

- item
:::

\`\`\`
:::bar
中身
:::
\`\`\``;

    const { html } = await render(source);

    expect(html).toContain('<div class="directive directive-unknown directive-foo">');
    expect(html).toContain("<strong>中身</strong>");
    expect(html).toContain("<li>item</li>");
    expect(html).not.toContain("directive-bar");
    expect(html).toContain(":::bar");
  });

  test("タスクリストに GFM のクラスを付ける", async () => {
    const source = `- [x] done
- [ ] todo
  - [x] child
- plain`;

    const { html } = await render(source);

    expect(html).toContain('<ul class="contains-task-list">');
    expect(html).toContain(
      '<li class="task-list-item"><input type="checkbox" checked disabled> done</li>',
    );
    expect(html).toContain('<li class="task-list-item"><input type="checkbox" disabled> todo');
    expect(html).toContain(
      '<li class="task-list-item"><input type="checkbox" checked disabled> child</li>',
    );
    expect(html).toContain("<li>plain</li>");
  });
});
