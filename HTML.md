# HTML contract

## 原則

- 意味は要素で表す（`article` / `nav` / `ul` / `li` / `blockquote` / `table` / `figure` など）。
- HTML 要素だけでは表せない差異・状態を `data-*` で出す。
- 見た目を表すクラス名を増やさない。クラスは構造名に限定する。
- inline style は使わない。
- CSS がなくても読める順序・構造を保つ。

CSS からは、たとえば次のように参照できる。

```css
article[data-format="cosense"] .line[data-indent="1"] {
  /* ... */
}
a[data-link="internal"][data-state="missing"] {
  /* 赤リンク */
}
```

## ページシェル

```html
<html lang="ja|en" data-site="saqula" data-palette="cobalt">
  <head>
    <link rel="canonical" href="https://saqu.la/.../" />
    <link rel="alternate" type="text/markdown" href="/raw/....mdx" title="Source" />
    <link rel="sitemap" type="application/xml" href="/sitemap.xml" />
  </head>
  <body
    data-page-kind="index|page|404"
    data-slug="..."
    data-lang="ja|en"
    data-format="markdown|cosense"
    data-source="..."
  >
    <a class="skip-link" href="#main">本文へ</a>
    <header class="topbar">...</header>
    <main id="main" class="page-main">
      <nav class="breadcrumb">...</nav>
      <article
        class="page prose"
        data-format="markdown|cosense"
        data-source="notes|dev|diary|idea|links|scraps"
        data-slug="..."
        data-lang="ja|en"
      >
        ...
        <footer class="entry-footer">
          <p class="entry-author"><a href="/">saqula</a></p>
          <p class="entry-permalink">
            <a href="https://saqu.la/.../" rel="bookmark">パーマリンク</a>
          </p>
        </footer>
      </article>
    </main>
    <footer class="site-footer">
      <p><a href="/">saqula</a> — saqula's scrap.</p>
      <nav aria-label="サイト情報">
        <a href="/llms.txt">llms.txt</a> · <a href="/sitemap.xml">sitemap</a>
      </nav>
    </footer>
  </body>
</html>
```

- `data-page-kind`: ページの種類。`index` / `page` / `404`。
- `data-palette`: 配色。`scrapbox` / `rosepine` / `brutal` / `cobalt` / `catppuccin`。本文とトップは Cobalt 固定なので `data-theme` / `data-index-theme` / `data-decor` は持たない。
- `data-format`: 本文の形式。`markdown`（`.md` / `.mdx`）または `cosense`（`.csn`）。
- `data-source`: コンテンツルート直下のディレクトリ名。直下のファイルでは属性を出さない。
- `data-slug`: URL に使う名前（ディレクトリを除いたファイル名）。
- `data-format` / `data-source` は本文の `article` だけでなく `body` にも出す。ページ全体のテーマ分岐に使える。index では出ない。
- `data-lang` は `ja` / `en`。`html[lang]` と揃える。
- `<title>` は `ページタイトル | saqula`。トップだけ `saqula`。`og:title` はサイト名サフィックスなしのページタイトル。
- `.prose` は本文の共通スコープ。テーマはここを起点にしてもよい。
- `.topbar` の背景と罫線は画面幅いっぱい。中身は `padding-inline: max(var(--page-gutter), calc((100% - var(--page-width)) / 2))` でページ幅に揃える。
- `canonical` は絶対URL。404 は canonical を出さず、`<meta name="robots" content="noindex">` を出す。
- `raw: true` のページには `rel="alternate"` で生データを出す。`.md` / `.mdx` は `text/markdown`、`.csn` は `text/plain`。
- `skip-link` の遷移先は `main#main`。

## 目次

Markdown / MDX の `h2` / `h3`、または Cosense の行全体のサイズ装飾からビルド時に生成する。

