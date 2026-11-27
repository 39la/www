# Design / Typography

CSS・組版・目次・脚注・テーマの検討メモ。

> 実装状況: トークン契約（`src/styles/tokens.css`）、CSSの分割、脚注・目次、色・本文・トップの3軸、Scrapbox / Brutal / Grid を軸にした本文・トップのデザイン、Cosense の見出し写像、自動要約まで実装済み。実ブラウザでの微調整と、一括プリセットは残り。

## 0. 結論

1. まず **本文の行長・行間・余白をトークン化**する。`--measure: 48rem` は日本語には広い（約45〜48字）。`36〜38em` を基準に。
2. **`overflow-wrap: anywhere` を外す**。英単語がどこでも切れる。`break-word` + `line-break: strict` + `word-break: auto-phrase`（対応時）へ。
3. **`.sr-only` が無い**ため、Markdown 脚注の見出し `Footnotes` がそのまま見えている。脚注 CSS とセットで追加する。
4. 目次は **Astro の `render()` が返す `headings`** からビルド時に生成する。JS はスクロール追従だけ任意で。
5. テーマは「トークンだけ」では Scrap / Grid を表現できない。`@layer theme` を1段追加し、**テーマ = トークン + 構造の上書き**に拡張する。
6. 本文とトップは分けて考える。候補は **Rich + Scrap**（Scrapbox デフォルト）、**Brutal + Brutal**（brutalism）、**Minimal + Default**（静か）、**Default + Grid / Swiss**（技術メモ）。

---

## 1. 現状の整理

### 良い点

- パレット（色）とテーマ（色以外）が分離されている。
- `@layer reset, base, layout, components, utilities` で優先順位が明確。
- 色がすべて CSS 変数経由。直書きが無い。
- `text-wrap: balance` / `pretty`、`::selection`、`:focus-visible`、skip link など基本が押さえられている。
- Web フォントを読み込んでいない（`@fontsource-variable/noto-sans-jp` は OG 画像用）。日本語フォントの転送量を考えると正解。

### 課題

| 項目       | 現状                                | 問題                              | 提案                                                      |
| ---------- | ----------------------------------- | --------------------------------- | --------------------------------------------------------- |
| 行長       | `--measure: 48rem`                  | 日本語で約45〜48字。長い          | `36〜38em`（约35字）                                      |
| 行間       | `html: 1.7` / `.page: 1.85`         | 2箇所で不一致。本文だけ変えている | `--leading-body` に統一。和文は `1.85〜1.95`              |
| 文字サイズ | 16px 固定                           | 大画面で少し小さい                | `clamp(1rem, 0.96rem + 0.18vw, 1.0625rem)`                |
| 折り返し   | `html { overflow-wrap: anywhere; }` | 英単語・URLが不必要に切れる       | `break-word`。URLだけ `anywhere`                          |
| 和文禁則   | 未指定                              | ブラウザ既定任せ                  | `line-break: strict`、`word-break: auto-phrase`（対応時） |
| 和欧混植   | 未指定                              | 英数字と日本語が詰まる            | `text-autospace: normal`（対応時）                        |
| 句読点     | 未指定                              | 行頭の括弧が空く                  | `text-spacing-trim: trim-start`（対応時）                 |
| 見出し     | h2 に下線、h3 はサイズのみ          | 階層が弱い。アンカー位置も未調整  | `scroll-margin-block-start`、テーマ別の見出し規則         |
| コード     | `font-size: .9em` のみ              | 行間・tab-size が未指定           | `line-height: 1.55`、`tab-size: 2`                        |
| 表         | `width: 100%`                       | 横に長い表がはみ出す              | ラッパーで `overflow-x: auto`（HTML契約に追加）           |
| 脚注       | GFM 脚注は出力される                | CSS が無い。`Footnotes` が見える  | `.sr-only` + 脚注 CSS                                     |
| 目次       | 無い                                | 長文で迷う                        | `headings` から生成                                       |
| テーマ     | トークンのみ                        | 本文とトップを混ぜてしまう        | 色 / 本文 / トップの3軸に分ける                           |

---

## 2. 組版の土台

### 2.1 トークン（`src/styles/body/default.css`）

