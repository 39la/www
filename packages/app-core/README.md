# @saqula/app-core

ページの読み込み・索引・関連グラフ・メタデータ・フィードなどの出力。

## サイト設定の注入

```ts
import { loadPages, type SiteConfig } from "@saqula/app-core";

const config: SiteConfig = {
  site: { url: "https://example.com", name: "Example", locale: "en" },
  content: { sources: [{ name: "notes", dir: "content" }] },
};
const { pages, siteLocale } = await loadPages(root, { config });
```

`loadPages(root, { config })` は `site.config.json` を読まずに済む。`site.locale` はフィードの言語と OG の locale に使われ、`site.ogImage` は既定の OG 画像パスを上書きする（既定 `/og.webp`）。`media` を渡すと画像取り込みのインスタンスを共有できる。

## 出力

- `resolvePageMetadata(site, input)` / `articleDescriptor` / `linkDescriptor` / `notFoundDescriptor` / `indexDescriptor`
- `articleDescriptor` の `slashSection`（既定 `"slashpages"`、`null` で無効）と `copy` で説明文を差し替えられる
- `renderFeeds` / `renderSitemap` / `renderRobots` / `renderLlms` / `renderLlmsFull` / `linkPreviews` / `securityTxt` / `oembedPath`
- `isReservedOutputPath(path, additional?)` で追加の予約ルートを指定できる

## 純粋な部品

- `PageCatalog` / `catalogPageOf` / `describePage` はページ解決の索引
- `buildPageGraph` はページ情報から有向グラフを組む汎用関数（`PageGraphInput<T>`）
- `createCatalog` / `buildRelatedGraph` / `relatedFor` / `resolveLinkPage` は `Page` 向けのヘルパー
- `createContentImageIndex` / `createLocalizeImage` は `Media` を受け取る