```html
<main class="page-main" id="main" data-toc="true">
  <nav class="breadcrumb">...</nav>

  <div class="page-body" data-toc="true">
    <nav class="toc" aria-labelledby="toc-title">
      <h2 class="toc-title" id="toc-title">目次</h2>
      <ol>
        <li data-depth="2"><a href="#見出し">見出し</a></li>
        <li data-depth="3"><a href="#小見出し">小見出し</a></li>
      </ol>
    </nav>

    <article class="page prose">...</article>

    <aside class="link-relations">...</aside>
  </div>

  <hr />
  <nav class="page-footer-nav">...</nav>
</main>
```

- `data-toc="true"` は目次があるページだけ。`main` と `.page-body` の両方に出す。
- 目次は `h2` / `h3` のみ。`h1` と脚注の `#footnote-label` は除外する。
- `data-depth` は表示上の字下げ用。`h3` は `3`。
- デスクトップでは `.page-body` の2カラム目にsticky表示。モバイルでは本文前のボックス。
- スクロール追従は `aria-current="location"` を付けるだけ。JSが無くても読める。
- 目次が無いページでは `.page-body` は1カラム。

## 本文装飾（見出し・目次）

見出しと目次は装飾なしで固定。`@layer decor` で theme の後に上書きする。

- 見出し: h2 / h3 の罫線・背景・余白と h2 の `::before` を外す。h4 だけ `--muted`。
- 目次: 箱・罫線・影を外し、リンクのリストにする。現在位置だけ `--ink` と太字。
- `data-decor` は持たない。装飾を戻すときは `src/styles/decor/` の CSS を外す。

## リンクプレビュー

本文と関連ページの内部リンクに、hover / focus でプレビューを出す。

- `/link-previews.json` が `{ path, title, summary, source, lang }` の配列を返す。
- JS が `body` に `.link-preview`（`popover="manual"`, `role="tooltip"`）を1つ作り、初回 hover 時に JSON を遅延取得する。
- 対象は `.prose a[href]` と `.link-relations a[href]` の同一オリジン・内部リンク。現在ページ、`target` 付き、`data-no-preview` 付きは除外する。
- Popover + CSS Anchor Positioning が使える場合は `anchor()` で配置する。非対応の場合は JS が `--preview-left` / `--preview-top` を入れて固定配置する。
- 表示中はリンクに `aria-describedby="link-preview"` を付け、閉じると元に戻す。
- プレビューの枠・影は `--preview-border` / `--preview-radius` / `--preview-shadow`。本文テーマが上書きする。

## 脚注

Markdown / MDX の GFM 脚注を使う。HTMLは `mdast-util-to-hast` の標準出力。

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

- `[data-footnotes]`、`[data-footnote-ref]`、`.data-footnote-backref` をCSSのフックにする。
- 見出し `#footnote-label` は `.sr-only` で視覚的に隠す。目次からは除外する。
- `:target` で参照元・注を行ハイライトする。
- Cosense ページには脚注記法が無い。現状は MDX 限定。

## 言語

- 使う言語は `site.languages` に並べる。先頭が既定言語（接尾辞なしのファイル）。省略時は `["ja"]`。
- 接尾辞は `foo.<lang>.<ext>` → `/<lang>/foo/`。接尾辞として扱うのは `site.languages` の言語だけ。
  - `OpenFront.io` や `saqu.la` のようなドメイン名、`roadmap.sh`（`sh` は `sr-Latn` に正規化される）、`p5.js`、`robots.txt` はファイル名の一部として扱う。
  - `Intl` だけでは「言語のつもり」と「名前の一部」を区別できないので、一覧は明示する。
- 既定言語の slug が、使っている言語のプレフィックス（`/en/` など）と衝突する場合は `content.conflicts` で扱う。
- index は分割しない。`/` に全言語のカードが混在し、各カードに `data-lang` が付く。
- `<html lang>` / `data-script` / `body[data-lang]` / `article[data-lang]` を出す。`data-script` は `cjk` / `latin` で、組版の切り替えに使う。
- 翻訳があるページは `hreflang` と翻訳通知を出す。