```css
:root,
:root[data-theme="default"] {
  --font-sans:
    "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Noto Sans JP", system-ui,
    -apple-system, BlinkMacSystemFont, sans-serif;
  --font-serif: "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", Georgia, serif;
  --font-mono: ui-monospace, "SFMono-Regular", "Cascadia Mono", Consolas, monospace;

  /* 本文 */
  --font-size-body: clamp(1rem, 0.96rem + 0.18vw, 1.0625rem);
  --leading-body: 1.9;
  --leading-tight: 1.3;
  --leading-code: 1.55;
  --measure: 38em; /* 48rem から変更 */
  --measure-wide: 52em; /* コード・表の最大幅 */
  --para-gap: 0.85em;

  /* 余白は今の --space-* を維持しつつ、本文用に名前を付ける */
  --flow: 1rem;
}
```

`--measure` を `em` にすると、本文のフォントサイズに追従する。`rem` だとルート基準のままなので、本文サイズを変えたときに行長がずれる。

### 2.2 base

```css
@layer base {
  html {
    font-size: 100%;
    line-height: var(--leading-body);
    overflow-wrap: break-word; /* anywhere から変更 */
    text-size-adjust: 100%;
    font-kerning: normal;
    scrollbar-gutter: stable;
    scroll-behavior: smooth;
  }

  @media (prefers-reduced-motion: reduce) {
    html {
      scroll-behavior: auto;
    }
  }

  body {
    font-size: var(--font-size-body);
  }

  a {
    text-decoration-skip-ink: auto;
  }

  :focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
}
```

### 2.3 和文組み（`.prose`）

```css
@layer components {
  .prose {
    line-height: var(--leading-body);
    line-break: strict;
    word-break: normal;
    overflow-wrap: break-word;
  }

  @supports (word-break: auto-phrase) {
    .prose :is(p, li, dd) {
      word-break: auto-phrase; /* 文節単位で折る。Chrome系のみ */
    }
  }

  @supports (text-autospace: normal) {
    .prose {
      text-autospace: normal; /* 和欧間に自動でアキ */
    }
  }

  @supports (text-spacing-trim: trim-start) {
    .prose {
      text-spacing-trim: trim-start; /* 行頭の全角括弧を詰める */
    }
  }

  .prose a {
    overflow-wrap: anywhere; /* URLだけはどこでも折る */
  }
}
```

- `font-feature-settings: "palt" 1` は本文では **切る**。句読点が詰まりすぎる／字面が揺れることがある。見出しや UI だけなら可。
- `text-align: justify` は本文では **切る**。和文では川ができやすい。
- `hanging-punctuation` は Safari のみ。遊びとして残すなら Rich テーマで。

### 2.4 見出し・段落・リスト

```css
@layer components {
  .prose :is(h1, h2, h3, h4) {
    line-height: var(--leading-tight);
    letter-spacing: 0.01em;
    text-wrap: balance;
    scroll-margin-block-start: 5rem; /* 固定ヘッダー・アンカー用 */
  }

  .prose h2 {
    margin-block: calc(var(--para-gap) * 3) var(--para-gap);
    padding-block-end: 0.35em;
    border-block-end: 1px solid var(--border);
    font-size: clamp(1.3rem, 2.6vw, 1.6rem);
  }

  .prose h3 {
    margin-block: calc(var(--para-gap) * 2) calc(var(--para-gap) * 0.5);
    font-size: 1.15rem;
  }

  .prose h4 {
    margin-block: calc(var(--para-gap) * 1.5) calc(var(--para-gap) * 0.5);
    font-size: 1rem;
  }

  .prose > p + p {
    margin-block-start: var(--para-gap);
  }

  .prose :is(ul, ol) {
    padding-inline-start: 1.4em;
  }

  .prose li + li {
    margin-block-start: 0.25em;
  }

  .prose li::marker {
    color: var(--muted);
  }
}
```

見出しの上余白は「行間1つ分」ではなく、`--para-gap` の倍数で揃える。厳密なベースライングリッドが必要になったら、Grid テーマで `8px` 単位に寄せる。

### 2.5 コード・表

