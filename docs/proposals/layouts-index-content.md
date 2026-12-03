# Layouts の再設計 — Index / Content の本体を layouts に寄せる

対象: `packages/app`

> この提案は [layouts-design.md](layouts-design.md) の Layout 構成部分を置き換える。
> 「Layout はデータを取らない」「view model を作らない」という判断は引き継ぐ。

> 実装状況: `IndexLayout` / `ContentLayout` / `LinkLayout` と CSS の移動、`PageDescriptor.kind` / `.page` の削除まで実装済み。

---

## 0. 結論

`src/layouts/` に、役割の違う4つのレイアウトを置く。

| ファイル              | 所有するもの                                                   | ページ種別   |
| --------------------- | -------------------------------------------------------------- | ------------ |
| `Layout.astro`        | `html` / `head` / `body`、Topbar、Footer、スキップリンク       | 全ページ     |
| `IndexLayout.astro`   | `main.index`、並び順ナビ、検索ステータス、カード一覧           | 一覧ページ   |
| `ContentLayout.astro` | `main.content`、`article`、h1 のフォールバック、関連、ページ脇 | Content Page |
| `LinkLayout.astro`    | `main.link`、`.ln` の見出しと移動先                            | Link Page    |

ページ側は「データを取る」「descriptor を作る」「どのレイアウトを使うか決める」だけにする。
`<main>` や `<article>` の骨格はページに書かない。

具体的には:

1. `components/PageIndex.astro` を `layouts/IndexLayout.astro` に移して削除する。
2. `layouts/PageLayout.astro` を `layouts/ContentLayout.astro` に改名し、404 でも使えるように props を任意にする。
3. `components/LinkView.astro` の `<main>` を `layouts/LinkLayout.astro` に移す。
4. `PageView` / `LinkView` はデータ取得と本文レンダリングのオーケストレーターとして残す。Layout は fetch しない。
5. `PageDescriptor.kind` と `PageDescriptor.page` は削除する。レイアウトがページ種別を知る必要がなくなり、どちらも現在の描画で読まれていない。

## 1. 目標構造

### 変更前

```text
pages/index.astro ─┐
pages/created.astro ├─> components/PageIndex.astro ──> layouts/Layout.astro
pages/name.astro    │        （main.index をここが持つ）
pages/random.astro ─┘

pages/[...slug].astro ──> components/PageView.astro ──> layouts/PageLayout.astro ──> layouts/Layout.astro
                     └─> components/LinkView.astro ───> layouts/Layout.astro（main を直書き）

pages/404.astro ──> layouts/Layout.astro（main を直書き）
```

### 変更後

```text
pages/index.astro ─┐
pages/created.astro ├─> layouts/IndexLayout.astro ──> layouts/Layout.astro
pages/name.astro    │
pages/random.astro ─┘

pages/[...slug].astro ──> components/PageView.astro ──> layouts/ContentLayout.astro ──> layouts/Layout.astro
                     └─> components/LinkView.astro ───> layouts/LinkLayout.astro ─────> layouts/Layout.astro

pages/404.astro ──> layouts/ContentLayout.astro ──> layouts/Layout.astro
```

`Layout` は文書シェル1枚だけ。`IndexLayout` / `ContentLayout` / `LinkLayout` は兄弟で、継承しない。
3段の「Base → Site → Article」にはしない。共通部分は `Layout` にだけ置く。

## 2. レイアウトの API

### 2.1 `Layout.astro`（文書シェル）

`descriptor` を受け取り、head と body の外側だけを描く。ページ種別の分岐は持たない。
スキップリンクだけ追加する。

```astro
---
import "../styles/index.css";
import SiteFooter from "../components/SiteFooter.astro";
import SiteHead from "../components/SiteHead.astro";
import Topbar from "../components/Topbar.astro";
import { SITE_LANGUAGE } from "../lib/site";
import { getClient } from "../lib/site/config";
import type { PageDescriptor } from "../lib/site/page-descriptor";

interface Props {
  descriptor: PageDescriptor;
}

const { descriptor } = Astro.props;
const client = getClient();
const THEME_COLOR = "#1463E4";
---

<!doctype html>
<html lang={SITE_LANGUAGE} data-palette="cobalt">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content={THEME_COLOR} />
    <SiteHead metadata={descriptor.metadata} jsonLd={descriptor.jsonLd} />
    {descriptor.discordEmbed && (
      <script
        id="discord:component-embed"
        type="application/json"
        is:inline
        set:html={JSON.stringify(descriptor.discordEmbed).replace(/</g, "\\u003c")}
      />
    )}
    {client.enabled && client.imageFallback && <script is:inline>...</script>}
  </head>
  <body>
    <a href="#main">本文へ</a>
    <Topbar />
    <slot />
    <SiteFooter />
  </body>
</html>
```