```html
<link rel="alternate" hreflang="ja" href="https://saqu.la/foo/" />
<link rel="alternate" hreflang="en" href="https://saqu.la/en/foo/" />
<link rel="alternate" hreflang="x-default" href="https://saqu.la/foo/" />

<nav class="translation-notice" aria-label="言語">
  <span>この記事には英語版があります。</span>
  <a href="/en/foo/" hreflang="en" lang="en">English</a>
</nav>
```

- 自動リダイレクトはしない。
- 英語ページから日本語ページへのCosenseリンクフォールバックは `data-lang="ja"` を持つ。

## 一覧ページ

```html
<ul class="page-list" data-page-list data-text-size="normal|large">
  <li
    class="page-item"
    data-search-item
    data-format="markdown|cosense"
    data-lang="ja|en"
    data-source="..."
    data-slug="..."
    data-search="..."
  >
    <span class="page-thumb" aria-hidden="true">
      <img src="..." alt="" loading="lazy" decoding="async" />
    </span>
    <a class="page-link" href="/..." aria-label="...">
      <span class="page-meta">docs</span>
      <span class="page-title">...</span>
      <span class="page-summary">...</span>
    </a>
  </li>
</ul>
```

- カード全体がリンク。`.page-link` の `::after` を `position: absolute; inset: 0` にして、`.page-item` の余白までクリック領域を広げる。
- `div` は使わない。タイトルと要約は `<span>`。
- `.page-meta` は `data-source` の表示用。Cobalt は通常カードでは表示し、画像カード（`.page-thumb` あり）では隠す。
- 要約は frontmatter の `summary` が無い場合、本文の最初の段落から自動生成する（`pageSummary()`）。
- サムネイルは frontmatter の `thumbnail`（`/images/...` か `https://...`）を優先し、無ければ本文の最初のリモート画像を使う（`pageThumbnail()`）。相対パスと SVG・アイコン画像は自動では拾わない。
- `.page-thumb` は `components/index.css` では `display: none`。トップテーマが `display: block` にしたときだけ見える（Cobalt は画像を全面に敷き、タイトルをチップにする）。
- `data-text-size`: `Aa` ボタンで切り替わる表示状態。`normal` / `large`。
- `data-search-item` と `data-search` は絞り込み用の JS フック。CSS のためには使わない。
- `data-filter`, `data-filter-count`, `data-empty`, `data-search-form`, `data-text-size-toggle` も JS フック。

## Cosense ページ

```html
<h1 data-block="title" data-line="0">...</h1>

<ul class="lines">
  <li class="line" data-indent="0" data-line="1" data-kind="text">
    <div class="line-content">
      <p>...</p>
    </div>
    <ul class="lines">
      <li class="line" data-indent="1" data-line="2" data-kind="text">
        <div class="line-content"><p>...</p></div>
      </li>
    </ul>
  </li>
</ul>
```

- `data-line`: 元ファイルの 0 始まり行番号。タイトル行が `0`。
- `data-indent`: 行頭のインデント数。CSS で字下げを再現するための値。
- `data-kind`: `text` / `quote` / `monospace`。
  - `text` → `<p>`
  - `quote` → `<blockquote><p>`
  - `monospace` → `<pre><code>`
- 空行は出力しない。

### コードブロック・表

```html
<figure
  class="code-block"
  data-block="code"
  data-indent="0"
  data-line="10"
  data-filename="example.ts"
>
  <figcaption>example.ts</figcaption>
  <pre><code>...</code></pre>
</figure>

<table class="table" data-block="table" data-indent="0" data-line="20" data-name="...">
  <caption>
    ...
  </caption>
  <thead>
    <tr>
      <th scope="col">...</th>
    </tr>
  </thead>
  <tbody>
    ...
  </tbody>
</table>
```

