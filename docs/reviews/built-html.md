# レビュー: ビルド済み HTML（`<head>` と本文マークアップ）

対象: `packages/app/dist` のビルド成果物（1962 HTML）と、それを出している

- `packages/app/src/layouts/Layout.astro`
- `packages/app/src/components/SiteHead.astro`
- `packages/app/src/components/PageMeta.astro`
- `packages/app/src/components/Topbar.astro` / `SearchForm.astro`
- `packages/app/src/components/LinkRelations.astro`

レビュー日: 2026-12-04 / Modern Web Guidance 1.0.3 / 使用ガイド: `html`, `accessibility`, `performance`, `dark-mode-toggle`

総評: **ビルド後のHTMLはかなり健全。** 重複 `id`・壊れたアンカー・壊れた `aria-labelledby`・`main` の重複は 0。見出しジャンプは関連ページの見出しが `h3` だったため 1338 ページで発生していたが、`h2` に直して 0 になった。残る指摘はほぼ「コンテンツ（Markdown）側」と「画像の寸法」に寄っている。

## 依頼への対応

1. `<a href="#main">本文へ</a>` を削除。あわせて未使用になった CSS と `id="main"` を削除。
2. `<head>` の順番を整理。`<title>` を先頭に寄せ、ページ固有 → サイト共通 → 構造化データ → 埋め込み、の順にまとめた。
3. 実際のビルド済み HTML をレビュー（本ドキュメント）。

## 追加の修正

- `Layout.astro` の `imageFallback` 用インライン `<script>` からコメントを削除した。`is:inline` の内容はそのまま配信されるので、コメントが全 1962 ページの HTML に載っていた。
- 同じスクリプトを 1 行に圧縮した（224 → 150 バイト / ページ）。`set:html` で文字列を流し込む形にしたので、`is:inline` のインデントや改行は出力されない。
- 同種の残り: `content/slashpages/music.mdx` のインライン `<script type="module">` に 1 行コメントが残る（このページだけ）。コンテンツ側なので手を入れていない。

## `<head>` の順序（変更後）

```html
<meta charset>
<meta name="viewport">
<meta name="color-scheme">      <!-- 追加 -->
<meta name="theme-color">
<title>                          <!-- 先頭へ移動 -->
<meta name="description">
<meta name="robots">             <!-- 任意 -->
<link rel="canonical">           <!-- 任意 -->
<link rel="related">             <!-- 任意: sources -->
<link rel="alternate">           <!-- 任意: 生データ -->
<link rel="alternate">           <!-- 任意: oEmbed discovery -->
<meta property="og:*">
<meta property="article:*">      <!-- 任意 -->
<meta name="twitter:*">
<link rel="icon">
<link rel="apple-touch-icon">
<link rel="sitemap">
<link rel="alternate">           <!-- RSS / Atom / JSON Feed -->
<link rel="me">                  <!-- 任意 -->
<link rel="license">             <!-- 任意 -->
<script type="application/ld+json">          <!-- 任意 -->
<script id="discord:component-embed">        <!-- トップのみ -->
<script>                                      <!-- imageFallback -->
<link rel="stylesheet"> / <script type="module">  <!-- Astro が末尾に足す -->
```

`<meta name="color-scheme" content="light dark">` を追加した。`base.css` の `:root { color-scheme: light dark }` と揃えるもので、CSS が届く前のスクロールバーやフォーム部品のライト/ダークを先に確定させる。CSS 側の宣言が勝つので、テーマ切替を入れるときも `<meta>` を同期すればそのまま使える。

## サマリ

