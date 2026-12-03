# 配信アセットの最適化

対象は minify・OG 画像・自前ホスティング画像・アイコンの 4 つ。
数値は 2026-12-02 時点の `packages/app/dist` と `.cache/media` の実測。

## 0. 現状

| 項目         | サイズ                        | 補足                                  |
| ------------ | ----------------------------- | ------------------------------------- |
| `dist` 全体  | 210MB                         |                                       |
| `dist/media` | 99MB / 160 枚                 | 最大 4096×3072、縦長は 2502×17140     |
| `dist/og`    | 36MB / 2036 枚                | PNG、平均 16.8KB                      |
| CSS          | 75.8KB（gzip 16.4 / br 12.3） | うち 64KB が 99 個の `@font-face`     |
| JS           | 6.6KB（gzip 2.7）             | 1 chunk                               |
| `index.html` | 826KB（gzip 185KB）           | 2064 枚のカードと要約を全部埋めている |

## 1. CSS / HTML / JS の minify

### 実効値（追加設定なしでこうなる）

| 対象            | キー                                | 値                                   | 決めている場所   |
| --------------- | ----------------------------------- | ------------------------------------ | ---------------- |
| HTML の空白除去 | `compressHTML`                      | `"jsx"`                              | Astro の既定     |
| CSS の minify   | `vite.build.cssMinify`              | 実質 `lightningcss`                  | Vite 8           |
| CSS の変換      | `vite.css.transformer`              | `"postcss"`                          | Vite の既定      |
| CSS の target   | `vite.build.cssTarget`              | 未設定（`build.target` は `esnext`） | Astro            |
| JS の minify    | `vite.build.minify`                 | `"oxc"`                              | Vite 8 の既定    |
| JS の target    | `vite.build.target`                 | `"esnext"`                           | Astro            |
| 小さいアセット  | `vite.build.assetsInlineLimit`      | 4096                                 | Vite の既定      |
| CSS の inline   | `build.inlineStylesheets`           | `"auto"`（4KB 未満を inline）        | astro.config.mjs |
| modulepreload   | `vite.build.modulePreload.polyfill` | `false`                              | Astro            |

`cssMinify: true` は Vite 内部で「esbuild 以外 = lightningcss」に落ちる。
Lightning CSS が `@layer` とネストを保ったまま minify している。

### 明示するならこれ

```js
// packages/app/astro.config.mjs
export default defineConfig({
  compressHTML: "jsx",
  build: { inlineStylesheets: "auto" },
  vite: {
    build: {
      target: "esnext",
      minify: "oxc",
      cssMinify: "lightningcss",
    },
  },
});
```

これは既定を明示するだけで、いまの出力は変わらない。

### 出力が変わる設定は 2 つだけ

1. **コメントと generator を消す**
   - `compressHTML: "jsx"` は HTML コメントを残す。`Layout.astro` の
     theme-color のコメントが全 2064 ページに出ている
   - `<meta name="generator">` も全ページに約 45 バイト
   - 合計 200KB 程度。gzip では数 KB だが、無料
2. **フォント CSS を別ファイルにする**
   - 75.8KB の 85% は `fonts.generated.css` の 99 個の `@font-face`
   - 別ファイルにすると、コンテンツを変えたときに本体 CSS のハッシュが
     巻き添えで変わらなくなる
   - リクエストは 1 本増える。再訪者の 12KB が助かるだけなので好み

### 罠

- `build.cssTarget` を下げる（`chrome100` など）と、Lightning CSS が
  ネストを展開してフォールバックを足す。CSS はむしろ大きくなる。
  モダンブラウザだけを対象にするなら触らない
- `minify: "terser"` は terser の追加と引き換えに gzip 0.1KB
- `html-minifier-terser` は gzip 数 %。Astro の出力を再パースするリスクの方が高い

### 転送時の圧縮

ビルド側に設定は無い。Cloudflare がテキスト応答を自動で圧縮する。
クライアントの `Accept-Encoding` に応じて Brotli / Zstandard / Gzip を選び、
プランの既定は Free が Zstandard、Pro / Business が Brotli。手元の実測は:

| アセット          |    raw |   gzip | brotli |
| ----------------- | -----: | -----: | -----: |
| CSS               | 85.8KB | 19.4KB | 14.5KB |
| JS                |  6.6KB |  2.7KB |  2.3KB |
| HTML（記事 1 枚） | 25.6KB |  6.9KB |  5.8KB |

`Cache-Control: no-transform` を付けると圧縮が止まるので、付けてはいけない。
Brotli を Zstandard より優先させたい場合は、リポジトリではなくゾーンの
Compression Rule で圧縮順を指定する。

### minify で減らない本命

`index.html` / `created` / `name` が 826KB。2064 枚のカードと要約を全部 HTML に
埋めているため。検索をクライアントでやるなら一覧を `/pages.json` にして遅延取得
するか、初期表示枚数を絞る。これは minify ではなく情報設計の話。

## 2. OG 画像（WebP で実装済み）

レイアウトは `docs/proposals/og-layouts/05-left`（左 630 の青い正方形、紙色の題、
下にドメイン）。色は紙 `#d6d7dc` と青 `#1463e4` の 2 色だけ。

