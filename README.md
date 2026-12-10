# www

`saqu.la` で利用しているコードベース。
現在開発中で、今後も大きな変動があると思います。

Vite + ox-content の custom host で動いています。Markdown は ox-content、MDX は MDX.js + Hono JSX、content構文は `packages/content`、可視性は `packages/visibility`、Cosenseは `packages/cosense`、メディアは `packages/media`、OGは `packages/og`、リンクカードは `packages/link-cards`、読み込み・出力は `packages/app-core`、CSSは `packages/app-style`、ox-content/Hono側は `packages/app` に分離しています。

cosense 対応のため `@cosense-toolbox/parser` に依存しています。

## 開発

```sh
bun run dev
bun run build
bun run preview
```

`packages/app/site.config.json` にコンテンツのソースを設定します。`site.config.example.json` をコピーして始められます。