| #   | 重大度 | 指摘                                                                                   | 状態                            |
| --- | ------ | -------------------------------------------------------------------------------------- | ------------------------------- |
| 1   | Medium | 2 ページで `h1` が複数あり、うち 1 ページは `<title>` も誤っている（Markdown 側）      | 未修正（コンテンツ）            |
| 2   | Medium | 画像 2 枚に `alt` が無い（Markdown 側の生HTML）                                        | 未修正（コンテンツ）            |
| 3   | Low    | `width` / `height` の無い `<img>` が 4351（リモート 3329 / ローカル 1022）。CLS の余地 | 一部のみ（カードは CSS で担保） |
| 4   | Low    | サムネが取得できなかったカードが空の `.page-thumb` のままカード扱いになっていた        | 修正済み                        |
| 5   | Info   | 1958 / 1962 ページが `noindex`。`sitemap.xml` は `/` のみ                              | 設定次第                        |
| 6   | Info   | `og:pubdate` は OGP 非標準（`article:published_time` と同値）                          | 意図確認                        |
| 7   | Low    | `<iframe title="YouTube の動画">` が内容を指していない                                 | 未修正（生成側）                |
| 8   | Low    | 検索 input の `placeholder` と `aria-label` が同一文言                                 | 未修正（任意）                  |

## 指摘

### 1. [Medium] 2 ページで `h1` が複数、うち 1 ページは `<title>` も誤る

場所:

- `content/03_tech/tech/Discord.pyとA3RTのTalkAPI（pya3rt）を利用して簡単にTalkBotを作る。.md`
- `content/03_tech/tech/【ECH Encrypted Client Hello】フィルタリング殺しの暗号化技術がChrome, Chromiumに実装された件.md`

Markdown のタイトル解決は「本文の最初の `h1`」をページタイトルにする（`markdownTitle`）。ところが前者は本文が段落から始まり、`#` 見出しが 4 つある。結果:

- ビルド後の `<title>` が `一応注意事項。 | 🌸` になる（本来はファイル名 / 記事タイトル）
- `h1` が 4 つ（後者は 3 つ）で、ページ見出しの階層が壊れる

直し方はコンテンツ側が本筋。セクション見出しを `##` 以下に落とすか、frontmatter に `title` を書いて `#` を本文見出しに使わない。テンプレート側で直すなら「最初のブロックが `h1` のときだけ本文タイトルとして採用する」に変える（段落の後に出る `h1` をタイトルにしない）。後者は全 Markdown ページのタイトル解決に影響するので、コンテンツ側の修正を先にしたほうが安全。

### 2. [Medium] 画像 2 枚に `alt` が無い

場所: `content/03_tech/tech/【ECH Encrypted Client Hello】… .md:13` と `:79`

```html
<img width="200" src="https://qiita-image-store.s3.ap-northeast-1.amazonaws.com/..." />
```

Markdown 中の生 HTML なのでレンダラでは補完できない。装飾なら `alt=""`、内容を伝えるなら説明を入れる。Qiita からの移行元データなので、まとめて `alt=""` を付けるだけでも WCAG 的には「装飾」として通る。

### 3. [Low] `width` / `height` の無い `<img>`

4351 枚（リモート 3329 / `/media/` 1022）に寸法が無い。ただし:

- カードのサムネは `.page-thumb` が `position:absolute; inset:0`、`.link-card-image` は `aspect-ratio:16/10` なので、レイアウトは動かない。
- `<picture>` に変換された画像は `width` / `height` が付いている。
- 残るのは本文中の外部画像と、`/media/` をそのまま `<img>` で出しているもの。

`/media/` 側はメディアパイプラインが元画像の寸法を知っているので、`<img>` 出力時に `width` / `height` を足せる。リモート画像は取得時に寸法が分かっているものだけでも足す価値がある。優先度は低い（LCP 要素はテキストで、カードは CSS で安定している）。

### 4. [Low] 空の `.page-thumb` がカード扱いになっていた

ビルド時に画像をローカル化できなかったカードは `<span class="page-thumb" aria-hidden="true"></span>` だけが残る（107 枚）。CSS が `:has(.page-thumb)` で判定していたため、空のサムネでも「画像ありカード」の見た目（全面 `--primary`・要約非表示）になっていた。

`:has(.page-thumb img)` / `.page-thumb:has(img)` に変えて、画像が実際に存在するときだけサムネとして扱うようにした。クライアント側で画像を消すフォールバック（`imageFallback`）の後も同じ判定が効く。

