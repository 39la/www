# CSS

4つのモジュールに分ける。分ける単位は「依存の向きが変わる境界」だけ。

1. **`reset.css` + `base.css`** — reset と、要素・契約の既定。PicoCSS と同じ層で、クラスなしのセマンティック HTML にそのまま効く。**レイヤーを持たないただの CSS** で、読み込み側が `layer()` を付ける。
2. **`patterns.css`** — カード、ラベル、コントロール、スティッキー、コンテナ。再利用できる基本パターン。これもレイヤーを持たない。
3. **`palette/`** — 色。生値を契約の名前へ写す。差し替え可能。
4. **`components`**（`layout/` `page/` `components/`） — このサイト固有の部品と、UIトークン、文脈による上書き。

`reset.css` と `base.css` の2枚。base をさらに割らないのは、コピーを1手で終わらせるため。中を契約 / 要素 / フローに分けたい気持ちは、ファイルではなくコメントの区切りで満たす。見出しの大きさ・太さ、表、`sup`、リストマーカーまで含むので、`article` の外でもセマンティックHTMLがそのまま読める。

## レイヤー

`index.css` の先頭が唯一の正本。5つで足りる。

```css
@layer reset, base, patterns, palette, components;
```

reset / base / patterns / palette のファイルは `@layer` を持たず、`index.css` の `@import url(...) layer(...)` でレイヤーを付ける。components 側は今まで通り `@layer components` を持つ。

```css
@import url("./reset.css") layer(reset);
@import url("./base.css") layer(base);
@import url("./patterns.css") layer(patterns);
@import url("./palette/rosepine.css") layer(palette);
```

| レイヤー     | 役割                                                                   |
| ------------ | ---------------------------------------------------------------------- |
| `reset`      | 最小限の reset（`reset.css`）                                          |
| `base`       | 契約 + 要素 + フロー（`base.css`）                                     |
| `patterns`   | カード、ラベル、コントロール、スティッキー、コンテナ（`patterns.css`） |
| `palette`    | 契約の上書き（`palette/`）                                             |
| `components` | 部品と、文脈による上書き（各ページ・部品の CSS）                       |

- `reset` は独立したレイヤー。`base` より前なので、要素の既定が reset に勝つ。
- `patterns` は `base` と `palette` の間。パターンがトークンのフォールバックを持ち、palette が同じ名前を宣言すれば勝つ。
- `overrides` レイヤーは作らない。上書きは「base / palette の既定を、components と各ページの CSS で差し替える」形にする。
- 印刷と reduced motion は `base.css`。`base` は components より先なので、components の値を打ち消すところだけ `!important` を使う。
- `.sr-only` は Sätteri が脚注の見出しに付けるので `components/footnote.css`。

### カスケードの要点

- `base` が先、`patterns` が続き、`palette` が後。パレットは `:root[data-palette]` で契約を上書きする。逆だと `base` の既定値が後から勝ってしまう。
- `components` は `palette` の後。アプリ側の上書きが常に勝つ。UIトークンもここで持つ。
- カスタムプロパティは要素ルールと別レイヤーでも遅延解決される。`base` の要素ルールが `palette` の値を読む、という形で成立する。
- `!important` は `base` の印刷・reduced motion と reset の `[hidden]` だけ。

## base 側で components の定義を圧縮する

要素の見た目は base が持ち、components は「その要素に固有の差分」だけを持つ。

- 見出しの色・大きさ・太さ、表の罫線とヘッダー、引用の色、リストマーカー、`hr` は base。
- `article` が持つのは、h1 のチップ、`:target` の塗り、リストの形（`base.css`）、リンク状態（`components/links.css`）だけ。脚注は `components/footnote.css`。

以前は `article :is(h2,h3,h4) { color }`、`article table { border }`、`article th { background; color }`、`article :is(ul,ol) > li::marker`、`article hr` を components に書いていた。いまは base の1箇所だけ。

プロパティを components に書く前に、base の既定で表現できないか見る。差分が「色だけ」なら、base が `var(--primary)` を読んでいれば components は何も書かなくてよい。

代償として base は「このサイトの見た目」を持つ。別の見た目にしたいプロジェクトは、自分の `components` レイヤーで上書きする（base は先なので負ける）。

## patterns.css

再利用できる基本パターン。セマンティック HTML ではないが、どのプロジェクトでも使う形だけを持つ。ページの外枠と本文幅は `layout/frame.css` が持つ。

