# www

`saqu.la` で利用しているコードベース。
現在開発中で、今後も大きな変動があると思います。

Vite + ox-content の custom host で動いています。Markdown は ox-content、MDX は MDX.js + Hono JSX、メディア・リンクカード・content読み込み・出力生成は `packages/app-core` に分離しています。

cosense 対応のため `@cosense-toolbox/parser` に依存しています。

## 開発

```sh
bun run dev
bun run build
bun run preview
```

`packages/app/site.config.json` にコンテンツのソースを設定します。`site.config.example.json` をコピーして始められます。