スキップリンクは CSS（`topbar.css`）にだけ存在して要素が無いので、ここで出す。
`main` の `id="main"` は各本文レイアウトが持つ。

### 2.2 `IndexLayout.astro`

`PageIndex.astro` の中身をほぼそのまま移す。ページから `pages` と `order` を受け取り、一覧の骨格を描く。

```astro
---
import Layout from "./Layout.astro";
import PageList from "../components/PageList.astro";
import type { PageEntry } from "../lib/content/pages";
import type { PageDescriptor } from "../lib/site/page-descriptor";
import { getClient } from "../lib/site/config";

const ORDERS = {
  updated: { href: "/", label: "更新順", heading: "更新順のページ一覧" },
  created: { href: "/created/", label: "作成順", heading: "作成順のページ一覧" },
  name: { href: "/name/", label: "名前順", heading: "名前順のページ一覧" },
  random: { href: "/random/", label: "ランダム順", heading: "ランダム順のページ一覧" },
} as const;

type IndexOrder = keyof typeof ORDERS;

interface Props {
  descriptor: PageDescriptor;
  pages: PageEntry[];
  order: IndexOrder;
}

const { descriptor, pages, order } = Astro.props;
const client = getClient();
---

<Layout descriptor={descriptor}>
  <main class="index" id="main">
    <h1 class="sr-only">{ORDERS[order].heading}</h1>
    {client.enabled && client.pageList && order === "random" && <script is:inline>...</script>}
    <nav aria-label="並び順">
      <ul>
        {Object.entries(ORDERS).map(([key, item]) => (
          <li>
            <a href={item.href} aria-current={key === order ? "page" : undefined}>
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
    <p class="index-status" role="status" hidden></p>
    <PageList pages={pages} />
  </main>
</Layout>
```

`PageList` は `main.index` の直下に置く。`scripts/index.ts` が `main.index > ul` と `main.index > nav a` を読むため、間にラッパーを挟まない。

`ORDERS` はレイアウト内に閉じる。ページは `order` と descriptor だけを渡す。
並び順の URL と表示名を1箇所にしたいなら `lib/site/index-orders.ts` に切り出してもよいが、いまは消費箇所がレイアウト1つなので、ファイルを増やさない。

URL と表示名はページの descriptor とレイアウトの `ORDERS` に二重で出る。これは残す。
descriptor の `title` / `description` はページ固有（トップだけサイト名とサイト説明になる）なので、レイアウトに寄せるとページ設定がレイアウトへ漏れる。4件の重複のほうが害が小さい。

### 2.3 `ContentLayout.astro`

`PageLayout.astro` を改名し、`main` のクラスを `.content` にする。
Content Page の本体（`article`、h1 のフォールバック、関連、日付・出典・目次）を所有する。