```css
@layer base {
  pre {
    padding: var(--space-4);
    border-radius: var(--radius);
    background: var(--code-bg);
    color: var(--code-text);
    line-height: var(--leading-code);
    tab-size: 2;
    overflow-x: auto;
  }

  :not(pre) > code {
    font-size: 0.875em;
    padding: 0.12em 0.35em;
  }
}

@layer components {
  .prose .table {
    width: 100%;
    font-variant-numeric: tabular-nums;
  }

  .prose th {
    white-space: nowrap;
  }
}
```

横に長い表は CSS だけでは限界がある。**Markdown / Cosense の表を `<div class="table-wrap">` で包む**のが本筋。`HTML.md` の契約に1行追加する。

### 2.6 リンク・選択・ターゲット

```css
@layer components {
  .prose a:not([data-link]) {
    text-decoration-thickness: 0.06em;
    text-underline-offset: 0.18em;
  }

  .prose a[data-state="missing"] {
    color: var(--danger);
    text-decoration-style: dotted;
    text-decoration-thickness: 0.08em;
  }

  .prose :is(h2, h3, h4):target {
    background: var(--accent-soft);
  }

  .prose [data-footnotes] li:target {
    background: var(--accent-soft);
    color: var(--text);
  }
}
```

### 2.7 印刷

```css
@media print {
  .prose :is(h2, h3, h4) {
    break-after: avoid;
    scroll-margin-block-start: 0;
  }

  .prose :is(figure, table, blockquote, pre) {
    break-inside: avoid;
  }

  .prose a[href^="http"]::after {
    content: " (" attr(href) ")";
    font-size: 0.8em;
    color: var(--muted);
  }

  .prose [data-footnotes] {
    break-before: auto;
  }
}
```

---

## 3. 目次

### 3.1 方針

- **ビルド時生成**。`render()` の `headings` を使う。JS は追従表示だけ。
- MDX は `h2` / `h3` を対象。`h1` はページタイトルなので除外。
- Cosense は現状 `h2/h3` を出さないため、最初は目次なし。将来 `strong[data-size="2|3"]` を `h2/h3` に写像する。
- 配置はデスクトップで右レール、モバイルで本文前のコンパクトなボックス。右レール推奨（本文の読み始めを邪魔しない）。長い目次を畳みたくなったら `<details>` に変える。

### 3.2 取得（`PageView.astro`）

```astro
let headings: MarkdownHeading[] = [];

if (isCosensePage(entry)) {
  // ...
} else {
  const rendered = await render(entry);
  Content = rendered.Content;
  headings = rendered.headings;
}
```

`PageLayout` に `headings` を渡し、`article` と `TableOfContents` を `.page-body` で包む。

```astro
<div class="page-body">
  <TableOfContents headings={headings} />
  <article class="page prose" ...>
    <slot />
  </article>
</div>
```

DOM 上は目次が先。デスクトップでは CSS Grid で右カラムへ、モバイルでは本文前に出す。

### 3.3 コンポーネント

```astro
---
interface Props {
  headings: { depth: number; slug: string; text: string }[];
}

const { headings } = Astro.props;
const items = headings.filter((h) => h.depth === 2 || h.depth === 3);
---

{
  items.length > 0 && (
    <nav class="toc" aria-labelledby="toc-title">
      <h2 class="toc-title" id="toc-title">目次</h2>
      <ol>
        {items.map((heading) => (
          <li data-depth={heading.depth}>
            <a href={`#${heading.slug}`}>{heading.text}</a>
          </li>
        ))}
      </ol>
    </nav>
  )
}
```

`h3` を入れ子の `<ol>` にするのが意味的には正しいが、まずはフラットな `<ol>` + `data-depth` で十分。見た目だけ字下げする。

### 3.4 CSS

```css
@layer layout {
  .page-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-5);
  }

  @media (min-width: 64rem) {
    .page-main {
      width: min(100% - 2rem, calc(var(--measure) + 18rem));
    }

    .page-body {
      grid-template-columns: minmax(0, var(--measure)) 14rem;
      gap: 4rem;
      justify-content: center;
      align-items: start;
    }

    .page-body > .page {
      grid-column: 1;
      grid-row: 1;
      width: 100%;
      max-width: none;
      margin-inline: 0;
    }

    .page-body > .toc {
      grid-column: 2;
      grid-row: 1;
      position: sticky;
      top: var(--space-5);
      max-height: calc(100dvh - var(--space-6));
      overflow-y: auto;
    }
  }
}