- `data-filename` / `data-name` は空のとき属性を出さない。
- 表の 1 行目は `thead`、残りは `tbody`。
- 見出しセルは `th scope="col"`。Cosense レンダラは付与する。MDX の Markdown テーブルは Astro 側の出力なので未対応。

### リンク

```html
<a href="/..." data-link="internal" data-state="resolved" data-target="...">...</a>
<a href="/?q=..." data-link="internal" data-state="missing" data-target="...">...</a>
<span data-link="internal" data-state="text" data-target="...">...</span>
<a href="/..." data-link="hashtag" data-state="resolved|missing|text" data-target="...">#...</a>
<a href="https://..." data-link="external" rel="noreferrer">...</a>
<a
  href="https://scrapbox.io/..."
  data-link="project"
  data-project="..."
  data-title="..."
  rel="noreferrer"
  >...</a
>
```

- `resolved`: 通常のリンク。
- `missing`: 解決できないリンク（赤リンク）。`href` は `/?q=タイトル`。
- `text`: `<a>` を外してテキストだけ残す。
- この設定が効くのは Cosense の内部リンク・ハッシュタグ。MDX に直接書いた Markdown リンクは書き換えない。
- `data-link="image|embed|location"` も使う。
- 言語フォールバックなど、言語が確定している内部リンクには `data-lang` が付くことがある。

### リンク関係

本文の下に、リンクグラフから `aside.link-relations` を出す。関係が1つもなければ出さない。

```html
<aside class="link-relations" aria-labelledby="link-relations-title">
  <h2 id="link-relations-title">関連ページ</h2>
  <section
    class="link-relations-group"
    data-relation="outgoing"
    aria-labelledby="link-relations-outgoing"
  >
    <h3 id="link-relations-outgoing">
      このページからのリンク
      <span class="link-relations-count">1</span>
    </h3>
    <ul class="link-relations-list">
      <li class="link-relations-item" data-lang="ja" data-source="scraps">
        <a class="link-relations-link" href="/foo/" hreflang="ja" lang="ja">foo</a>
      </li>
    </ul>
  </section>
  <section data-relation="incoming">...</section>
  <section data-relation="two-hop">...</section>
</aside>
```

- `outgoing`: このページからのリンク
- `incoming`: このページへのリンク（被リンク）
- `two-hop`: 無向グラフで距離2。自分と直接リンクを除く
- 対象は本文中のリンクのみ。Cosense内部リンク・ハッシュタグ、MDXのMarkdownリンク
- 外部リンク、projectリンク、翻訳リンク、indexは含めない
- `build:false` / `graph:false` は除外。`links:text|missing` のターゲットは辺にしない
- MDXのJSX `<a>`や生HTMLアンカーは未対応
- CSSは `.link-relations` 以下で適用済み。テーマごとに罫線・影が変わる。

### 装飾・メディア

- 装飾は意味のある要素を使う: `<strong>` / `<em>` / `<u>` / `<del>`。
- 行全体がサイズ装飾のときは見出しにする。`[** text]` → `<h3 id="...">`、`[*** text]` 以上 → `<h2 id="...">`。行の一部だけの装飾は従来どおり `<strong data-size="1..4">`。
- 見出しの `id` は本文テキストから作り、重複には `-1` を付ける。目次はこの `id` を使う。
- `img` / `video` は `data-large="true"` を持つことがある。
- 画像リンクは `<a data-link="image">`、埋め込みは `<a data-link="embed" data-provider="..." data-embed-kind="...">`。
- 位置情報は `<a data-link="location" data-lat="..." data-lon="..." data-zoom="...">`。
- アイコンは `<span class="icon" data-icon="..." data-count="...">`。
- 数式は `<code data-formula>`。
- 音声ラベルは `<span data-audio-label>`。

## 可視性ポリシー

ページごとに独立した設定を持つ。既定はすべて公開。

