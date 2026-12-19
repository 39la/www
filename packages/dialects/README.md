# @saqula/dialects

Sätteri の mdast プラグイン。Markdown 方言のうち、次の 5 つを扱う。

- `:::` コンテナ（Zenn の `message` / `details`、Qiita の `note`）
- `> [!TYPE]` callout（GitHub alerts と Obsidian callouts）
- `[[...]]` / `![[...]]`（Obsidian の wikilink と埋め込み）
- `^[text]` のインライン脚注（Obsidian / Zenn。GFM の `[^id]` は Sätteri 側）
- 画像キャプション（Zenn の画像直後の `*caption*`）

ページ単位の `dialect:` は取らない。構文の具体性と、大文字・小文字・fold の
有無といった文脈で解釈する。

## Sätteri との境界

サブパスで分けている。

| サブパス | 中身                                                       | Sätteri  |
| -------- | ---------------------------------------------------------- | -------- |
| `.`      | `satteriDialects()` / `satteriDialectsHast()` と、その設定 | 要る     |
| `./core` | mdast / hast の変換とオプション解決                        | 要らない |

- `src/plugin.ts` だけが Sätteri を import する。Sätteri の
  `MdastVisitorContext` / `HastVisitorContext` を `DialectContext` /
  `FigureContext` に適合させる。
- `src/core/*`, `src/hast/*` は mdast / hast と `DialectContext` /
  `FigureContext` だけを使う。Sätteri のクラスやプラグイン型は import しない。

そのため、Sätteri を使わないホストは `@saqula/dialects/core` から
変換だけを呼べる。`source` / `replaceNode` / `removeNode` / `appendChild` /
`setUrl` / `setAlt` / `setData` / `setChildren` / `report` を持つ visitor を
渡せばよい。ox-content の mdast を自前で編集する場合も同じ。

## 使い方

```ts
// astro.config.mjs
import { defineConfig } from "astro/config";
import { satteri } from "@astrojs/markdown-satteri";
import { satteriDialects, satteriDialectsHast } from "@saqula/dialects";

export default defineConfig({
  markdown: {
    processor: satteri({
      // `:::` と `[[...]]` をパースするために必要。
      features: { directive: true, wikilinks: true },
      mdastPlugins: [
        satteriDialects({
          wikiLinks: {
            resolve: (target, context) => {
              const attachment = attachments.resolve(target, context.fileURL);
              if (attachment) return { href: attachment, kind: "attachment" };

              const href = targetMap.get(target);
              return href ? { href, kind: "note" } : undefined;
            },
          },
          localImages: {
            resolve: (url, fileURL) => resolveLocalImage(url, fileURL),
          },
        }),
      ],
      hastPlugins: [satteriDialectsHast()],
    }),
  },
});
```

## ox-content アダプタ

`@saqula/dialects/ox` は ox-content の Markdown レンダラ向けアダプタ。

```ts
import { createOxContentMarkdownRenderer } from "@ox-content/vite-plugin/markdown";
import { oxDialects, oxDialectsHast, prepareOxSource } from "@saqula/dialects/ox";

const prepared = prepareOxSource(source, options);
const renderer = createOxContentMarkdownRenderer({
  root: cwd,
  oxContent: {
    containers: false,
    transformers: [oxDialects(options)],
  },
});
const result = await renderer.render({ source: prepared.source, documentPath: filePath });

const processor = unified().use(oxDialectsHast(options)).use(rehypeStringify);
```

- `prepareOxSource` は `:::` コンテナを HTML ラッパーへ展開し、ox-content のネイティブなコンテナ機能に頼らず Sätteri と同じマークアップにする。返す `warnings` を診断として使える。
- `oxDialects` は ox-content の mdast トランスフォーマー。callout・wikilink・インライン脚注・ソフトブレークを変換する。ox-content は mdast の `data.hName` / `data.hProperties` を解釈しないため、アダプタが等価な HTML と属性へ落とす。
- `oxDialectsHast` は rehype プラグイン。callout タイトルの余分な空白を取り除き、画像キャプションを `figure > figcaption` にする。
- リンク解決は `wikiLinks.resolve` を渡す。埋め込み `![[...]]` は `resolve(target, { isEmbed: true })` が `{ href, kind: "attachment" }` を返すと画像になる。

Sätteri と ox-content の両エンジンで、コンテナ・callout・wikilink・画像キャプションの出力が同じ契約になることを結合テストで確認している。脚注の GFM マークアップは各エンジンのレンダラが決めるため、参照・定義・強調の保持を共通の契約とする。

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

