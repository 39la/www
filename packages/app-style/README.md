# @saqula/app-style

サイト共通の CSS。`@layer` の順序は読み込み側で決める。

## 入口

- `@saqula/app-style` / `@saqula/app-style/index.css`: reset から components まで
- `@saqula/app-style/base.css`: レイヤーを持たない要素の既定
- `@saqula/app-style/reset.css`
- `@saqula/app-style/patterns.css`
- `@saqula/app-style/typography.css`
- `@saqula/app-style/transitions.css`
- `@saqula/app-style/palette`: パレット一式
- `@saqula/app-style/palette/*`: 個別パレット
- `@saqula/app-style/components/*`
- `@saqula/app-style/layout/*`

## 読み込み

```css
@layer reset, base, patterns, palette, components, override;
@import "@saqula/app-style";
```

`base.css` だけを使う場合も、レイヤー順は読み込み側で宣言する。フォントの `@font-face` は含まない。