### 5. [Info] `noindex` と sitemap

ビルド結果は 1958 / 1962 ページが `noindex`、`sitemap.xml` は `https://saqu.la/` の 1 URL のみ。`site.config.json` の `content.visibility.default.noindex: true` が効いているため。ローカル設定なので意図どおりなら問題ないが、「公開しているのに検索避け」の状態なので、意図を確認したい。JSON-LD が出るのも `index` 系 4 ページだけ（`noindex` ページは JSON-LD を出さない設計）。

### 6. [Info] `og:pubdate`

`article:published_time` と同値の `og:pubdate` を出している。OGP には定義が無い（一部の SNS / リーダーが独自に読む）。意図して足したものなら残してよいが、重複メタとして削る候補。

### 7. [Low] iframe の `title` が内容を指していない

YouTube 埋め込みが `title="YouTube の動画"` で固定。アクセシブルネームは「YouTube の動画」になり、どの動画か分からない。埋め込み生成時に動画タイトルを渡せるとよい。

### 8. [Low] 検索 input の `placeholder` と `aria-label` が同一

`placeholder="ページを検索"` と `aria-label="ページを検索"` が同じ。ラベルとして `aria-label` があるので `placeholder` はヒント用に変えるか、削ってよい（どちらでも実害は小さい）。

## 確認済みで問題ないもの

- `<!doctype html>` / `lang="ja"` / `charset` / `viewport` / `theme-color`
- `<title>` は `ページ名 | 🌸` で先頭に一意な情報。トップだけ `🌸`
- canonical・OGP・Twitter Card・oEmbed discovery・生データ `alternate` の関係
- `<link rel="me">` ×3 / `rel="license"` / フィード 3 種 / site JSON-LD（`@graph`）
- 重複 `id` 0、壊れた `#アンカー` 0、壊れた `aria-labelledby` / `aria-describedby` 0
- `main` は各ページ 1 つ。`header` / `footer` / `aside` / `nav aria-label` のランドマーク構成
- 「更新順 / 作成順 / 名前順 / ランダム順」の `aria-current="page"`
- `<search>` 化（`role="search"` を削除、JS のセレクタも `search form` に追従）
- カードの `aria-label`（タイトルのみを名前にする）・サムネの `alt=""` + 親 `aria-hidden`
- `<picture>` の WebP / AVIF / JXL 選択、`srcset` / `sizes`、`loading="lazy"` / `fetchpriority`
- 外部リンクの `rel="noopener noreferrer"` / 本文中リンクの `↗`（`content: "…" / ""` で読み上げ対象外）
- `popover` のページ情報パネル、`position-anchor` によるリンクプレビュー
- `content-visibility: auto` + `contain-intrinsic-size` の関連ページ
- 印刷時の `header` / `footer` / `aside` 非表示と、本文リンクの URL 展開
- JSON-LD・oEmbed・Discord Component Embed の出力

## 検証

```sh
bun test                      # 289 pass
bun run typecheck             # pass
vp check --continue-on-error  # lint pass（既存の docs 整形差分のみ）
bun run build                 # 1961 page(s) built / 1962 HTML
```

ビルド成果物に対する機械チェック（全 1962 HTML）:

- skip link / `id="main"`: 0
- `title` が `description` より後: 0
- `color-scheme` の無いページ: 0
- `<search>` の無いページ: 0
- 見出しジャンプ: 0（修正前 1338）
- 重複 `id` / 重複 `meta`: 0
- 壊れた内部アンカー / ARIA 参照: 0
- `alt` の無い `<img>`: 2（1 のコンテンツ由来）

## 実行時の検証が必要なもの

- `<search>` 追加後のトップバーの見た目（デスクトップの右寄せ、44rem 以下で全幅）。CSS は `> search` に移しただけだが、実画面での確認は必要。
- サムネ取得失敗時にカードが「画像なし」の見た目へ戻ること（`imageFallback` の実行後）。
- 全ページ `noindex` が意図どおりか。
- リモート画像の CLS（本文中の縦長画像）と、`width` / `height` を足す優先度。