@layer components {
  .toc {
    padding: var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--muted);
    font-size: 0.85rem;
    line-height: 1.6;
  }

  .toc-title {
    margin-block-end: var(--space-2);
    color: var(--muted);
    font-size: 0.7rem;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .toc ol {
    display: grid;
    gap: 0.35em;
    list-style: none;
    padding: 0;
  }

  .toc li[data-depth="3"] {
    padding-inline-start: 0.9em;
    font-size: 0.95em;
  }

  .toc a {
    color: inherit;
    text-decoration: none;
  }

  .toc a:hover,
  .toc a[aria-current="location"] {
    color: var(--text);
  }

  .toc a[aria-current="location"] {
    font-weight: 600;
  }

  @media (min-width: 64rem) {
    .toc {
      padding: 0;
      border: 0;
      border-radius: 0;
      background: none;
    }
  }
}
```

### 3.5 スクロール追従（任意）

```js
const toc = document.querySelector(".toc");
const links = toc
  ? new Map(
      [...toc.querySelectorAll('a[href^="#"]')].map((a) => [
        decodeURIComponent(a.hash.slice(1)),
        a,
      ]),
    )
  : null;

if (toc && links) {
  const headings = [...document.querySelectorAll(".prose :is(h2, h3)")].filter((heading) =>
    links.has(heading.id),
  );

  const setCurrent = (id) => {
    for (const [key, link] of links) {
      if (key === id) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  };

  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible[0]) setCurrent(visible[0].target.id);
    },
    { rootMargin: "0px 0px -60% 0px", threshold: 0 },
  );

  headings.forEach((heading) => observer.observe(heading));
}
```

### 3.6 Cosense の目次

Cosense レンダラは見出しを `<strong data-size="1..4">` で出している。目次を出すには次のどちらか。

- **A. サイズ装飾を意味のある見出しに変える**。行全体が装飾なら `<h2>` / `<h3>` にする。`HTML.md` の契約変更。リンクグラフや CSS も揃う。
- **B. 目次だけ別途抽出する**。`data-size` と `data-indent` から擬似見出しを作る。本文の意味構造は変わらないが、目次と本文の対応が弱い。

推奨は A。Scrapbox の「大きい文字」は実質見出しなので、`h2` にしても違和感が少ない。ただしインライン装飾としての `[*** text]` もあるため、「行の先頭から行末までが装飾」のときだけ見出しにする。

---

## 4. 脚注

### 4.1 現状

Astro の GFM 脚注は既定で有効。出力は次の形（`mdast-util-to-hast` 標準）。

```html
<p>
  本文<sup
    ><a
      href="#user-content-fn-1"
      id="user-content-fnref-1"
      data-footnote-ref
      aria-describedby="footnote-label"
      >1</a
    ></sup
  >
</p>

<section data-footnotes class="footnotes">
  <h2 id="footnote-label" class="sr-only">Footnotes</h2>
  <ol>
    <li id="user-content-fn-1">
      <p>
        注の内容
        <a
          href="#user-content-fnref-1"
          data-footnote-backref
          aria-label="Back to reference 1"
          class="data-footnote-backref"
          >↩</a
        >
      </p>
    </li>
  </ol>
</section>
```

`.sr-only` は `utilities.css` にあり、`Footnotes` の見出しは視覚的に隠れる。実装済み。

### 4.2 CSS

```css
@layer utilities {
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }
}