```md
![](https://example.com/a.png)
_キャプション_
```

```html
<figure class="image">
  <img src="https://example.com/a.png" alt="" />
  <figcaption>キャプション</figcaption>
</figure>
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
- `context.isEmbed` で `[[...]]` と `![[...]]` を区別できる。`context.fileURL` は
  現在のファイルで、添付の相対解決に使う。
- `localImages.resolve(url, fileURL)` は Markdown の相対画像をサイト内 URL に
  書き換える。`fileURL` を基準に解決し、`/media/...` などを返す。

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

### 画像キャプション

対応するのは Zenn の記法だけ。他の方言にはキャプションの構文がない。

```md
![](https://example.com/a.png)
_キャプション_
```

- 画像と同じ段落にあり、画像の直後の改行を挟んで `*...*` が単独で続くときだけ
  キャプションとして扱う。空行を挟むと別の段落なので対象外。
- `[![](https://example.com/a.png)](https://example.com)` のようにリンクで
  包んだ画像も対象。
- `*...*` の `em` は落とし、中身だけを `figcaption` に入れる。`**...**`
  （strong）はキャプションにしない。
- alt はキャプションにしない。alt は画像の代替テキストのまま。

方言ごとのキャプションの扱いは次の通り。

| 方言     | 記法                                             | 実際の出力                                                                | このプラグイン      |
| -------- | ------------------------------------------------ | ------------------------------------------------------------------------- | ------------------- |
| GitHub   | なし。`<figure><figcaption>` を生 HTML で書く    | sanitizer が `figure` / `figcaption` を許可する。GFM に構文はない         | 生 HTML のまま      |
| Qiita    | なし                                             | sanitizer の許可要素に `figure` / `figcaption` がなく、書いても削除される | 非対応              |
| Zenn     | 画像の直後の行に `*caption*`                     | `<p><img class="md-img"><em>caption</em></p>` を出し、CSS で見せるだけ    | `figcaption` に昇格 |
| Obsidian | なし（`![[img\|alt]]` の `alt` は alt テキスト） | コアにキャプション機能はなく、alt の表示は機能要望                        | 対象外              |

GitHub は Markdown の構文としてキャプションを持たないが、生 HTML の
`figure` / `figcaption` はサニタイズ後も残る。Qiita は同じ生 HTML を書いても
`figure` / `figcaption` が許可要素にないため落ちる。Zenn の `*caption*` は
見た目だけの `<em>` で、`figure` / `figcaption` ではない。Obsidian は alt を
キャプションとして表示しない（alt をキャプションにする案はフォーラムの
機能要望に留まっている）。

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
  figures: {
    zenn: true,
  },
  localImages: {
    resolve: (url, fileURL) => "/media/example.png",
  },
  footnotes: {
    inline: true,
  },
});
```

`containers: false` / `callouts: false` / `wikiLinks: false` / `footnotes: false`
でそれぞれ無効にできる。`figures` は HAST 側なので
`satteriDialectsHast({ figures: false })` で無効にする。`figures` と `footnotes` は
既定で有効。

## 制限

- `:::` を使うには `features.directive: true`、`[[...]]` を使うには
  `features.wikilinks: true` が必要。
- wikilink の見出し・block は解決先 href に `#見出し` / `#^block` を付ける。`href` に既に `#` があるときは触らない。
- ノートの transclusion（`![[Note]]` の本文展開）は未対応。リンクに落とす。
- インライン脚注の入れ子、リンクの中、見出しの中、GFM 脚注定義の中は未対応。
- 画像キャプションは Zenn の `*caption*` だけ。GitHub の生 HTML はそのまま通し、
  Qiita / Obsidian のキャプションは扱わない。
- 画像キャプションは 1 枚につき 1 つ。画像が段落の先頭にあり、直後に `*...*`
  が続く形だけを対象にする。`![](url =250x)` の幅指定は Sätteri が画像として
  パースしないため、幅指定とキャプションの併用は未対応。
- 脚注のラベル（`Footnotes`）と戻りリンクの読み上げ（`Back to reference 1`）は
  Sätteri の `features.gfm.footnotes` で変える。このプラグインの担当外。
- MDX でも figure は HAST で作る。`:::` と callout は中身だけを出し、
  `[[...]]` と画像 URL は書き換える。
- `features.directive` は `:::` だけでなく `::name[...]` と `:name[...]` も
  directive にする。Sätteri はハンドラの無い directive を出力しないため、
  このプラグインは未知の directive を子要素に展開して中身を残す。
