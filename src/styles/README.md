# CSS

見た目は、切り替えられる配色（`palettes/`）と、Cobalt 固定の本文・トップ（各コンポーネントの上書きと `tokens.css` のトークン）で分ける。

色はさらに3層に分ける。参照は上から下への一方通行。

1. **パレット生値** (`--rp-*` / `--ct-*` など): `palettes/<id>.css`。そのパレットが実際に持つ色だけを、パレット側の名前で持つ。
2. **意味トークン** (`--base` / `--ink` / `--primary` / `--line` など): `palettes/<id>.css` の中で生値を役割へ写し、`colors.css` が役割の契約と欠損時の合成を持つ。
3. **UIトークン** (`--topbar-*` / `--card-*` / `--code-*` / `--line-*` など): `tokens.css` と各コンポーネント。2層目だけを参照する。

## レイヤー

`layers.css` が唯一の正本。

```css
@layer reset, base, layout, components, utilities;
```

- `base`: トークン、パレット、要素の基本
- `layout`: ページシェルとトップバー
- `components`: 一覧・本文・目次・コードなど
- `utilities`: `.sr-only`、印刷、reduced motion

トークン宣言も必ずレイヤーの中に置く。unlayered の宣言は全レイヤーに勝つため、テーマのレスポンシブ上書きが効かなくなる。

## ファイル

```
src/styles/
  layers.css            レイヤー順
  tokens.css            全トークンの既定値（@layer base）
  colors.css            色の意味トークン（@layer base）
  typeset.css           組版（改行・折り返し・和文の約物・行の流れ・分割）
  base.css              reset + 要素の基本
  utilities.css         sr-only / print / reduced motion
  layout/
    shell.css           トップバー枠、メイン、2カラム、印刷
    topbar.css          ブランド、配色 select、検索、スキップリンク
    footer.css          フッター（全幅）
  page/
    index.css           INDEX のヘッダーと切り替え
    prose.css           本文、脚注、表、メディア
  components/
    labels.css          目次・関連ページの小見出し、件数の数値ラベル
    cards.css           カードグリッド（一覧と関連ページで共有）
    toc.css             目次
    relations.css       翻訳通知、関連ページ
    code.css            コードブロック、Shiki
    cosense.css         Cosense の行・インデント・リンク状態
    link-preview.css    リンクプレビューの Popover
  palettes/*.css        1層目: 生値 / 2層目: 役割への写像（@layer base）
```

`components/` は要素に対応させる。見た目だけのクラスは増やさない。

クラスは最小限にする。要素や `data-*` で一意に指せるならクラスを付けない。

- `header` / `footer` / `main > div` / `main > nav` / `aside` / `article` は要素で指す
- `ul[data-card-grid]` / `[data-page-list]` / `[data-filter-count]` / `[data-empty]` は属性で指す
- カード内の `span`（`.page-title` など）のように、要素だけでは区別できないものだけクラスを残す
- 本文の組版は `article`。コンテンツ側で `<div class="prose">` と書いた場合だけ同じ組版を当てる任意フックとして `.prose` を残している

## 色トークン

```
palettes/<id>.css   1層目  パレットの生値（--rp-* / --ct-* …）
                    2層目  生値 → 役割の写像（--base / --ink / --primary …）
colors.css          2層目  役割の契約と、写されなかったときの合成
tokens.css ほか     3層目  UIトークン（--card-* / --code-* …）
```

### 1層目: パレット生値

`palettes/<id>.css` は「そのパレットが実際に持つ色」だけを、パレット側の名前で持つ。UI の役割名（`primary` や `background` など）は書かない。

```css
/* 1層目: パレットの生値 */
:root[data-palette="rosepine"] {
  --rp-base: #faf4ed;
  --rp-iris: #907aa9;

  @media (prefers-color-scheme: dark) {
    --rp-base: #191724;
  }
}

/* 2層目: 同じファイルの別ブロックで、生値を役割へ写す */
:root[data-palette="rosepine"] {
  --base: var(--rp-base);
  --primary: var(--rp-pine);
  --primary-soft: var(--rp-iris);

  @media (prefers-color-scheme: dark) {
    --primary: var(--rp-rose);
  }
}
```

層はセレクタを共有するが、ブロックは分ける。混ぜると「どの色が生値で、どれが役割か」が読めなくなる。

- 値は hex / rgb / oklch だけ。他のトークンを参照しない。
- ライトとダークはネストした `@media (prefers-color-scheme: dark)` で同じ名前の値を差し替える。
- 名前は `<パレットの接頭辞>-<色名>`。Rose Pine は `--rp-`、Catppuccin は `--ct-`、Brutal は `--bt-`。

### 2層目: 意味トークン

`palettes/<id>.css` の中で生値を役割へ写す。`colors.css` は役割の一覧・意味と、写されなかったときの合成規則を持つ。

