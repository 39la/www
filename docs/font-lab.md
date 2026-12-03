# フォント比較ラボ

`scripts/font-lab.ts` は、`content/lab/font-lab.mdx` の見本に出る文字だけを切り出して、比較用の woff2 と CSS を作る。本番のサイト用フォントとは別系統で、`build` からは呼ばれない。

## 源フォント

- `~/Library/Fonts` 配下のもの
- `.tmp/font-src` に展開したもの（yuru7 の各フォント、JetBrains Mono、Fira Code、IBM Plex Mono）

`.tmp/font-src` が無い場合は、各リポジトリの Releases から取って展開する。

## 実行

```bash
cd packages/app
bun run fonts:lab
```

生成物は `public/font-lab/`（git 管理外）。`font-lab.css` に `@font-face` をまとめる。

## 注意

- 源フォントのパスはマシン依存。無いフォントは警告して飛ばす。
- 見本の抽出は MDX のクラス名（`fl-code` など）に依存する。見本ページのマークアップを変えたら `collectText()` も直す。