- `body > header` — sticky と z-index
- `:where(nav > h2, aside h3)` — 小見出しの typography
- `:where(select, form)` — コントロールの面（border, radius, bg, color, shadow）
- `.card-grid` — カードのグリッド、リンク被覆
- `.box` — 枠だけの箱。面は塗らず、ホバーで反転する
- `.label` — アイブロー／メタ情報。`--label-*` で variant を差す
- `.num` — 数字。等幅・桁揃え。`--num-color` で色を差す
- `.text-small` — 補助本文。`--text-small-*` で variant を差す
- `.text-title` — カード／一覧のタイトル。`--text-title-*` で variant を差す
- `.line-clamp` — 行数で切る。`--lines` で行数を差す

色や寸法は `var(--x, fallback)` で読む。palette / components が同じ名前を宣言すれば勝つ。サイト固有の見た目（カードの四角い罫線、サムネ、スロットの typography、トップバーのレイアウト）は `components` 側で上書きする。

クラスは増やさない方針だが、箱の共通挙動だけは `.box` を構造フックにする。カードのスロットは既存の `.page-title` / `.page-summary` を `components/cards.css` で扱い、patterns は構造（グリッド・リンク被覆・反転）だけを持つ。

## base.css

### 契約（公開API）

`base.css` の中の `:root` が契約。ここで宣言した名前だけを、`base.css` 自身とパレットが読む。

| 分類       | トークン                                                                                                                                                                                                                                                                                                                                 |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 色         | `--base` `--ink` `--muted` `--surface` `--surface-muted` `--line` `--primary` `--on-primary` `--primary-soft` `--link` `--danger`                                                                                                                                                                                                        |
| 書体       | `--font-system-serif` `--font-system-sans` `--font-serif` `--font-sans` `--font-mono` `--font-size-body` `--font-size-xs` `--font-size-label` `--font-size-title` `--font-size-index` `--text-h1`〜`--text-h6` `--font-weight-regular` `--font-weight-semibold` `--font-weight-bold` `--leading-body` `--leading-tight` `--leading-code` |
| 尺度       | `--measure` `--space-1`〜`--space-4` `--rule` `--anchor-offset`                                                                                                                                                                                                                                                                          |
| リンク     | `--link-color` `--link-decoration` `--link-decoration-hover` `--link-thickness` `--link-offset`                                                                                                                                                                                                                                          |
| 見出し     | `--heading-spacing`                                                                                                                                                                                                                                                                                                                      |
| コード     | `--code-bg` `--code-text` `--code-border`                                                                                                                                                                                                                                                                                                |
| フロー     | `--flow-gap` `--list-indent`                                                                                                                                                                                                                                                                                                             |
| フォーカス | `--focus-ring-width` `--focus-ring-offset` `--focus-ring-color`                                                                                                                                                                                                                                                                          |
| モーション | `--ease` `--duration`                                                                                                                                                                                                                                                                                                                    |

色の既定はシステム色（`Canvas` / `CanvasText` / `LinkText`）。パレットが無くてもライト/ダークに追従する。font-size / font-weight は base の契約だけを使う。components 側に生の `font-size` / `font-weight` は書かない。

書体は 3 役。`base.css` は OS フォントを既定にし、`typography.css` が `--font-serif`（しっぽり明朝 B1）と `--font-sans`（M PLUS 1）を上書きする。コードと外部 URL・フッターは `--font-mono`。生成と配信は [fonts.md](fonts.md) を参照。

UIトークン（`--topbar-*` / `--card-*` / `--control-*` / `--label-*` / `--box-*` / `--page-*` / `--toc-*`）は base ではなく、patterns と各 components の CSS が持つ。

### 持ち出し方

```css
@import url("./reset.css") layer(reset);
@import url("./base.css") layer(base);
@import url("./patterns.css") layer(patterns);
@import url("./palette/rosepine.css") layer(palette);

@layer reset, base, patterns, palette, components; /* 先に宣言する */
```

`reset.css` / `base.css` / `patterns.css` はレイヤーを持たないただの CSS。`layer()` を付けずに import すると unlayered になり、自分のレイヤーより強くなるので注意。

## パレット

2段。同じファイルをブロックで分ける。

`palette/*.css` もレイヤーを持たない。`index.css` が `palette/index.css` を `layer(palette)` で読む。`palette/index.css` の中の `@import` には `layer()` を付けない。付けると `palette.palette` の子レイヤーになり、同じ palette レイヤーにある既定の `:root` に負ける。

```css
/* 1層目: そのパレットが実際に持つ色。役割名は書かない。 */
:root[data-palette="rosepine"] {
  --rp-base: light-dark(#faf4ed, #191724);
  --rp-iris: light-dark(#907aa9, #c4a7e7);
}

/* 2層目: 生値を契約の名前へ写す。 */
:root[data-palette="rosepine"] {
  --base: var(--rp-base);
  --primary: var(--rp-pine);
  --primary-soft: var(--rp-iris);
}
```