| トークン                                   | 用途                             | 必須 |
| ------------------------------------------ | -------------------------------- | ---- |
| `--base`                                   | ページの地                       | ✓    |
| `--ink`                                    | 本文                             | ✓    |
| `--primary` / `--on-primary`               | 主色とその上の文字               | ✓    |
| `--danger`                                 | エラー・赤リンク                 | ✓    |
| `--surface` / `--surface-muted`            | 浮いた面 / 控えめな面            |      |
| `--muted`                                  | 補助文                           |      |
| `--line` / `--line-strong`                 | 罫線                             |      |
| `--primary-soft`                           | primary の淡い面                 |      |
| `--primary-bright` / `--on-primary-bright` | 装飾用の明るい主色とその上の文字 |      |
| `--link`                                   | リンク（既定は primary）         |      |
| `--syntax-*`                               | コードのトークン色               |      |
| `--shadow`                                 | 影                               |      |

任意の役割は、書かなければ `colors.css` が `color-mix` で作る。だから2色のパレットでも成立する。

```css
/* palettes/brutal.css の2層目（抜粋） */
--base: var(--bt-white);
--ink: var(--bt-black);
--primary: var(--bt-blue);
--on-primary: var(--bt-white);
--danger: var(--bt-red);
```

### 3層目: UIトークン

コンポーネント固有の意味は `tokens.css` に置き、2層目だけを参照する。

- `--topbar-*` / `--brand-*` / `--control-*`
- `--label-*`
- `--index-*` / `--card-*`
- `--link-color` / `--link-*`
- `--heading-*` / `--quote-*` / `--code-*` / `--toc-*` / `--notice-*`
- `--preview-*`
- `--line-*`（Cosense の点・インデント・ホバー）

`--code-*` は `--syntax-*` の写し、Shiki の `--astro-code-*` はさらにその写し。シンタックス配色を変えるときは `--syntax-*` だけを触る。

### 守ること

- 3層目から1層目（`var(--rp-…)` など）を読まない。
- 役割を増やすときは `colors.css`（意味と既定）→ 各 `palettes/*.css` の2層目（写像）→ `tokens.css`（UI）の順に足す。
- パレットを足すときは `palettes/<id>.css` の1ファイル（生値と役割）。`appearance.ts` と `Layout.astro` に登録する。
- `--on-primary` は必ずパレットが指定する。`color-mix` ではコントラストを保証できない。

## 主なトークン

### レイアウト

| トークン                                         | 用途             |
| ------------------------------------------------ | ---------------- |
| `--measure` / `--measure-wide`                   | 本文の行長       |
| `--page-gutter` / `--page-width`                 | シェルの幅       |
| `--toc-width` / `--toc-gap` / `--toc-sticky-top` | 目次カラム       |
| `--focus-ring-*`                                 | フォーカスリング |

幅は `main.page-main` が1箇所で持つ。記事は `measure`、目次ありのときだけ `page-main-max`（本文 + 目次 + 間隔）。中は flex で、左に本文カラム（`main > div`）、右に目次（`nav[aria-labelledby]`）を置く。`article` / `aside` / 翻訳通知は幅を持たず、カラムいっぱいに広がる。

### トップバー

`--topbar-*` / `--brand-*` / `--control-*` を共有する。テーマはこれを差し替える。

```css
--topbar-border / --topbar-bg / --topbar-color / --topbar-label-color
--topbar-padding-block / --topbar-backdrop
--brand-color / --brand-bg / --brand-padding / --brand-shadow
--brand-font / --brand-weight / --brand-spacing / --brand-hover-*
--control-border / --control-radius / --control-bg / --control-color
--control-hover-border / --control-hover-bg
--control-focus-bg / --control-shadow / --control-font-size
```

`--control-*` をトップ（`page/index.css`）で変えるときは `body[data-page-kind="index"]` に置く。記事ページまでトップの見た目が漏れない。ブランドとトップバーも同じスコープで上書きする。

### 一覧

- `--index-columns` / `--index-gap` / `--index-bar-border`
- `--card-aspect` / `--card-padding` / `--card-link-padding` / `--card-gap`
- `--card-bg` / `--card-hover-bg` / `--card-title-*` / `--card-summary-*` / `--card-meta-*`
- `--card-title-*` / `--card-summary-*` / `--card-meta-*`

カードは `[data-card-grid]` で組む。一覧（`ul[data-page-list]`）と関連ページが同じグリッドを使う。`<span class="page-thumb">` があれば画像を全面に敷き、タイトルをチップで載せる。

カードの角丸・影は本文の `--radius` / `--shadow` と切り離す。テーマはトークンを差し替え、番号・ヘッダー・共有罫線など構造が必要な箇所だけコンポーネントの末尾にセレクタを書く。

### 本文