@layer components {
  .prose sup {
    font-size: 0.7em;
    line-height: 0;
    vertical-align: super;
  }

  .prose [data-footnote-ref] {
    padding: 0.05em 0.25em;
    border-radius: 2px;
    font-variant-numeric: tabular-nums;
    text-decoration: none;
  }

  .prose [data-footnote-ref]:hover,
  .prose [data-footnote-ref]:target {
    background: var(--accent-soft);
    color: var(--text);
  }

  .prose [data-footnotes] {
    margin-block-start: calc(var(--space-6) * 1.5);
    padding-block-start: var(--space-4);
    border-block-start: 1px solid var(--border);
    color: var(--muted);
    font-size: 0.85em;
    line-height: 1.7;
  }

  .prose [data-footnotes] ol {
    padding-inline-start: 1.5em;
  }

  .prose [data-footnotes] li {
    scroll-margin-block-start: 5rem;
  }

  .prose [data-footnotes] li::marker {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }

  .prose [data-footnotes] li:target {
    background: var(--accent-soft);
    color: var(--text);
  }

  .prose .data-footnote-backref {
    margin-inline-start: 0.35em;
    text-decoration: none;
    opacity: 0.6;
  }

  .prose .data-footnote-backref:hover {
    opacity: 1;
  }
}
```

### 4.3 ラベルの日本語化

Sätteri では `markdown.gfm.footnotes` 系の設定があるか要確認。`unified` に切り替えるなら `remarkRehype.footnoteLabel: "脚注"`。

```js
// unified を使う場合の例
remarkRehype: {
  footnoteLabel: "脚注",
  footnoteBackLabel: (index) => `注${index + 1}へ戻る`,
}
```

Sätteri のままなら、視覚的には `.sr-only` で隠れるので問題は小さい。スクリーンリーダー利用者には英語のまま聞こえるため、余裕があれば設定を調べる。

### 4.4 サイドノート（任意・第2段階）

広い画面では脚注を右マージンに置きたい。ただし CSS だけでは「参照位置の隣」に置けない。

- **本筋**: まず末尾脚注として完成させる。印刷・no-JS・アクセシビリティの基準。
- **拡張**: `@media (min-width: 72rem)` のときだけ JS で `li` の内容を複製し、参照を含むブロックの直後に `<aside class="sidenote">` を挿入。元の `[data-footnotes]` は残す（印刷・no-JS 用）。複製時は `id` を削り、戻りリンクだけ張る。
- `float: footnote` は paged media 用で、通常の画面では使えない。`anchor()` もまだ実験的。

```css
.sidenote {
  float: inline-end;
  clear: inline-end;
  width: 14rem;
  margin-inline-end: calc(-14rem - 2rem);
  color: var(--muted);
  font-size: 0.8em;
  line-height: 1.6;
}