```yaml
visibility:
  build: true # 本番ビルドに含める。false は非公開。
  index: true # トップ一覧・サイト内検索に出す。
  noindex: false # 検索エンジンに noindex。sitemap から外す。
  graph: true # グラフ / 被リンクにノード・辺を出す。
  links: resolve # このページへのリンク: resolve | missing | text
  feed: true # RSS / Atom / JSON Feed に出す。
  llms: true # llms.txt / llms-full.txt に出す。
  raw: true # /raw を生成し、HTML から alternate を出す。
```

- 設定は独立。`noindex` は検索エンジンだけ、`index` はサイト内一覧だけ、`feed` / `llms` / `raw` もそれぞれ独立。
- `build: false` のときは他を強制オフ: `index/graph/feed/llms/raw = false`, `links = "missing"`。dev では直接URLで見られる。
- `links: text` は `<a>` を外してテキストだけ残す。`links: missing` は赤リンク。どちらもリンクテキストは残るので、存在自体を消すには本文からも消す。
- この `links` 設定が効くのは Cosense の内部リンク・ハッシュタグ。MDX に直接書いた Markdown リンクは書き換えない。
- `.mdx` は frontmatter、`.csn` は先頭の任意YAML frontmatterで指定する。

```csn
---
visibility:
  index: false
  noindex: true
  links: missing
---
PKMS
    本文...
```

よく使う組み合わせ:

```yaml
# noindex だけ
visibility:
  noindex: true

# サイト内一覧から外すが、リンクからは辿れる
visibility:
  index: false
  noindex: true
  graph: false
  feed: false
  llms: false
  raw: false

# リンクも赤リンクにする
visibility:
  index: false
  noindex: true
  graph: false
  links: missing
  feed: false
  llms: false
  raw: false

# 非公開（本番ビルドしない）
visibility:
  build: false
```

## OGP / Twitter Card

`canonical` があるページだけ、Open Graph と Twitter Card を出す。404 は canonical がないので出さない。

```html
<meta property="og:type" content="website|article" />
<meta property="og:title" content="..." />
<meta property="og:description" content="..." />
<meta property="og:url" content="https://saqu.la/.../" />
<meta property="og:site_name" content="saqula" />
<meta property="og:locale" content="ja_JP|en_US" />
<meta property="og:locale:alternate" content="en_US|ja_JP" />
<meta property="og:image" content="https://saqu.la/og.png" />
<meta property="og:image:type" content="image/png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="saqula — saqula's scrap." />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="..." />
<meta name="twitter:description" content="..." />
<meta name="twitter:image" content="https://saqu.la/og.png" />
<meta name="twitter:image:alt" content="saqula — saqula's scrap." />
```

- index は `og:type="website"`、ページは `og:type="article"`。
- `article` のページは `article:section` に `data-source` を入れる。
- `og:title` はサイト名サフィックスなしのページタイトル。
- `og:locale` は jaページが `ja_JP`、enページが `en_US`。翻訳がある場合は `og:locale:alternate` も出す。
- index の `og:image` は共通の `/og.png`。
- ページの `og:image` はビルド時にTakumiで生成する `/og/<hash>.png`。
  - 1200x630 PNG。Rose Pine Dawnベース。
  - タイトル・セクション名入り。Noto Sans JPを読み込む。
  - タイトルは48文字で切り詰め、長さに応じてフォントサイズを変える。
  - 絵文字は除去し、絵文字だけのタイトルは `saqula` にフォールバック。
  - `<hash>` は `OG_IMAGE_VERSION` + collection + filePath + title + source。テンプレートを変えたら `src/lib/site.ts` の `OG_IMAGE_VERSION` を上げる。
- 404 は OGP を出さない。
- Twitter Card も同じ画像・altを使う。

## 配信・機械可読