- `--link-color`（3層目。既定は `--link`） / `--primary-bright`（装飾用の明るい主色） / `--on-primary-bright`（明るい主色上の文字色）
- `--link-*`
- `--heading-rule` / `--heading-weight` / `--heading-spacing`
- `--quote-*` / `--code-*` / `--toc-*` / `--notice-*`
- `--line-*`（Cosense の点・インデント・ホバー）
- `--preview-border` / `--preview-radius` / `--preview-shadow`（リンクプレビュー）

同じ「小見出し」は `components/labels.css` の `--label-*` に、件数の数値は同じファイルの `:where([data-filter-count], aside h3 span)` に集約する。

### 本文の組版

書体と尺度は Foundation（`tokens.css`）に置き、本文の上書き（各コンポーネント末尾）は差分だけを持つ。

- `--font-sans` / `--font-serif` / `--font-mono`
- `--font-size-body` / `--font-size-small` / `--text-h1`〜`--text-h4`
- `--leading-body` / `--leading-tight` / `--leading-code`
- `--measure` / `--measure-wide` / `--para-gap` / `--list-indent`
- `--flow-block` / `--flow-media` / `--flow-rule` / `--flow-heading-*`

余白は `typeset.css` のフローが正本。要素は `margin-block-start` を書かず、`--flow-space` だけを差し替える。

```css
article > * + * {
  margin-block-start: var(--flow-space, var(--flow-block));
}

article h2 {
  --flow-space: var(--flow-heading-2);
}
```

ラテン文字の言語は `html[data-script="latin"]` で `--measure: 66ch` / `--leading-body: 1.7` に切り替える（`data-script` は Layout が言語タグから出す）。和文の `em` は合成斜体を避けて圏点（`text-emphasis: dot`）にする。

## 組版（typeset.css）

文字列の分割・折り返し・行の流れ・分割だけを持つ。フォント、文字サイズ、色、装飾、レイアウトは持たない。

- 分割: `line-break` / `word-break` / `overflow-wrap`
- 折り返し: `text-wrap: balance` / `pretty`
- 和文: `text-autospace` / `text-spacing-trim` / 圏点（`text-emphasis`）
- 行の流れ: `--flow-space` によるブロック間の余白、リストの字下げ
- 印刷時の分割: `break-after` / `break-inside`

縦組み（`writing-mode`）、ルビ、`hanging-punctuation`、`@page` はまだ使っていない。必要になったらこのファイルに足す。

### 本文装飾

見出しと目次は装飾なしで固定。`decor` レイヤーは持たず、コンポーネント側に最初から装飾を書かない。

- 見出し: h2 / h3 は罫線・背景・余白を持たず、色と太さだけで階層を出す。
- 目次: 箱・罫線・影を持たず、リンクのリストとして組む。現在位置だけ `--ink` と太字。

装飾を足すときは `page/prose.css` / `components/toc.css` に直接書く。

### リンクプレビュー

`src/scripts/link-preview.ts` が `/link-previews.json` を遅延取得し、`article` / `aside` の内部リンクにプレビューを出す。Popover + CSS Anchor Positioning が使える場合は `anchor()`、非対応なら JS の固定配置にフォールバックする。

## 追加するとき

### パレット

1. `palettes/<id>.css` を作り、`@layer base` に生値を書く。同じファイルの2層目で必須の役割（`--base` / `--ink` / `--primary` / `--on-primary` / `--danger`）へ写す。light / dark はネストした `@media` で差し替える。
2. `src/lib/appearance.ts` の `PALETTES` に追加する。ヘッダーの select と `localStorage` は自動で追従する。
3. `src/layouts/Layout.astro` で CSS を import する。

写さなかった役割は `colors.css` が合成する。新しい役割が必要なときだけ `colors.css` に既定を足す。

### 本文（Cobalt）

本文は Cobalt 固定。専用ファイルは無く、各コンポーネントの末尾に置く。

1. 変化するトークンは `base.css` の `:root` に置く。
2. 要素の見た目は `page/` か `components/` の該当ファイル（本文なら `page/prose.css`、行なら `components/cosense.css`）に書く。
3. `tokens.css` と同じ値は書かない。差分だけを持つ。

### トップ（Cobalt）

トップも Cobalt 固定。`page/index.css` と `components/cards.css` に置く。

1. `--index-*` / `--card-*` は `base.css` の `:root`、`body[data-page-kind="index"]` の `--control-*` も `base.css` に置く。
2. ヘッダーと切り替えは `page/index.css`、カードと共有罫線は `components/cards.css` に書く。
3. `tokens.css` と同じ値は書かない。

### コンポーネント

1. まず `tokens.css` に契約を足せるか考える。
2. 1ファイル内で完結する見た目は `components/<name>.css` に置く。
3. レイアウト（幅・グリッド・配置）は `layout/` に置く。
4. テーマ固有の上書きはテーマ側に置き、共通 CSS にテーマ名を書かない。