@media (max-width: 71.99rem) {
  .sidenote {
    display: none;
  }
}
```

### 4.5 Cosense の脚注

`.csn` には脚注記法が無い。選択肢は3つ。

- **A. MDX だけ脚注を使う**。今すぐ可能。Cosense は `Note` コンポーネントや入れ子行で補う。
- **B. `[^1]` を Cosense レンダラで後処理**する。`renderCosense` に脚注収集を追加。実装量は中。
- **C. Scrapbox 文化に合わせて、入れ子行を注釈としてスタイル**する。`data-indent="1"` の行を小さく薄くする。意味は曖昧。

推奨は A。Cosense は「注」よりも「関連ページ」で解決する文化なので、無理に脚注を入れない。

---

## 5. テーマ

### 5.0 3軸

見た目は色・本文・トップで分ける。

- `src/styles/palettes/<id>.css`: 色だけ。`html[data-palette]`。
- `src/styles/body/<id>.css`: 本文のフォント・行間・行の装飾。`html[data-theme]`。
- `src/styles/index/<id>.css`: トップページのカード・リスト・グリッド。`html[data-index-theme]`。
- 一覧は `src/lib/appearance.ts`。`palette` / `bodyTheme` / `indexTheme` を `localStorage` に保存する。
- 本文テーマは `.page` / `.prose` / `.line` / `.toc` / 脚注まわりだけを触る。トップテーマは `.index` / `.page-list` / `.page-item` と、indexページのヘッダーだけを触る。
- どちらも各コンポーネントの末尾で上書きする。色は変えない。

### 5.1 本文テーマ

| テーマ (id)         | 狙い                | 行長 | 特徴                                               |
| ------------------- | ------------------- | ---- | -------------------------------------------------- |
| Scrapbox (`rich`)   | Scrapbox デフォルト | 44em | 行の点、薄いインデント線、青リンク、影なし         |
| Calloc (`calloc`)   | calloc134.com       | 42em | 丸ゴシック、32px方眼、1.6px罫線、6px角丸、ハード影 |
| Grid (`grid`)       | 方眼と番号          | 42em | 40pxの方眼、h2の通し番号、罫線の目次               |
| Brutal (`brutal`)   | brutalism           | 44em | アクセント色のタイトル、3px罫線、ハード影、等幅UI  |
| Default (`default`) | 中立                | 38em | 素直なサンセリフ。罫線は最小限                     |
| Minimal (`minimal`) | 静か                | 36em | 点・罫線・影を捨てる。行間 1.95                    |

**Scrapbox (`rich`)** は Scrapbox のデフォルトに寄せる。行の点は `--line-dot-display`、行のホバーは `--line-hover-bg`、インデント線は `--line-guide` で切り替える。

```css
:root[data-theme="rich"] {
  --measure: 44em;
  --leading-body: 1.82;
  --para-gap: 0.5em;
  --line-dot-display: block;
  --line-dot-size: 0.32em;
  --line-text-padding: 1.05em;
  --line-hover-bg: var(--surface-muted);
  --line-guide: 1px solid var(--border);
}
```

**Calloc (`calloc`)** は calloc134.com の空気を本文に持ち込む。M PLUS Rounded 1c 系の丸ゴシック、32pxの方眼、1.6pxの黒い罫線、6pxの角丸、ハードなオフセット影。見出しは黒い罫線 + 青いドット、引用・注・目次は角丸の箱にする。リンクは本文で読めるように `--link-color` を少し暗い青にする。

**Grid (`grid`)** は calloc134.com の32px方眼を、本文にも持ち込む。`.page` に薄い方眼を敷き、`h2` に `counter(section, decimal-leading-zero)` を振る。目次も同じ番号で揃える。

**Brutal (`brutal`)** は `scrapbox.io/saqula/settings-theme-brutalism` の構造を参考にする。

- タイトルはアクセント色のベタ塗り + 2pxのオフセット影。
- h2 は 3px の下線 + アクセント色の角丸なしスクエア。
- 罫線は 2px、角丸なし。
- note / code / 目次は 4px のオフセット影。
- 色は `palettes/brutal.css`（Brutal Blue）と組み合わせると基準に近い。

### 5.2 トップテーマ

| テーマ (id)         | 形             | 列            | 特徴                                                              |
| ------------------- | -------------- | ------------- | ----------------------------------------------------------------- |
| Scrapbox (`scrap`)  | 正方形グリッド | 4 / 3 / 2 / 1 | 1px罫線、4px角丸、影なし、青タイトル                              |
| Calloc (`calloc`)   | 方眼の正方形   | 4 / 3 / 2 / 1 | 32px方眼、1.6px枠、6px角丸、カテゴリチップ、ホバーで -2px + 4px影 |
| Grid (`grid`)       | 方眼の正方形   | 4 / 3 / 2 / 1 | 32px方眼、番号、6px角丸、ホバーで -2px + 4px影                    |
| Brutal (`brutal`)   | 正方形カード   | 4 / 3 / 2 / 1 | アクセント色のヘッダー、2px枠、4pxの黒/白オフセット影             |
| Swiss (`swiss`)     | 正方形グリッド | 3 / 2 / 1     | 共有1px罫線、アクセント色の番号、強い見出し                       |
| Default (`default`) | カードグリッド | auto-fill     | 角丸・影・要約3行                                                 |

- カードはすべて `.page-link::after` のストレッチリンクで、箱全体をクリックできる。
- 各テーマとも `aspect-ratio: 1/1`。列数は `--index-columns` で持ち、画面幅で 4→3→2→1 のように落とす。40rem 以下ではカードを `aspect-ratio: auto` にしてリストに近づける。
- カードは `[data-card-grid]` に集約し、一覧と関連ページで共有する。
- `Scrapbox` は 1px罫線 + 影なし。`Calloc` は32px方眼 + 1.6px枠 + 6px角丸 + カテゴリチップ + ハード影。`Grid` は方眼 + 番号 + 角丸6px + ホバーで持ち上がるハード影。`Brutal` はアクセント色のヘッダー + 2px枠 + オフセット影。`Swiss` は `gap: 0` の共有罫線 + アクセント番号。
- 番号・カテゴリラベル・矢印は CSS の `::before` / `.page-meta` で出す。`.page-meta` は `default` / `scrap` では隠す。`Calloc` は `.page-meta` をカテゴリチップにし、`data-source` で色を変える。
- calloc134.com の「32px方眼、黒い罫線、余白、カテゴリラベル、ホバーの持ち上がり」は `Calloc` に取り込み、`Grid` は方眼 + 番号の編集的な解釈にする。

### 5.3 参考

- **Scrapbox デフォルト**（`scrapbox.io/kkofu/`）: 白背景、青リンク、赤リンク、行の点、薄いインデント線。本文 `rich` とトップ `scrap`、パレット `scrapbox` の基準。
- **Brutalism**（`scrapbox.io/api/code/saqula/settings-theme-brutalism/style.css`）: `#0000FF` / `#000` / `#FFF`、Zen Kaku Gothic New と IBM Plex Mono、2px枠、4pxオフセット影。本文 `brutal`、トップ `brutal`、パレット `brutal` の基準。
- **calloc134.com**: `#1e9ce8` / `#9bd0f5` / `#0e1116` / `#8a95a4` / `#dceefa`、M PLUS Rounded 1c と JetBrains Mono、32pxの方眼、1.6px罫線、6px角丸、ホバー時の `translate(-2px,-2px)` + 4pxのハード影、カテゴリラベル、矢印。`Calloc` の基準。`Grid` は方眼 + 番号の編集的な解釈。
- **やさしいインターネット / Zenn / baku89.com**: 余白と読みやすさの参考。特定テーマにはせず、行長と余白に活かす。