`format: "webp"` + `lossless: true` にした。takumi がネイティブに出力でき、
追加依存はない。`og:image` は 1 本しか出せず、複数書いてもクローラは最初の
1 枚しか見ないので、フォールバックに頼らず 1 形式を選ぶ必要がある。

実ファイルで測った結果:

| 形式           | 平均   | 2036 枚換算 | 備考                             |
| -------------- | ------ | ----------- | -------------------------------- |
| PNG（変更前）  | 16.8KB | 36MB        |                                  |
| WebP lossless  | 12.7KB | 25MB        | 文字が劣化しない（採用・実出力） |
| WebP lossy q82 | 13.2KB | 27MB        | 劣化するのに lossless より大きい |
| AVIF q35       | 5.7KB  | 12MB        | 一番小さい                       |
| JXL lossless   | 13.1KB | 27MB        |                                  |
| JXL q90        | 21.3KB | 43MB        | PNG より大きい                   |

この画像種（フラットな色面と文字）では、JXL は WebP lossless より大きい。
AVIF は最小だが、クローラ側の対応を確認してから切り替える。
05-left のフラットな 2 色レイアウトに変えた後の実出力は 2044 枚で 8.0MB
（平均 4.0KB、中央値 3.4KB）。旧レイアウトの WebP は 25MB だったので、
配色と面の構成を変えただけで 3 分の 1 になった。

### 変更点

- `src/lib/og/image.ts` に `OG_IMAGE`（形式・MIME・拡張子・寸法）を集約
- `pageOgPath` / キャッシュ / バッチ / dev ルート（`[name].webp.ts`）/
  `og:image:type` / `og.webp` のフォールバック / oEmbed の thumbnail
- `pageOgName` の hash に形式が入るので、変えれば全 URL が自然に変わる
- 旧 `.png` のキャッシュは `pruneOgCache` が掃除する

## 3. 自前ホスティング画像

### 現状

- 160 枚 / 98.9MB。最大 4096×3072、縦長は 2502×17140
- 本文の幅は `--measure: 44em` = 704px。4096px は 5.8 倍
- `width` / `height` 属性が無いので CLS が出る

### 計測方法

全 160 枚を幅 1600 に縮めてから（拡大はしない）各形式で符号化した。

- WebP: `cwebp -q N`（libwebp）
- JXL: `cjxl -q N -e 7`（libjxl 0.12）
- AVIF: `ffmpeg -c:v libaom-av1 -crf N -cpu-used 6`（libaom）

`-q` / CRF の意味はエンコーダごとに違うので、**形式をまたいだ品質の比較は
できない**。ここではサイズの分布だけを見る。

### 結果（1600px 1 本、原画像 98.9MB）

| 設定       | 合計   | 原画像比 | 中央値 | p90     | p99     | 最大   | 比率p50 | 比率p90 | 比率p99 |
| ---------- | ------ | -------- | ------ | ------- | ------- | ------ | ------- | ------- | ------- |
| webp q55   | 5.9MB  | 6.0%     | 19.9KB | 97.9KB  | 233.8KB | 607KB  | 11.3%   | 29.6%   | 61.7%   |
| webp q70   | 6.8MB  | 6.9%     | 22.4KB | 113.9KB | 265.7KB | 673KB  | 12.5%   | 33.0%   | 64.4%   |
| webp q82   | 8.9MB  | 9.0%     | 28.6KB | 152.0KB | 326.3KB | 832KB  | 15.6%   | 38.7%   | 81.6%   |
| webp q92   | 13.6MB | 13.8%    | 42.8KB | 235.0KB | 538.2KB | 1131KB | 22.1%   | 51.1%   | 133.7%  |
| jxl q55    | 6.1MB  | 6.2%     | 23.8KB | 93.7KB  | 263.6KB | 704KB  | 13.3%   | 38.7%   | 92.5%   |
| jxl q70    | 7.9MB  | 8.0%     | 28.8KB | 126.2KB | 320.5KB | 881KB  | 16.6%   | 45.7%   | 105.6%  |
| jxl q82    | 10.4MB | 10.5%    | 37.1KB | 167.4KB | 395.5KB | 1086KB | 20.8%   | 56.4%   | 117.7%  |
| jxl q92    | 15.3MB | 15.4%    | 55.4KB | 259.0KB | 537.2KB | 1469KB | 29.3%   | 76.9%   | 161.6%  |
| avif crf24 | 6.3MB  | 6.3%     | 21.0KB | 104.2KB | 269.6KB | 575KB  | 11.0%   | 32.5%   | 63.0%   |
| avif crf32 | 4.5MB  | 4.5%     | 14.0KB | 76.7KB  | 195.4KB | 471KB  | 8.3%    | 26.6%   | 49.1%   |
| avif crf40 | 3.2MB  | 3.2%     | 10.1KB | 49.3KB  | 143.9KB | 396KB  | 6.6%    | 20.6%   | 35.6%   |
| avif crf48 | 2.1MB  | 2.2%     | 6.8KB  | 31.2KB  | 96.1KB  | 286KB  | 4.6%    | 16.3%   | 31.3%   |