- ライトとダークは `light-dark(light, dark)` で1行にまとめる。`@media (prefers-color-scheme: dark)` はパレットに書かない。`color-scheme: light dark` は `base.css` の `:root` が持っている。
- モードで役割の写し先が変わる場合だけ `light-dark(var(--light-token), var(--dark-token))` にする（Rose Pine の `--primary` など）。
- 生値の名前は `<接頭辞>-<色名>`（Rose Pine は `--rp-`、Catppuccin は `--ct-`、Cobalt は `--co-`）。
- 必須は `--base` / `--ink` / `--primary` / `--on-primary` / `--danger`。任意の役割は `palette/index.css` が `color-mix` で作る（`--surface` `--muted` `--line` `--primary-soft` `--primary-muted` `--on-primary-muted`）。base の `--danger` は `LinkText` のフォールバックで、実際の色はパレットが定義する。
- `--on-primary` だけは必ずパレットが指定する。`color-mix` ではコントラストを保証できない。
- palette の CSS は残しているが、テーマ切替 UI は削除済み。現在は `html[data-palette="cobalt"]` 固定。追加するときは `palette/<id>.css` を作り、`palette/index.css` に登録する。

### 名前空間（未解決）

契約名は今グローバル（`--base` / `--ink` / `--primary`）。他プロジェクトにコピーすると、そのプロジェクトの同名トークンと衝突する。PicoCSS が `--pico-*` を付けているのはこのため。

選択肢は2つ。

- **接頭辞を付ける**: `--base-ink` / `--base-paper` など。衝突しないが、`base.css` とパレットの写像が少し冗長になる。
- **付けない**: コピー先が `--base` を譲る前提。短いが、コピー先の都合で壊れやすい。

## プロパティを増やさない

### border-color を先に指定しても減らない

`border-color` は継承されない。`* { border-color: var(--line) }` を1回足しても、各所の `border: 1px solid var(--line)` が `border: 1px solid` になるだけで、宣言数は1対1のまま。しかも要素ごとの色の差し替えが効かなくなる。

減らせるのは「値の重複」だけで、宣言数ではない。辺を `--rule`（`1px solid var(--line)`）に束ねるのは有効だが、それは変更点を1箇所に集める話。

### 実際に減るもの

- **base にプロパティを集約する**。components 側は差分だけにし、同じプロパティを書き直さない。
- **1回しか使わないトークンをやめる**。UIトークンは、その値を使う部品の CSS に置く。共有が成立するときだけ base / patterns に上げる。
- **no-op を書かない**。`padding: 0` / `background: transparent` / `border-radius: 0` のように初期値と同じ宣言は、上書きしていないなら削る。
- **要素ごとに適用しすぎない**。見出しのサイズと太さは `base.css` の1箇所だけ。`components` 側で同じ値を再指定しない。
- **重複セレクタを畳む**（`.line` が2ブロックに分かれていた、など）。
- **パススルーを消す**。`--astro-code-*` は Shiki の契約なので残すが、`--code-*` 経由の中間写像は削った。

## 守ること

- `base.css` は `--topbar-*` / `--card-*` / `--toc-*` / `--syntax-*` などの上位トークンを読まない。
- `palette/` は生値と契約の写像だけ。UIトークンを読まない。
- `components/` は生のパレット値（`--rp-*` など）を読まない。
- `components/` は生の `font-size` / `font-weight` を書かず、base の契約を読む。
- `palette/` 以外で生の色（hex / rgb / hsl / oklch など）を書かない。色は palette、components 側は意味名のエイリアスだけ。
- レイヤー名は `index.css` の先頭にだけ書く。

`tests/css-architecture.test.ts` が上4つ、レイヤー名、`!important` の範囲、フォントサイズ／ウェイト、色の定義場所を機械的に検査する。

## 追加するとき

### コンポーネント

1. まず `base.css` の契約か、その部品の CSS に名前を足せるか考える。プロパティを components に書く前に、base の口で表現できないか見る。
2. 1ファイルで完結する見た目は `components/<name>.css`（`@layer components`）に置く。
3. 幅・グリッド・配置は `layout/`（同じく `@layer components`）に置く。
4. 文脈の差し替えは、その文脈を所有するページの CSS（例: `page/link.css`）に置く。
5. 要素や `data-*` で一意に指せるならクラスを増やさない。

### 型・余白

`base.css` の契約を変えると本文とUIの両方に効く。UIだけ変えたいときは、その部品の CSS に差分を置く。
