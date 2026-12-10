## Development

- モダンなCSS / HTML機能の活用を行う
  - Newly Availableな機能も積極的に使う
- CSSにおいてはセマンティックなセレクタを重視する
  - ネストを積極的に活用する
    - もちろん一緒なら全部ネストする必要はない、意味単位で
    - ネストしたほうがセレクタの設計がしやすい（articleでも.proseでも本文組版が適用できる、とかね）
  - 属性を安易に追加することも好まず、これは明確な設計判断とする
    - 独自属性なら別にclassと変わらないからね
- 安易に「後方互換性」と言うな
  - 俺しか使ってないのに誰のための後方互換性なんだ？誰のための抽象化なんだ？考えろ
    - 試行錯誤してる段階で言われると迷惑　溜める必要のない負債を溜めんな
  - 俺がやりたがってるならそれは否定しないでほしいけど、、、
- あなたによるコメントはやめてください
  - 冗長でも、コメント無しでわかりやすいコードを重視します！
- .csn, .md, .mdxで、必要なく分割/別ルートな実装を行うのはやめてください。
  - どれでもセマンティックで美しいHTMLが吐けることが望ましく
  - 特に「.mdのみで.mdx非対応」が多すぎます。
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