Webフォントは読み込まず、システムフォントでフォールバックする。`Zen Kaku Gothic New` / `IBM Plex Mono` / `JetBrains Mono` が入っていれば近くなる。

### 5.4 実装メモ

- 一覧の基本構造は `components/cards.css` の `[data-card-grid]`。トップのヘッダーと切り替えは `page/index.css`。
- カードは罫線の共有で組む（`border-block-start` / `border-inline-start` をグリッド、各セルに下と右）。角丸・影は使わない。
- `--index-*` / `--card-*` はトップ側のトークン。本文テーマは触らない。
- 本文テーマの `--font-sans` は全体に効く。UIまで含めて雰囲気を揃えるため。
- `data-page-kind="index"` で、トップテーマのヘッダー変更を index ページだけに閉じ込める。トップテーマの select も index ページだけに出す。
- 色はパレットだけ。Brutal はアクセント色をそのまま使う。
- 要約が frontmatter に無いページは、`pageSummary()` が本文の最初の段落から作る。カード・OGP・llms.txt で同じ要約を使う。

### 5.5 CSS の構造

```
src/styles/
  layers.css            レイヤー順の正本
  tokens.css            全トークン（@layer base）
  colors.css            色の意味トークン（@layer base）
  typeset.css           組版（改行・折り返し・和文の約物・行の流れ・分割）
  base.css              reset + 要素の基本
  utilities.css         sr-only / print / reduced motion
  layout/
    shell.css           シェル・メイン・2カラム・印刷
    topbar.css          ブランド・select・検索・スキップリンク
    footer.css          フッター（全幅）
  page/
    index.css           INDEX のヘッダーと切り替え
    prose.css           本文・脚注・表・メディア
  components/
    labels.css          小見出しの共有スタイル
    cards.css           カードグリッド（一覧と関連ページで共有）
    toc.css             目次
    relations.css       翻訳通知・関連ページ
    code.css            コードブロック・Shiki
    cosense.css         Cosense の行・インデント・リンク状態
    link-preview.css    リンクプレビューの Popover
  palettes/*.css        色（@layer base）
```

- `layout` は「幅・グリッド・配置」、`components` は「構造名に対応する見た目」に分ける。`layout/topbar.css` はトップバーの中身、`layout/shell.css` はページ全体の枠。
- トークンは `tokens.css` の `@layer base` に置く。unlayered の宣言はレイヤーを貫通して勝つため、テーマのトークンも必ずレイヤーに入れる。
- `--control-*` は select / search / tool button の共通契約。`--topbar-*` / `--brand-*` もトークン化し、トップテーマで変えるときは `body[data-page-kind="index"]` にスコープして記事ページに漏らさない。
- `--label-*` は目次・注・関連ページの小見出しの共通契約。件数の数値ラベルも `components/labels.css` に集約する。
- `--focus-ring-*` / `--notice-*` / `--toc-width` / `--page-gutter` も共通トークン。
- セレクタは `.page` / `.prose` / `.page-list` / `.page-item` / `.toc` / `.line` をフックにする。テーマ用のクラスを増やさない。
- ダークモードは `prefers-color-scheme` でパレットだけが切り替わる。テーマは色を直接書かない。
- コードは Shiki の `css-variables` テーマを使い、`--astro-code-*` を `--code-*` に写像する。`pre` のインラインstyleは変数参照だけになる。
- Default テーマは `tokens.css` の基準値そのもの。`body/default.css` は書体だけ、`index/default.css` はコメントだけを持つ。
- 各テーマは `tokens.css` との差分だけを持つ。今回の整理で、本文・トップテーマから既定値と同一の宣言を削除した（約70行）。
- 追加手順は `src/styles/README.md` にまとめる。

