# 画像の配信と最適化

## 何が起きていたか

ページに埋め込んだ Scrapbox の画像が、Chrome で次のように落ちていた。

```text
net::ERR_BLOCKED_BY_RESPONSE.NotSameOrigin
blockedReason: corp-not-same-origin
```

原因はこちらのヘッダではない。`https://scrapbox.io/files/...` は 302 で
Google Cloud Storage へ転送するが、**その 302 レスポンス**に

```text
cross-origin-resource-policy: same-origin
```

が付いている。`<img>` の通常の読み込みは `no-cors` なので、リダイレクトの
時点で CORP に阻まれる。転送先の GCS に CORP は無い。

削除済みプロジェクトのファイルは 404 の JSON を返すが、この 404 にも
`same-origin` が付く。そのため「画像が 404」ではなく「CORP でブロック」と
いうエラーになり、原因が見えにくくなる。

COEP は設定していない。COEP を足すとさらに多くの画像が落ちるので、この
問題に対して COEP は関係ない。

## 方針

ビルドは何も判定せず、**そのまま読めるホストはホットリンクのまま**にする。
ローカル化したい URL は、手動で content に取り込む（この節の最後を参照）。

| 対象                                    | 扱い                                                 |
| --------------------------------------- | ---------------------------------------------------- |
| content が `/media/<hash>.<ext>` を参照 | 変種を作り `picture` で配る                          |
| ホットリンクのリモート画像              | `<img src="https://...">` のまま（loading だけ補う） |
| content 内の fs 画像（`![[ ]]` / 相対） | ビルド時に取り込み、変種を作る                       |

取り込み済みの画像は `/media/<content-hash>.<ext>` で参照する。原本は
`content/_media/<hash>.<ext>`、元 URL は `content/_media/<hash>.json` に残る。

## 解像度と形式

ローカル化した画像（`/media/*`）は、幅と形式の変種を作って `picture` で配る。

| 項目     | 値                                                         |
| -------- | ---------------------------------------------------------- |
| 幅       | 400 / 800 / 1600（元が小さい場合は原寸まで。拡大はしない） |
| 形式     | JXL → AVIF → WebP の順に `source`                          |
| 品質     | JXL q70 / AVIF q45 / WebP q82                              |
| 対象外   | 幅 120px 未満、SVG、アニメ GIF                             |
| `img` 側 | 最大幅の WebP。`srcset` + `sizes` + `width` / `height`     |

変種の名前は `<sha>-<width>q<quality>.<ext>`。元の内容ハッシュに幅と品質を
足しているので、設定を変えれば別名になり、キャッシュが混ざらない。

高さが 6000px を超える画像は、縦横比を保ったまま高さ 6000px に収まる幅へ
落とす。1600×10961 のスクショは 875×5994 になる。

`sizes` は画像の文脈で決める。本文は `(min-width: 44rem) 44rem, 100vw`、
リンクカードは `(min-width: 44rem) 7rem, 5rem`、カードのサムネイルは
`(min-width: 44rem) 11rem, 50vw`。作者が `sizes` を書いていればそれを、
`width` だけなら `300px` のようにその幅を使う。

`width` だけが指定された画像には、変種の縦横比から `height` を計算して足す。
`width` と `height` の両方があれば触らない。`loading="lazy"` と
`decoding="async"` を補い、本文の最初の画像だけ `loading="eager"` と
`fetchpriority="high"` にする。

JXL は sharp（libvips）がエンコーダを持たないので `cjxl` を呼ぶ。無い環境
では JXL だけ落として AVIF / WebP で続ける。

`picture` は `display: contents` にして、レイアウトは `img` を直接置いたときと
同じにする。カード内のサムネイルも同じ経路を通るが、幅 400px 未満の画像は
変換しないのでアイコン等はそのまま。

## リモート画像のローカル化（手動）

ローカル化したい URL を引数に、content 側の取り込みスクリプトを実行する。

```sh
bun scripts/localize-image.ts <url> [url...]
```

やること:

1. 画像を取得（`.cache/media/index.json` に取得済みならそれを使う）
2. `content/_media/<sha>.<ext>` に原本、`content/_media/<sha>.json` に元 URL を書く
3. content の参照を書き換える（`.csn` は `[:/media/<sha>.<ext>]`、`.md` / `.mdx`
   は `![](<相対パス>)`、`<img src>` は `/media/<sha>.<ext>`）
4. 書き換えたファイルは `content/.media-backup/<timestamp>/` に退避する

取得に失敗した URL はスキップして報告する。冪等なので、2 回目以降は何もしない。

## content 内の fs 画像

`content` 内の画像はビルド時に `/media/<sha>.<ext>` へ取り込まれ、変種生成は
`/media/*` と同じ経路を通る。

- Obsidian の `![[img.png]]` / `![[img.png|300]]` / `![[img.png|300x200]]`
- Markdown / MDX の `![](./img.png)` / `![alt](../img.png)`

`![[...]]` のファイル名は content 全体の索引から解決し、同じ名前が複数ある
ときは現在のファイルに近いものを選ぶ。`.contentignore` で除外されたファイル
は解決しない。

`width` を指定したときは、取り込み後に `sizes="<width>px"` が付き、変種の
縦横比から `height` が補われる。

