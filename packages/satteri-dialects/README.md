# @saqula/satteri-dialects

Sätteri の mdast プラグイン。Markdown 方言のうち、次の 4 つを扱う。

- `:::` コンテナ（Zenn の `message` / `details`、Qiita の `note`）
- `> [!TYPE]` callout（GitHub alerts と Obsidian callouts）
- `[[...]]` / `![[...]]`（Obsidian の wikilink と埋め込み）
- `^[text]` のインライン脚注（Obsidian / Zenn。GFM の `[^id]` は Sätteri 側）

ページ単位の `dialect:` は取らない。構文の具体性と、大文字・小文字・fold の
有無といった文脈で解釈する。

## 使い方

```ts
// astro.config.mjs
import { defineConfig } from "astro/config";
import { satteri } from "@astrojs/markdown-satteri";
import { satteriDialects } from "@saqula/satteri-dialects";

export default defineConfig({
  markdown: {
    processor: satteri({
      // `:::` と `[[...]]` をパースするために必要。
      features: { directive: true, wikilinks: true },
      mdastPlugins: [
        satteriDialects({
          wikiLinks: {
            resolve: (target) => {
              const href = targetMap.get(target);
              return href ? { href, kind: "note" } : undefined;
            },
          },
        }),
      ],
    }),
  },
});
```

## 出力

```md
:::message alert
警告
:::
```

```html
<aside class="message message-alert"><p>警告</p></aside>
```

```md
:::details タイトル
中身
:::
```

```html
<details class="details">
  <summary>タイトル</summary>
  <div class="details-content"><p>中身</p></div>
</details>
```

```md
> [!NOTE]
> 補足
```

```html
<aside class="callout callout-note">
  <p class="callout-title">Note</p>
  <div class="callout-content"><p>補足</p></div>
</aside>
```

```md
本文^[インラインの*脚注*]です。
```

```html
<p>
  本文<sup><a href="#user-content-fn-inline-1" data-footnote-ref>1</a></sup
  >です。
</p>
<section data-footnotes class="footnotes">
  <ol>
    <li id="user-content-fn-inline-1">
      <p>インラインの<em>脚注</em> ↩</p>
    </li>
  </ol>
</section>
```

## 解釈のルール

### コンテナ

- `:::message` / `:::message alert`
- `:::details タイトル` と `:::details[タイトル]`
- `:::note info|warn|alert`（`warning` も warn として扱う）
- 未知の `:::` は内容を捨てず `<div class="directive directive-unknown ...">` で包み、
  Sätteri の診断に warning を出す
- `:::message` などを個別に無効にした場合は、中身だけを残す（unwrap）

`:::details タイトル` のタイトルは Sätteri の AST に残らないため、元ソースの
行を読み直して復元している。`:::details{open}` は開いた状態になる。

### callout

GitHub alerts は大文字（`[!NOTE]`）、Obsidian callouts は小文字・混在
（`[!note]`）として読む。

- 大文字の `NOTE` / `TIP` / `IMPORTANT` / `WARNING` / `CAUTION` は GitHub alerts。
  マーカーの後に続く文字列は本文。
- それ以外は Obsidian callout。マーカーの後に続く文字列はタイトル。
- `-` / `+` が付いていれば Obsidian の折りたたみ。`<details>` になり、
  `+` は開いた状態。
- タイトルが無ければ既定タイトル（`Note` など）を出す。
- callout でない blockquote は触らない。

### wikilink

- `[[Note]]` / `[[Note|別名]]` / `[[Note#見出し]]` を `resolve` で解決する。
- `resolve` が `undefined` を返したとき、typed ref（`chatgpt:...` など）は
  alias、無ければ scheme 名のテキストになる。
- それ以外の未解決リンクは既定で `/?q=<target>` への赤リンク（`is-missing`）。
  `missing: "text"` にするとテキストになる。
- `![[Note]]` はノートへのリンクに、`![[img.png|300]]` は（`kind: "attachment"`
  のとき）幅付きの画像になる。解決できなければテキストに落とす。
- `resolve` は同期関数。タイトルや alias の解決は呼び出し側の責務。

### インライン脚注

- `^[text]` を GFM の脚注参照にし、定義をページ末尾に足す。`[^id]` は
  Sätteri の GFM 脚注がそのまま扱う。
- 脚注の中身はノードのまま定義に移すので、強調・リンク・コードに加えて
  wikilink など他の mdast プラグインの変換もそのまま動く。
- 参照の ID は `inline-1`, `inline-2`, …。既存の `[^inline-1]:` 定義とは
  衝突しない番号を選ぶ。
- コード（インライン / フェンス）とエスケープした `\^[` は変換しない。
- リンクの中、脚注定義の中、見出しの中は対象外。入れ子のインライン脚注も対象外。
  見出しを外すのは、Sätteri の見出し収集が `<sup>` の脚注番号も拾い、
  目次と slug に `1` が混ざるため。

## オプション

```ts
satteriDialects({
  containers: {
    message: true,
    details: true,
    note: true,
    unknown: "render", // "drop" も可
    detailsFallbackTitle: "Details",
  },
  callouts: {
    github: true,
    obsidian: true,
    showTitle: true,
    titles: { note: "補足" },
  },
  wikiLinks: {
    resolve: (target) => (map.has(target) ? { href: map.get(target)! } : undefined),
    missing: "link", // "text" も可
    searchHref: (target) => `/?q=${encodeURIComponent(target)}`,
  },
  footnotes: {
    inline: true,
  },
});
```

`containers: false` / `callouts: false` / `wikiLinks: false` / `footnotes: false`
でそれぞれ無効にできる。`footnotes` は既定で有効。

## 制限

- `:::` を使うには `features.directive: true`、`[[...]]` を使うには
  `features.wikilinks: true` が必要。
- wikilink の見出し・block はページへのリンクまで。フラグメントはまだ付けない。
- ノートの transclusion（`![[Note]]` の本文展開）は未対応。リンクに落とす。
- インライン脚注の入れ子、リンクの中、見出しの中、GFM 脚注定義の中は未対応。
- 脚注のラベル（`Footnotes`）と戻りリンクの読み上げ（`Back to reference 1`）は
  Sätteri の `features.gfm.footnotes` で変える。このプラグインの担当外。
- MDX では要素を作らない。`:::` と callout は中身だけを出し、`[[...]]` は
  URL を書き換えるところまで動く。
- `features.directive` は `:::` だけでなく `::name[...]` と `:name[...]` も
  directive にする。Sätteri はハンドラの無い directive を出力しないため、
  このプラグインは未知の directive を子要素に展開して中身を残す。