- `/sitemap.xml`: 検索エンジン向けの sitemap。`noindex: false` のページだけを含める。404 と `/raw/` は含めない。
- `/robots.txt`: 全許可と sitemap の場所。
- `/llms.txt`: LLM 向けのページ索引。`llms: true` のページだけをセクション別に並べる。
- `/llms-full.txt`: 全ページの内容を含むテキスト。`llms: true` のページだけ。raw の `body` ベース。
- `/link-previews.json`: 内部リンクのプレビュー用データ。`path` / `title` / `summary` / `source` / `lang`。
- `/<slug>/index.<ext>`（英語は `/en/<slug>/index.<ext>`）: ビルド前の生データ。`raw: true` のページだけ。`.md` / `.mdx` は `text/markdown`、`.csn` は `text/plain`。
  - URL と同じディレクトリに置くので、AI などはページから素直に辿れる。
  - 正確なソースを返すため、ファイルから読み直す（frontmatter を含む）。
  - `Content-Language` と `Link: <HTML>; rel="canonical"` を返す。
  - HTML からは `<link rel="alternate" type="text/markdown">` で発見できる。
- `/raw/<slug>.<ext>`: 上と同じ内容のフラットな別名（互換用）。英語ページは `foo.en.md` のように言語サフィックスが付く。
- `noindex` は sitemap から外すが、`llms` / `raw` / `feed` とは独立。`robots.txt` の `Disallow` は使わない（noindex を読めなくなるため）。

## 日付

`pageDates()` が frontmatter の `date` / `updated` を優先し、無ければ git の作者日（初コミット / 最終コミット）を使う。

- sitemap の `lastmod`、JSON-LD の `datePublished` / `dateModified`、フィードの日付は実装済み。
- 日付が取れないページでは、これらを出さない（ビルド時刻で埋めない）。
- 未実装: `<time datetime>`、Microformats2 の `dt-published` / `dt-updated`。

## link

`<link>` は「ページの別表現」と「サイトのメタ情報」に分けて出す。

- `rel="canonical"`: 正規 URL。canonical があるページだけ。
- `rel="alternate" hreflang="..."` / `x-default`: 翻訳があるページだけ。
- `rel="alternate" type="text/markdown" | "text/plain"`: 生データ（`/<slug>/index.<ext>`）。`raw: true` のページだけ。
- `rel="alternate" type="application/rss+xml"` / `application/atom+xml` / `application/feed+json`: フィード。全ページ。
- `rel="sitemap"`: `/sitemap.xml`。
- `rel="icon"`: `/favicon.svg`。
- `rel="me"`: `site.me`。本人確認用。
- `rel="license"`: `site.license`。

使っていないもの:

- `rel="author"`: 作者ページの URL が無い。
- `rel="search"`: OpenSearch 記述子を作っていない（サイト内検索は `?q=` のみ）。
- `rel="webmention"` / `rel="hub"`: エンドポイントが未実装。
- `rel="manifest"` / `rel="apple-touch-icon"`: PWA とアイコンは未対応。

## 衝突

URL の取り合いは `src/lib/conflicts.ts` に集約する。検出 → 方針 → 報告の 3 段。

- `duplicate-page`: 同じ URL になるページ。`content.duplicates.mode` で採用を決める。
- `system-path`: `/robots.txt` や `/404.html` などシステムのファイルと衝突。システムが占有しているパスは `src/pages` と `public/` の走査から作る。
- `language-prefix`: 既定言語の slug が、使っている言語のプレフィックスと衝突。
- `translation-dir`: 翻訳ペアのディレクトリが揃っていない。
- `shared-file`: 同じファイルを複数の source が読んでいる。

`content.conflicts.mode` は `system-path` / `language-prefix` に効く（`error` か `skip`）。警告は同じ衝突につき 1 回だけ出し、`skip` のときはそのページを出力しない。

## 未実装（その他）

- グラフ / 被リンクUI（`graph` フラグは保存済み）
- ディレクトリ単位・区間単位・画像単位の可視性
- URLパラメータによる緩い制限

