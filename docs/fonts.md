# フォント

## 役割

| 役割       | 書体                            | 使う場所                                                                                    |
| ---------- | ------------------------------- | ------------------------------------------------------------------------------------------- |
| 本文       | Shippori Mincho B1（400 / 700） | `p` / 引用 / カードの要約 / リンクカードの説明                                              |
| 見出し・UI | M PLUS 1（variable 400–700）    | `h1`–`h6` / `.text-title` / `.label` / 目次 / `th` / トップバー / 検索 / フッターの著作表示 |
| コード     | システム等幅                    | `code` / `pre` / `kbd` / 外部URL / 日付 / 件数 / フッターのリンク                           |

`base.css` は OS の書体（`--font-system-serif` / `--font-system-sans`）を既定にし、`--font-serif` / `--font-sans` はその別名にする。サイト固有の書体は `typography.css` がトークンを上書きして差し込む。トップ（`main.index`）は `typography.css` の `html:has(main.index)` で OS の書体に戻し、Webフォントを1つも取得しない。

## パイプライン

`scripts/fonts.ts` が `dev` / `build` の前に走る。

1. **収集** — `listContentFiles()` でコンテンツを列挙し、ページごとに本文の全文字と、見出し・タイトル・表ヘッダー・callout・CSN の装飾行を集める。`src/` の UI 文言はコメントを除いてから拾う。
2. **分割** — 書体ごとの `FamilyPlan` に従い、`common` とページ単位の `buckets` に分ける。
   - Shippori: 32 buckets、df 20 以上の漢字を common
   - M PLUS 1: 8 buckets、表示面の字だけ
   - どちらも `unicode-range` でブラウザが必要なファイルだけを取る
3. **生成** — `.cache/fonts` の TTF を `subset-font` で woff2 化。ファイル名は内容ハッシュ付き。
4. **CSS** — `src/styles/fonts.generated.css` に `@font-face` を書く。`font-display: swap`。
5. **差分** — `.cache/fonts/manifest.json` に書体ごとの hash とファイル一覧を持つ。変わった書体だけ再生成する。

生成物はどちらも git 管理外。OFL の `OFL.txt` / `OFL-MPLUS1.txt` だけ `public/fonts/` に残す。

## コマンド

| コマンド              | 内容                                                   |
| --------------------- | ------------------------------------------------------ |
| `bun run fonts`       | 生成（差分があれば更新）                               |
| `bun run fonts:check` | 生成物が最新か検査。古ければ exit 1                    |
| `bun run fonts:lab`   | 比較ラボ用のサブセット生成。[font-lab.md](font-lab.md) |

`check:astro` は先に `fonts` を実行する。

## 配信

- ファイル名に内容ハッシュを付け、`public/_headers` で `/fonts/*` を `immutable` にする。
- トップはフォント 0 リクエスト。記事は共通の common + 必要な buckets だけ。
- 代表的な実測: トップ 0KB（フォントファイルのみ）/ 短い記事 300–450KB（2–5リクエスト）/ 長文 1.5MB（45リクエスト）。

## 制約

- 見出し・タイトルの抽出は Markdown / CSN の記法を正規表現で見る。リンクカードのタイトルや実行時に増える文字は common / buckets に入らないため、OS フォントにフォールバックする。
- 長文ページは多くの bucket を引く。bucket 数を減らすとリクエストは減るが、1ファイルあたりは重くなる。
- 書体を増やすときは `FAMILIES` に `FamilyPlan` を足し、ライセンスファイルを `licenses` に入れる。
- `@font-face` の形や分割の意味を変えたら `PIPELINE_VERSION` を上げる。manifest の hash が変わり、次の実行で作り直される。
