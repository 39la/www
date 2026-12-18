## Development

- モダンなCSS / HTML機能の活用を行う
  - Newly Availableな機能も積極的に使う
- セマンティックHTML + CSSの高度なセレクタを重視する
  - CSSのネストを積極的に活用する
    - ネストしたほうがセレクタの設計がしやすい
  - 属性を安易に追加することも好まず、これは明確な設計判断とする（独自属性とclassに本質的な違いはないため）
- 安易に「後方互換性」に拘らない
  - 俺しか使ってないのに誰のための後方互換性なのか誰のための抽象化なのか考えるべき
    - 溜める必要のない負債を溜めてはいけない
- あなたによるコメントはやめてください。冗長でも、コメント無しでわかりやすいコードを重視します
- .csn, .md, .mdxで、必要なく分割/別ルートな実装を行うのはやめてください
- vp（vite+）使ってね

Use Bun for all commands.

When starting the dev server, use background mode:

```bash
bun run dev:background
```

Manage the background server with `bun run dev:stop`, `bun run dev:status`, and `bun run dev:logs`.

## Documentation

Full documentation: https://ox-content.dev/ and https://vite.dev/

Consult these guides before working on related tasks:

- [Getting started with ox-content](https://ox-content.dev/getting-started)
- [Custom host lifecycle](https://ox-content.dev/built-in/custom-host)
- [Markdown and MDX](https://ox-content.dev/built-in/markdown)
- [Vite guide](https://vite.dev/guide/)
- [Vite plugin API](https://vite.dev/guide/api-plugin)
