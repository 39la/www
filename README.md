# www

Astro 7 製の静的サイトエンジン。Markdown / MDX と Cosense 記法（`.csn`）を同じ「ページ」として扱う。`slug` を 1 行書いた `.ln` を置くと、そのページへの誘導ページになる。

**このリポジトリはコンテンツを持たない。** 任意のドキュメント repo / ディレクトリを `content.sources` に指定して使う。CI/CD もこのリポジトリではなく、コンテンツ側の repo が持つ想定。

設定は **`site.config.json` 1 つ**に集約する。`content.cosenseProject` に Cosense のプロジェクト名を入れると、`[user.icon]` のアイコンをそのプロジェクトから取る。

## 構成

```text
packages/
  www/                 サイト本体（Astro app / pages / styles / content loader）
  astro-visibility/    可視性ポリシーと本文マーカー
  astro-cosense/       Cosense の AST・要約・描画
  astro-pagegraph/     ページグラフの構築
```

部品の依存方向と使い方は [packages/README.md](packages/README.md) を参照。

## Quick start

```bash
bun install
cp packages/app/site.config.example.json packages/app/site.config.json
# site.config.json の content.sources[].dir を自分のドキュメントに書き換える
bun run dev
```

`site.config.json` は git 管理外（ローカル設定）。`packages/app` 直下に置く。repo の外に置きたい場合だけ `WWW_CONFIG` でパスを指定する。

```bash
WWW_CONFIG=/path/to/site.config.json bun run build
```

### クライアント JS

ホバープレビューや目次の追従など、JS が要る機能は `client` でまとめて切れる。省略時は全部有効。

```jsonc
"client": {
  "enabled": true,      // false で JS を一切出さない
  "linkPreview": true,
  "tocScrollSpy": true,
  "embedResize": true,
  "pageList": true,     // オフなら検索フォームも出さない
  "imageFallback": true
}
```

無効にした機能は、ビルド時にスクリプト自体が生成されない。設定は起動時に読むので、変更後は dev サーバを再起動する。

### Development

```bash
bun run dev
bun run build
bun run preview
```

バックグラウンドで動かす場合:

```bash
bun run dev:background
bun run dev:status
bun run dev:logs
bun run dev:stop
```
