# 和文組版

日本語の組版は、ブラウザが勝手にやってくれるわけではない。`text-autospace` や
`text-spacing-trim` は明示しないと効かないし、`word-break: auto-phrase` は
本文に当てると行末が揃わなくなる。ここでは `base.css` で持っている方針を書く。

参考: [日本語サイトで指定しておきたいCSS 2026年版](https://qiita.com/tofu_frontend/items/6a1bb7d80a58736eef0e)

書体の役割と Web フォントの生成は [fonts.md](fonts.md) を参照。

## ルート

`html` で次を持つ。

```css
line-break: strict;
overflow-wrap: anywhere;
text-autospace: normal;
text-spacing-trim: trim-start;
```

- `text-autospace: normal` … 和欧間の八分アキ。初期値は `no-autospace` 相当なので、
  書かないと入らない。手で半角スペースを入れた箇所には追加されない。
- `text-spacing-trim: trim-start` … 約物の連続と行頭のアキを詰める。
  `font-feature-settings: "palt"` は本文には使わない（詰めすぎる）。
- `line-break: strict` … 小書きのかな・長音を行頭に送らない。
- `overflow-wrap: anywhere` … URL・長い英単語の突き抜けを防ぐ。
  `word-break: break-all` は禁則処理まで壊すので使わない。

## 切る場所

`pre` は桁、`time` は日付表記、入力欄はカーソル位置が崩れるので切る。

```css
:where(pre) {
  text-autospace: no-autospace;
  text-spacing-trim: space-all;
}

:where(time) {
  text-autospace: no-autospace;
}

:where(
  input:not([type="button" i], [type="submit" i], [type="reset" i]),
  textarea,
  [contenteditable]
) {
  text-autospace: no-autospace;
}
```

`text-spacing-trim` も `pre` では `space-all` にする。コードブロックの約物を
詰めると、表示が変わってしまう。

## 見出し

- `text-wrap: balance` … h1〜h6。最終行が1〜2文字だけになるのを避ける。
- `word-break: auto-phrase` … h1〜h6 と `th` / `td` だけ。
  `lang="ja"` が前提。本文（`p` / `li` / `dd`）には当てない。
- `text-box: trim-both text` … h1〜h3。`@supports` で囲み、非対応ブラウザでは
  何もしない。和文主体なので `cap` / `ex` / `alphabetic` ではなく `text` を使う。

本文の `p` には `text-wrap: pretty` を残している。日本語では効果が薄く、
Firefox は未対応だが、オーファン防止のプログレッシブエンハンスメントとして
置いている。

## 対応状況

| 機能                      | 挙動                                                         |
| ------------------------- | ------------------------------------------------------------ |
| `text-autospace`          | Chrome 140 / Firefox 145 / Safari 18.4。未対応は無視         |
| `text-spacing-trim`       | Chrome 123 のみ。Firefox / Safari は無視                     |
| `word-break: auto-phrase` | Chrome 119 のみ。Firefox / Safari は無視                     |
| `text-box`                | Chrome / Firefox / Safari の 2026 年以降。`@supports` で囲む |
| `text-wrap: balance`      | Widely available。そのまま使える                             |

どれも非対応ブラウザでは宣言が無視されるだけで、レイアウトは壊れない。