## 6. 実装順

### Phase 1: 本文の土台（HTML 変更なし）

- `default.css` にトークン追加。`--measure` を `38em` に。
- `base.css` の base を修正（`overflow-wrap`、`font-size`、和文組み）。
- `.sr-only` を追加。
- 脚注 CSS を追加。
- 見出しの `scroll-margin`、コードの行間、`::marker`。
- 確認: 長い `.csn`、`diary`、モバイル、印刷、ライト/ダーク。

### Phase 2: 目次

- `TableOfContents.astro` を追加。
- `PageView.astro` で `render()` の `headings` を取得。
- `PageLayout.astro` に `.page-body` を追加。
- `HTML.md` に目次の契約を追加。
- スクロール追従は任意。まずは静的で。

### Phase 3: テーマ基盤 + 本文 / トップ

- `layers.css` で `@layer theme` を追加。
- `src/styles/body/` に Default / Rich / Minimal / Brutal。
- `src/styles/index/` に Default / Scrap / Grid / Swiss / Brutal。
- `appearance.ts` に3軸を登録し、`Layout.astro` で import。
- ヘッダーに配色・本文・トップの3つのセレクトを追加（トップは index ページだけ）。

### Phase 4: 仕上げ

- [x] 実ブラウザでの見た目調整（Scrapbox / Brutal / Grid / モバイル / ダーク / ホバー）。
- [x] Cosense の見出し写像（目次対応）。
- [x] 印刷 CSS の強化。
- [x] CSS をトークン + 役割別ファイルに分割。
- [ ] 配色 + 本文 + トップを一括で切り替えるプリセット。
- [ ] テーマごとのビジュアル回帰（スクリーンショット）。
- ページ単位のテーマ指定（frontmatter）は、必要になったら。

---

## 7. 決めること

1. **既定の配色**: Scrapbox / Calloc / Rose Pine / Brutal Blue / Catppuccin。既定は Scrapbox。
2. **既定の本文テーマ**: Scrapbox (`rich`) / Calloc / Grid / Brutal / Default / Minimal。既定は Scrapbox。
3. **既定のトップテーマ**: Scrapbox (`scrap`) / Calloc / Grid / Brutal / Swiss / Default。既定は Scrapbox。
4. **目次の位置**: 右レール + モバイルは本文前。実装済み。
5. **行長**: Scrapbox 44em / Calloc 42em / Grid 42em / Brutal 44em / Default 38em / Minimal 36em。
6. **テーマの適用単位**: サイト全体 + localStorage。ページ単位は必要になったら。
7. **Cosense の見出し**: `strong[data-size]` を `h2/h3` に写像する。実装済み。

---

## 8. プレビュー

ライトモード、1440px の一覧。画像は `docs/design/` に置いている。ページ画像へのリンクも添える。

### Scrapbox

![Scrapbox の一覧](docs/design/scrapbox-index.jpg)

[本文ページ](docs/design/scrapbox-page.jpg)

### Brutalism

![Brutalism の一覧](docs/design/brutal-index.jpg)

[本文ページ](docs/design/brutal-page.jpg)

### Grid

![Grid の一覧](docs/design/grid-index.jpg)

[本文ページ](docs/design/grid-page.jpg)

### Calloc

![Calloc の一覧](docs/design/calloc-index.jpg)

[本文ページ](docs/design/calloc-page.jpg)

モバイルは 390px で、Scrapbox / Brutalism / Grid / Calloc の一覧・本文を確認済み。トップバーはモバイルでは静的、一覧は1カラムに落ちる。