```astro
---
import Layout from "./Layout.astro";
import LinkRelations from "../components/LinkRelations.astro";
import PageDates from "../components/PageDates.astro";
import PageSources from "../components/PageSources.astro";
import TableOfContents from "../components/TableOfContents.astro";
import type { MarkdownHeading } from "astro";
import type { PageDates as PageDatesInfo } from "../lib/content/dates";
import type { RelatedLinks } from "../lib/links";
import type { PageDescriptor } from "../lib/site/page-descriptor";

interface Props {
  descriptor: PageDescriptor;
  title: string;
  titleFromBody?: boolean;
  related?: RelatedLinks;
  headings?: MarkdownHeading[];
  dates?: PageDatesInfo;
  sources?: string[];
}

const {
  descriptor,
  title,
  titleFromBody = false,
  related,
  headings = [],
  dates,
  sources = [],
} = Astro.props;

const tocHeadings = headings.filter(
  (heading) => (heading.depth === 2 || heading.depth === 3) && heading.slug !== "footnote-label",
);
const hasDates = Boolean(dates?.created || dates?.updated);
const hasSide = hasDates || sources.length > 0 || tocHeadings.length > 0;
---

<Layout descriptor={descriptor}>
  <main class="content" id="main">
    <article>
      {!titleFromBody && <h1>{title}</h1>}
      <slot />
    </article>
    {related && <LinkRelations related={related} />}
    {hasSide && (
      <div class="page-side">
        <button
          type="button"
          popovertarget="side-popover"
          aria-label={tocHeadings.length > 0 ? "目次" : "ページ情報"}
        >
          <span aria-hidden="true">🔖</span>
        </button>
        <div id="side-popover" popover>
          {dates && <PageDates dates={dates} />}
          <PageSources sources={sources} />
          {tocHeadings.length > 0 && <TableOfContents headings={tocHeadings} />}
        </div>
      </div>
    )}
  </main>
</Layout>
```

`related` / `headings` / `dates` / `sources` を任意にするのは、404 でも同じ骨格を使うため。
Content Page では `PageView` が全部渡すので、描画結果は変わらない。

`TableOfContents` は受け取った見出しをそのまま描くようにし、深さの絞り込みは `ContentLayout` に寄せる。あわせて `aria-label="index"` を `"目次"` に直す。

### 2.4 `LinkLayout.astro`

`.ln` の `<main>` をレイアウトに移す。`LinkView` は移動先を解決して props を渡すだけになる。

```astro
---
import Layout from "./Layout.astro";
import type { PageDescriptor } from "../lib/site/page-descriptor";

interface Props {
  descriptor: PageDescriptor;
  title: string;
  destination: { title: string; path: string };
}

const { descriptor, title, destination } = Astro.props;
---

<Layout descriptor={descriptor}>
  <main class="link" id="main">
    <h1>{title}</h1>
    <p>
      <a href={destination.path}>
        <span aria-hidden="true">→</span>
        {destination.title}
      </a>
    </p>
  </main>
</Layout>
```

`LinkView` はこうなる。

```astro
---
import LinkLayout from "../layouts/LinkLayout.astro";
import { pageInfo, resolveLinkTarget, type LinkPageEntry } from "../lib/content/pages";
import { linkDescriptor } from "../lib/site/page-descriptor";

interface Props {
  entry: LinkPageEntry;
}

const { entry } = Astro.props;
const target = await resolveLinkTarget(entry);
---

<LinkLayout
  descriptor={linkDescriptor(entry, target)}
  title={pageInfo(entry).title}
  destination={pageInfo(target)}
/>
```

## 3. ページの最終形

### 3.1 一覧ページ

```astro
---
import IndexLayout from "../layouts/IndexLayout.astro";
import { getListedPages, sortPagesByCreated } from "../lib/content/pages";
import { indexDescriptor } from "../lib/site/page-descriptor";

const pages = sortPagesByCreated(await getListedPages());
const descriptor = indexDescriptor({
  path: "/created/",
  title: "作成順",
  description: "ページを作った順（古い順）に並べた一覧。",
});
---

<IndexLayout descriptor={descriptor} pages={pages} order="created" />
```

`index.astro` / `name.astro` / `random.astro` も同じ形。ページに残るのはデータ取得と descriptor だけになる。

### 3.2 Content Page

```astro
---
import LinkView from "../components/LinkView.astro";
import PageView from "../components/PageView.astro";
import { getRoutablePages, isLinkPage, pageInfo, type PageEntry } from "../lib/content/pages";

interface Props {
  entry: PageEntry;
}

export async function getStaticPaths() {
  const pages = await getRoutablePages();

  return pages.map((entry) => ({ params: { slug: pageInfo(entry).routeSlug }, props: { entry } }));
}

const { entry } = Astro.props;
const link = isLinkPage(entry) ? entry : undefined;
const content = isLinkPage(entry) ? undefined : entry;
---

{link && <LinkView entry={link} />}
{content && <PageView entry={content} />}
```

`PageView` は `ContentLayout` に材料を渡す。データ取得の場所は今と同じ。