## CSS

- 見た目は3軸に分離されている。色、本文、トップページは独立に差し替えられる。
  - `src/styles/palettes/<id>.css`: パレット生値（`--palette-*` の hex とシンタックス配色）だけ。`html[data-palette]`。`@layer base`。
  - `src/styles/colors.css`: 意味トークン（`--base` / `--surface` / `--ink` / `--muted` / `--line` / `--primary` / `--on-primary` / `--primary-soft` / `--danger` / `--link`）。生値の写像。`@layer base`。
  - `src/styles/tokens.css`: UIトークン（`--topbar-*` / `--card-*` / `--code-*` / `--line-*` など）。意味トークンを参照する。`@layer base`。
  - `src/styles/body.css`: 本文のフォント・余白・行間・行の装飾（Cobalt 固定）。`@layer theme`。
  - `src/styles/index.css`: トップページのカード・リスト・グリッド（Cobalt 固定）。`@layer theme`。
  - 配色の正本は `src/lib/appearance.ts`。追加するときは `palettes/<id>.css` を作り、`appearance.ts` の `PALETTES` に足す。
- CSS は役割ごとにファイルを分ける。
  - `src/styles/layers.css`: レイヤー順の正本。`@layer reset, base, layout, components, theme, decor, utilities`。
  - `src/styles/tokens.css`: 余白・行長・レイアウト・コントロール・ラベル・カード・本文契約のグローバル既定値。UIトークンは意味トークンを参照する。`@layer base`。
  - `src/styles/base.css`: reset と要素の基本スタイル。
  - `src/styles/layout/shell.css`: ページシェル、メイン、2カラム（本文 + 目次）、フッター。
  - `src/styles/layout/topbar.css`: ブランド、配色 select、検索、スキップリンク。`--topbar-*` / `--brand-*` / `--control-*` を共有する。
  - `src/styles/components/labels.css`: 目次・注・関連ページの小見出し（`--label-*`）。
  - `src/styles/components/index.css`: INDEX ヘッダー、一覧グリッド、カード。
  - `src/styles/components/toc.css`: 目次。
  - `src/styles/components/page.css`: パンくず、翻訳通知、記事フッター、関連ページ。
  - `src/styles/components/prose.css`: 本文、脚注、注、表、メディア。
  - `src/styles/components/code.css`: コードブロック、Shiki。
  - `src/styles/components/cosense.css`: Cosense の行、インデント、リンク状態。
  - `src/styles/components/link-preview.css`: リンクプレビューの Popover パネル。
  - `src/styles/decor/headings.css`: 見出しの装飾を外す（`@layer decor`）。
  - `src/styles/decor/toc.css`: 目次の装飾を外す（`@layer decor`）。
  - `src/styles/utilities.css`: `.sr-only`、印刷、`prefers-reduced-motion`。
  - `src/styles/README.md`: 追加手順とトークン契約。
- テーマは `@layer theme` で components の後に上書きする。テーマのトークン宣言も `@layer theme` に置く。トークンだけを変えるテーマは、原則としてセレクタを増やさず `--card-*` / `--index-*` / `--line-*` を差し替える。
- トップバーは `--topbar-*` / `--brand-*` / `--control-*`、一覧見出しは `--index-label-*`、本文の小見出しは `--label-*` で揃える。
- 一覧カードの契約は `tokens.css` の `--index-*` / `--card-*`。主なもの:
  - `--index-columns` / `--index-gap` / `--index-bar-border`
  - `--card-aspect` / `--card-padding` / `--card-link-padding` / `--card-gap`
  - `--card-bg` / `--card-border` / `--card-radius` / `--card-shadow` / `--card-hover-*`
  - `--card-title-*` / `--card-summary-*` / `--card-meta-*` / `--card-arrow`