`public/images/` は別扱いで、今も変種生成の対象外。content 外の画像を
置く場所ではなく、サイト自身のアイコンなどの置き場として扱う。

## ビューワー

ローカル化した画像を `<a data-viewer>` で包む。`alt` が空の画像はリンク名を
`画像を拡大` にして、無名リンクにしない。2MB 以下の原本は
`/media/<sha>.<ext>` として `dist` に写し、それより大きいものは最大の変種を
開く。`content/_media/<sha>.json` に元 URL があれば `data-source` に入れ、
ビューワーから「原本を開く」で外部 URL を開ける。

`client.imageViewer` が有効なときだけ `src/scripts/image-viewer.ts` を読み、
リンクのクリックで `<dialog>` を開く（JS 無効時は本来のリンクとして原本を
開く）。既存のリンクに包まれた画像は対象外。

## 配信ポリシー

`public/_headers`（Cloudflare 形式）で明示する。

| パス             | CORP           | Cache-Control                 | 意図                                                 |
| ---------------- | -------------- | ----------------------------- | ---------------------------------------------------- |
| `/media/*`       | `cross-origin` | `max-age=31536000, immutable` | 内容ハッシュ。サイトが所有する公開画像               |
| `/:slug/og.webp` | `cross-origin` | `max-age=3600`                | ページごとの OG。URL は固定なので immutable にしない |
| `/og.webp`       | `cross-origin` | `max-age=3600`                | canonical を持たないページ用の共通画像               |
| `/fonts/*`       | `same-origin`  | `max-age=31536000, immutable` | 他サイトにフォントを配らない                         |
| `/_astro/*`      | `same-origin`  | `max-age=31536000, immutable` | サイト内の CSS / JS                                  |
| HTML             | 設定しない     | -                             | 文書は CORP の対象外。COEP / COOP も付けない         |

HTML を埋め込ませたくない場合は、CORP ではなく CSP の `frame-ancestors` で
制御する。CORP は「サブリソースとして読ませるか」の話で、文書のフレーミング
とは別のレイヤー。

`_headers` を解釈しないホスト（GitHub Pages など）では、この表のヘッダは
付かない。その場合も `/media/*` は CORP 未設定 = 外部参照可能なので、
画像が読めなくなることはない。

## 実装

```text
src/lib/media/
  url.ts          リモート判定、公開 URL の判定（SSRF 対策）
  type.ts         先頭バイトから MIME / 拡張子を決める
  policy.ts       ホストごとの CORP 判定（7 日キャッシュ）
  store.ts        .cache/media への取得・内容ハッシュ・インデックス
  variants.ts     幅 × 形式の変種生成（sharp + cjxl）とキャッシュ
  html.ts         <img> の書き換えと <picture> の組み立て
  middleware.ts   dev の HTML 応答を書き換える
  endpoint.ts     dev の /media/[...path]
  build.ts        astro:build:done で dist の HTML を書き換える
  integration.ts  Astro integration
```

### build

`astro:build:done` で `dist/**/*.html` を走査する。Astro のレンダラ
（Markdown / Cosense / リンクカード / 404）には手を入れない。出力された
`<img>` だけを見るので、どのレンダラの画像でも同じ扱いになる。

1. `<img src>` を集める
2. ホストごとに CORP を調べる
3. 必要な画像だけ取得し、内容の SHA-256 で `.cache/media` に置く
4. ローカル化した画像の変種（幅 × 形式）を `.cache/media` に作る
5. HTML の `src` を `/media/...` に差し替え、変種があれば `<picture>` にする
6. 取得できなかった `<img>` は削除する
7. 参照されたファイル（元画像と変種）だけを `dist/media` に写す

変種は内容ハッシュ由来で不変なので `immutable` を付けてよい。

### dev

同じ `rewriteHtmlImages()` を middleware から呼ぶ。画像実体は
`/media/[...path]` が `.cache/media` から返す。変種は初回アクセス時に生成し、
以降はキャッシュを返す。

## 取得時の制限

- `http` / `https` の 80 / 443 のみ
- localhost / プライベート IP / リンクローカル / メタデータサービスを拒否
- `Content-Type` だけでなく先頭バイトで画像か判定
- 25 MB を上限
- SVG は `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`
  付きで返す

DNS 解決後の IP までは見ていないので、DNS rebinding に対する完全な防御では
ない。コンテンツは自分しか書かない前提の、事故防止用のガード。

## 既知の限界

- ホスト単位の判定なので、同じホストでもパスによって CORP が違う場合は
  取りこぼす可能性がある
- CORP を付けていないホストの画像は、404 でもビルド時には検証しない。
  読み込みに失敗した `<img>` は Layout の error ハンドラで DOM から消す
- JavaScript が後から挿入する画像は、このパイプラインの対象外（error
  ハンドラは効く）
- `<img srcset>` は生成するが、CSS の `background-image` は対象外
- 7 日キャッシュの間にホスト側の CORP が変わると、次のビルドまで反映が遅れる
- 2MB を超える画像のビューワーは最大変種（高さ上限 6000px）で、原本ではない
- 相対画像の `![[...]]` は `.md` / `.mdx` が対象。Cosense の `[:/...]` は
  これまで通り `public/` 前提