```astro
<ContentLayout
  descriptor={descriptor}
  related={related}
  headings={headings}
  title={title}
  titleFromBody={titleFromBody}
  dates={dates}
  sources={sources}
>
  {cosenseHtml && <Fragment set:html={cosenseHtml} />}
  {Content && <Content />}
</ContentLayout>
```

### 3.3 404

```astro
---
import ContentLayout from "../layouts/ContentLayout.astro";
import { notFoundDescriptor } from "../lib/site/page-descriptor";
---

<ContentLayout descriptor={notFoundDescriptor()} title="404 Not Found">
  <hr />
  <p>
    <a href="/">ページ一覧へ戻る</a>
  </p>
</ContentLayout>
```

404 専用のレイアウトは作らない。`ContentLayout` の任意 props で足りる。

## 4. 責務の境界

| 層                      | データ取得 | DOM の骨格     | 何を持つか                                           |
| ----------------------- | ---------- | -------------- | ---------------------------------------------------- |
| `pages/`                | してよい   | 書かない       | ルート、データ選択、descriptor、使うレイアウトの選択 |
| `PageView` / `LinkView` | してよい   | 本文の中身だけ | 本文レンダリング、関連・日付・出典の収集             |
| `layouts/`              | **しない** | **所有する**   | `main` / `article` / `aside` / `nav`、領域の配置     |
| その他の `components/`  | しない     | 部品の中だけ   | カード、目次、日付、出典、関連ページ                 |

守る線は1本だけ。

- **レイアウト自身はコンテンツを取得しない。** `getPages` / `pageDates` / `getRelatedLinks` を呼ばない。`pageInfo` も呼ばない。型だけを受け取る。

`IndexLayout` が `PageEntry[]` を受け取って `PageList` に渡すのは、取得ではなく描画なので許容する。
`PageList` / `PageCard` / `LinkRelations` が内部で `pageInfo` を読むのは、既存どおり許容する（レイアウトはそれを呼ばない）。
`IndexLayout` が `getClient()` を読むのも、ビルド時の設定読み取りであって fetch ではない（`Topbar` と同じ）。

## 5. CSS の所有

レイアウトを移したら、CSS も同じ単位に揃える。見た目は変えない。

| 現在                                          | 移動先                             | 内容                                        |
| --------------------------------------------- | ---------------------------------- | ------------------------------------------- |
| `layout/shell.css` の `.index` / `.page-main` | `layout/index.css` / `content.css` | `flex: 1`、`padding-block`、content の grid |
| `layout/shell.css` の `.page-main` の grid    | `layout/content.css`               | article / 関連 / page-side の配置           |
| `components/cards.css` の `main.index`        | `layout/index.css`                 | 一覧のナビ、ステータス、カードの寸法        |
| `components/toc.css` の `.page-side`          | `layout/content.css`               | 目次タブと popover の配置                   |
| `page/link.css`                               | `layout/link.css`                  | `main.link` の中央寄せ                      |
| `layout/frame.css` の `main.link-page`        | `layout/frame.css`                 | 幅だけは frame に残す                       |

結果:

```text
styles/
  layout/
    frame.css      # 外枠の幅・中央寄せだけ
    shell.css      # body の flex、body > main の共通余白
    topbar.css
    footer.css
    index.css      # main.index
    content.css    # main.content
    link.css       # main.link
  components/
    cards.css      # カードの見た目だけ
    toc.css        # nav.toc の見た目だけ
```

セレクタは `.page-main` → `main.content`、`.link-page` → `main.link` に揃える。
`main.index` はそのまま。`html:has(main.index)` と `scripts/index.ts` の `main.index` もそのまま動く。

`styles/index.css` の import に `layout/index.css` / `layout/content.css` / `layout/link.css` を足し、`page/link.css` を消す。
`docs/README.md` の `page/link.css` の例も `layout/link.css` に合わせる。

## 6. `PageDescriptor` の整理

いまの descriptor は、Layout がページ種別を知るために `kind` を持ち、`data-*` 用に `page` を持っている。
レイアウトを分けるとどちらも不要になる。

```ts
export interface PageDescriptor {
  metadata: PageMetadata;
  jsonLd?: Record<string, unknown>;
  discordEmbed?: Record<string, unknown>;
}
```

