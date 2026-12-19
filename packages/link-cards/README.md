# @saqula/link-cards

外部リンクのカード・埋め込みと、URL ポリシーの判定。

```ts
import { createLinkCards, linkAttributes } from "@saqula/link-cards";

const cards = createLinkCards({ cacheDir: ".cache/links" });
const resolved = await cards.resolve(url, siteUrl);
const markup = await cards.urlBlockHast([url], siteUrl);
const html = cards.renderUrlBlockSync([url], siteUrl);
const attrs = linkAttributes(url, siteUrl);
```

- `createLinkCards` はキャッシュ・メモリ・同時数をインスタンスに閉じ込める。`enabled: false` でネットワーク取得を止め、埋め込み判定とフォールバックカードだけを使える。省略時は環境変数 `LINK_CARDS=off` で無効になる。
- `resolve` は挿入用の読み込み（埋め込み → OGP メタデータ → フォールバックの順）。`resolveSync` はメモリ上のキャッシュと同期解決できる埋め込みだけを使う。
- `renderUrlBlockSync` は HTML 文字列、`urlBlockHast` は hast のノード列を返す。外部 URL だけの段落でなければ `undefined`。
- `linkAttributes` / `isExternalUrl` / `sameUrl` / `fallbackTitle` などの URL ユーティリティは状態を持たない。
- `@saqula/link-cards/plugin` は Sätteri の mdast からリンクを抽出する。`@saqula/app-core` の関連ページ計算が使う。