- 本文の契約は `--measure` / `--leading-body` / `--para-gap` / `--line-*` / `--heading-rule` / `--quote-*` / `--code-*` / `--note-*` / `--toc-*` / `--preview-*`。
- テーマは色を変えない。色はパレットだけ。テーマが構造を変える場合は `@layer theme` に書く。
- `body.css` は記事まわり（`.page` / `.prose` / `.line` / `.toc` / 脚注）を触る。`index.css` は `.index` / `.page-list` / `.page-item` と、indexページのヘッダーだけを触る。
- カードの角丸・影は `--card-radius` / `--card-shadow`。本文テーマの `--radius` / `--shadow` とは独立。
- `body[data-format]` / `body[data-source]` / `body[data-lang]` でページ全体、`article[data-format]` で本文だけを分岐できる。
- `.translation-notice` は翻訳リンクの通知。`@layer components` で最小限のスタイルを持つ。
- 本文は `.prose` をスコープにする。和文組み（`line-break: strict` / `word-break: auto-phrase` / `text-autospace` / `text-spacing-trim`）は対応ブラウザだけで有効になる。
- 脚注は `[data-footnotes]` / `[data-footnote-ref]` / `.data-footnote-backref`、目次は `.toc` / `.toc-title` / `[data-depth]` をフックにする。
- `html[data-palette]` で配色を切り替える。既定は `scrapbox`。本文とトップは Cobalt 固定。
  - `scrapbox`: 白い紙と青いリンク。Scrapbox デフォルトの基準。
  - `rosepine`: Rose Pine（ライトは Dawn、ダークは Rose Pine）。
  - `brutal`: `#0000FF` / 黒 / 白。Brutal Blue。
  - `cobalt`: `#1463E4` / `#D6D7DC`。青と銀のフラット。
  - `catppuccin`: Catppuccin（ライトは Latte、ダークは Mocha）。
  - ライト/ダークは `prefers-color-scheme` に従う。
  - ヘッダーの配色 select（`[data-axis="palette"]`）で配色を変更する。保存先は `localStorage` の `palette`。本文テーマとトップテーマは Cobalt 固定で select は出さない（`bodyTheme` / `indexTheme` は保存だけ互換で読む）。
  - select は `src/lib/appearance.ts` の `APPEARANCE_AXES`（`data-axis` / `localStorage` キー / 既定値 / ラベル）から `components/AppearancePickers.astro` が生成する。選択肢が1つだけの軸は select を出さない。初期化は head の `components/ThemeInit.astro`（`localStorage` → `html[data-*]`）と、ピッカー内のスクリプト（select と別タブの同期）に分かれる。
  - head のメタデータは `components/PageMeta.astro`、上部は `Topbar.astro`、下部は `SiteFooter.astro`。`Layout.astro` はページシェルと props の受け渡しだけを持つ。
  - 本文テーマ: `cobalt` のみ。
    - `cobalt`: 青ベタの h1、青罫線、行の点、角丸・影なし。行長 44em。
  - トップテーマ: `cobalt` のみ。
    - `cobalt`: 4列の正方形。隙間0の共有罫線、青ベタの見出し、画像カード、ホバーで青に反転。
- コードブロックは Astro/Shiki の `css-variables` テーマを使う。`--astro-code-*` を UI トークン `--code-*`（`--palette-code-*` 由来）に写像しているので、テーマを切り替えても配色が追従する。
- 印刷時はトップバー、目次、関連ページ、フッターを隠し、本文を1カラムにする。

## 注意

- `build: false` でもリポジトリがpublicならソースは見える。git履歴も同じ。
- `build: true` のページは直URLで読める。直URLも塞ぐなら認証が必要。
- `noindex` は検索エンジンへのお願いであって、アクセス制御ではない。
- 画像の `alt` は現状つねに空。Cosense の画像記法に代替テキストが無いため。アクセシビリティ対応時に別途決める。
- フックを増やしたらこの文書も更新する。