- `kind` はどのコードからも読まれていない。レイアウトの選択は `pages/` が行うので、Layout に種別を渡す必要がない。
- `page`（`slug` / `format` / `source`）も描画で読まれていない。`data-*` は CSS / JS のどちらからも参照されていない。
- 将来 `data-format` などが必要になったら、そのとき使うレイアウトに明示的な props として渡す。descriptor に潜在的なフィールドを残さない。

これで `articleDescriptor` / `linkDescriptor` / `indexDescriptor` / `notFoundDescriptor` から `kind` と `page` の組み立てが消える。

## 7. 移行手順

1. `layouts/IndexLayout.astro` を追加し、`pages/index.astro` / `created.astro` / `name.astro` / `random.astro` を差し替える。`components/PageIndex.astro` を削除する。
2. `layouts/PageLayout.astro` を `layouts/ContentLayout.astro` に改名する。props を任意にし、`main` のクラスを `.content` にする。`PageView` と `404.astro` を更新する。
3. `layouts/LinkLayout.astro` を追加し、`LinkView` を更新する。
4. CSS を `layout/index.css` / `content.css` / `link.css` に移し、セレクタを rename する。`styles/index.css` と `docs/README.md` を更新する。
5. `PageDescriptor` から `kind` / `page` を削除する。
6. `bun run check:astro` / `bun run build` を通し、下のページを目視する。

各ステップは独立してコミットできる。1〜3 は HTML の骨格だけ、4 は CSS の移動だけ、5 は型の整理だけ。

## 8. 検証

見るページ:

| URL                     | 確認すること                                                           |
| ----------------------- | ---------------------------------------------------------------------- |
| `/`                     | 並び順ナビ、検索、カード、oEmbed / Discord Embed                       |
| `/created/`             | canonical、title、`aria-current`                                       |
| `/name/`                | 同上                                                                   |
| `/random/`              | `noindex`、JS 有効時に並べ替えまで一覧が隠れる                         |
| Content Page            | h1 のフォールバック、目次、日付、出典、関連ページ、sticky な page-side |
| 関連の無い Content Page | 空の grid 行が残らない                                                 |
| `.ln` ページ            | `main.link` の中央寄せ、`noindex`                                      |
| `/404.html`             | `main.content > article`、page-side が無い                             |
| 印刷                    | header / footer / aside / page-side が消え、article が1カラム          |

コマンド:

```bash
bun run check:astro
bun run build
```

## 9. やらないこと

- 単一の `PageLayout` に `kind` 分岐を足すこと。Index と Content は共有部分が少なく、分岐だけが増える。
- レイアウトにデータ取得を戻すこと。
- `lib/view` や descriptor の判別可能 union を作ること。いまの descriptor は `metadata` / `jsonLd` / `discordEmbed` だけで足りる。
- named slot を今足すこと。一覧の前後に何かを足したくなったら、そのとき `IndexLayout` に slot を追加する。
- 404 専用レイアウト。`ContentLayout` の任意 props で足りる。
- 3段のレイアウト継承。`Layout` + 兄弟の本文レイアウトで止める。

## 10. 代替案

**IndexLayout が `pages` を受け取らず、slot にする。**

```astro
<IndexLayout descriptor={descriptor} order="created">
  <PageList pages={pages} />
</IndexLayout>
```

ページに `PageList` の import が戻るだけで、レイアウトの所有は変わらない。
今回はページを薄くするため、`pages` を props で受ける形を採る。

**LinkLayout を作らず、`LinkView` に `<main>` を残す。**

`.ln` は1ページ種別なので、`<main>` がコンポーネントに残っても大きな害はない。
ただし「本文の `<main>` は layouts にだけ置く」という線を引きたいなら、`LinkLayout` を作る。

**CSS を `page/` に残す。**

`docs/README.md` の「文脈の差し替えは page/」という規約を優先するなら、`page/index.css` / `page/content.css` / `page/link.css` でもよい。
Astro の `layouts/` と CSS の場所を揃えたいなら `layout/` に寄せる。今回は後者を採る。

## 参考

- [Layouts | Astro Docs](https://docs.astro.build/en/basics/layouts/)
- [Components | Astro Docs](https://docs.astro.build/en/basics/astro-components/)
- [Astro.slots | Astro Docs](https://docs.astro.build/en/reference/astro-syntax/#astroslots)
- [Layouts / Components の境界と API 設計](layouts-design.md)