比率は画像ごとの「変換後 / 元ファイル」。p99 が 100% を超える設定は、
元から圧縮済みの JPEG を再圧縮して**大きくなった**画像がある。

### 読み方

- 解像度を 1600 に落とすだけで 99MB → 6〜15MB。ここが一番効く
- 同じ名目の品質なら AVIF が最小。JXL と WebP は近く、画像によって勝敗が入れ替わる
- JXL q82 は p99 が 118% で、一部の画像が元より大きくなる。
  JXL を先頭に置くなら q70 前後が安全
- 3 形式すべてを出すと、1600px 1 本で 22.8MB（q82 / crf32 / q70 の合計）。
  400/800/1600 の 3 段にすると概算 1.5 倍で 35MB 前後。元の 99MB よりは小さい
- 元ファイルより大きい変種は捨てて元を配る、という規則を入れる

### パイプライン

1. 元を幅 400 / 800 / 1600 に丸める（拡大しない）
2. JXL / AVIF / WebP を出す（JXL は `cjxl`、AVIF/WebP は `sharp` を想定）
3. `/media/*` の `img` を `picture` に置き換える

   ```html
   <picture>
     <source
       type="image/jxl"
       srcset="…-400.jxl 400w, …-800.jxl 800w, …-1600.jxl 1600w"
       sizes="(min-width: 44rem) 44rem, 100vw"
     />
     <source type="image/avif" srcset="…-400.avif 400w, …" sizes="…" />
     <source type="image/webp" srcset="…-400.webp 400w, …" sizes="…" />
     <img src="…-1600.webp" srcset="…" width="1600" height="1200" loading="lazy" decoding="async" />
   </picture>
   ```

4. 幅 400px 未満の画像・SVG・アニメ GIF は変換しない（アイコン、カードの
   サムネイル）。判定は実寸で行うので、セレクタやクラスを増やさない
5. 元ファイルは `dist` に置かない。変種だけ写す

`sizes` を付けるので、カード内のサムネイルはブラウザが小さい変種を選ぶ。
`picture { display: contents }` を reset に足して、レイアウトは今のままにする。

### 依存

- AVIF/WebP の resize と符号化に `sharp`
- JXL は `cjxl` を呼ぶ（ビルド環境に無いときは JXL を出さずに続ける）
- キャッシュ: `.cache/media/variants/<sha>-<w>.<ext>`。元が内容 hash なので不変

### 注意

- ホットリンクしている外部画像は対象外（「読めるホストはそのまま」を維持）
- `public/images/` は今空。変種生成の対象外なので、content 内の画像を使う
- 縦長スクショは 1600 幅だと高さ 10961 になる。1600×10961 の WebP は 832KB で、
  元の 5.6MB からは小さいが、単体では重い。高さ上限を設けるか要検討

## 4. アイコン（差し替え済み）

- `favicon.svg`: 透過背景に青丸

  ```svg
  <circle cx="16" cy="16" r="15" fill="#1463E4" />
  ```

- `apple-touch-icon.png`: 銀地（`#E4E4E4`）に青丸 70%（180×180、不透明）
  - iOS は透過を黒で埋めて角を丸く切るので、透過のままだと黒い四角になる
- 色は `#1463E4`。`theme-color` と Discord の accent と同じ

`--co-blue` というトークンは無く、cobalt の青は `--co-primary`（`oklch(53% 0.2 260)`
= `#1463DC`）。`#1463E4` とは 1/255 の差で、見た目には影響しない。

### 残っている問題

```css
/* cobalt.css */
--co-primary: light-dark(oklch(53% 0.2 260), oklch(86% 0.15 0));
```

dark 側の hue 0 は赤系で、実際には `#FFA5CD`（ピンク）になる。ファイル冒頭の
「青と銀だけ」と矛盾する。`260` の打ち間違いなら `#96D1FF` になる。ここは意図を
確認したい。

## 5. 実装したもの

| 作業               | 結果                                                                 |
| ------------------ | -------------------------------------------------------------------- |
| アイコン           | 青丸に差し替え                                                       |
| OG を WebP に      | 36MB → 8MB。`/<page>/og.webp` に配置（`/og/<hash>` をやめた）        |
| media パイプライン | `dist/media` 99MB → 39MB。`<picture>` + JXL/AVIF/WebP                |
| minify             | HTML コメントと generator を削除、`cssMinify: "lightningcss"` を明示 |

`dist` 全体は 210MB → 127MB。OG はページと同じディレクトリに置くので、
ページを消せば画像も一緒に消える。URL が内容ハッシュでなくなるため、
`Cache-Control` は `max-age=3600` にして immutable を外した。

## 6. 決めたこと

1. 品質は JXL q70 / AVIF q45（sharp の quality）/ WebP q82
2. 幅は 400 / 800 / 1600 の 3 段。高さ上限は設けない（縦長スクショを小さくしない）
3. `cjxl` が無い環境では JXL を出さずに AVIF / WebP で続ける
4. dark の `--co-primary` は意図的にピンク
