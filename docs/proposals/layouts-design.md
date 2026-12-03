# Layouts / Components の境界と API 設計

ゼロベースで「レイアウトとは何か」「コンポーネントと何をやり取りするか」を考え直すためのメモ。
一次情報を調べたうえで、このリポジトリ（`packages/app`）の現状に当てはめた提案をまとめる。

> 改訂: Index / Content の本文レイアウトを `layouts/` に寄せる案は [layouts-index-content.md](layouts-index-content.md) を参照。
> 本文中の「レイヤード Layout はしない」は、`IndexLayout` / `ContentLayout` / `LinkLayout` の兄弟レイアウトに限って覆す。

> 実装状況: 本文レイアウトの分割は [layouts-index-content.md](layouts-index-content.md) の改訂を実装済み。`PageView` が descriptor / related を集め、`ContentLayout` は描画だけ。`PageDescriptor.kind` / `.page` は削除した。

---

## 0. 結論（ライト版）

union も `lib/view` も作らない。**いまある型（`PageEntry` / `pageInfo` / `PageDescriptor` / `RelatedLinks`）をそのまま使う**。

やることは2つだけ:

1. **Layout からデータ取得を外す**。`PageLayout` の `getRelatedLinks` と `articleDescriptor` を `PageView`（記事のオーケストレーター）へ移し、`PageLayout` は props を描くだけにする。
2. **`data-*` の正本を descriptor に寄せる**。`PageLayout` と `PageView` に散っている `data-format` / `data-source` / `data-slug` を `descriptor.page` から1回だけ出す。

コンポーネントが `PageEntry` を受け取って `pageInfo` を呼ぶのは、このアプリでは許容する。view model に写すと同じ情報を二重に持つだけで、利用者が1つしかない今は割に合わない。

## 1. 調査メモ（一次情報）

### Astro の Layout

Astro 公式ドキュメントの要点:

- レイアウトは**普通の Astro コンポーネント**。「特別な API」はなく、props も slots も使える。
- 典型は「ページシェル（`<html>` / `<head>` / `<body>`）+ `<slot />`」。
- `interface Props` で型を付けられる。ネストしたレイアウトも可能で、props をバケツリレーできる。
- Markdown の `layout:` は `src/pages` 配下の Markdown だけの特殊機能で、content collections では使われない。

> "there is nothing special about a layout component!" — [Layouts | Docs](https://docs.astro.build/en/basics/layouts/)

ここから言えること: **レイアウトとコンポーネントの境界はランタイムには存在しない**。境界は「import の向き」と「型の契約」で自分たちが決めるしかない。

### Astro の Component / Slot

- props は `Astro.props`。`interface Props` で型付け。デフォルト値は分割代入。
- slot は子要素の挿入点。**default slot** と **named slot** がある。
- named slot は「コンポーネントの直接の子」に `slot="name"` を付けて渡す。ネストした要素越しには渡せない。
- slot の fallback は「slot 要素自体が渡されなかったとき」だけ。空 slot が渡されると fallback は出ない。
- slot は別コンポーネントへ転送できる（`<slot name="head" slot="head" />`）。
- Astro コンポーネントはクライアントで実行されない。データ取得はビルド時（SSR ならリクエスト時）。

> [Components | Docs](https://docs.astro.build/en/basics/astro-components/) / [Astro.slots](https://docs.astro.build/en/reference/astro-syntax/#astroslots)

### テスト

Astro の Container API で、コンポーネントを props / slots 付きで単体レンダリングできる。レイアウトやコンポーネントの契約テストに使える。

> [Container API (experimental)](https://docs.astro.build/en/reference/container-reference/)

### データ取得

Astro ではコンポーネント内でも `fetch()` やトップレベル await ができる（ビルド時に実行）。取得したデータは props として子に渡すのが基本。

> [Data fetching | Docs](https://docs.astro.build/en/guides/data-fetching/)

ここから言えること: **Layout がデータを取ることも技術的には可能**。ただし「Layout が何に依存しているか」が props から読めなくなるので、静的サイトでは Route に寄せた方がテストしやすい。

### 型

バリエーションは判別可能 union（`kind` などのリテラルで narrowing）で表すと、不正な組み合わせを型で排除できる。

> [TypeScript: Narrowing / Discriminated unions](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#discriminated-unions)

### 他エコシステムとの違い

React の「props / children / context」は Astro にそのまま持ち込めない。Astro では **children 相当が slot**、context 相当は基本的に使わず、サーバー側で props を渡す。クライアント状態が必要なときだけ island とストアを使う。

> [Passing Props to a Component | React](https://react.dev/learn/passing-props-to-a-component)

---

## 2. 現状分析

### ファイルと責務

| ファイル                           | 行数 | props / 入力         | データ取得                             | 内容モデルへの依存                |
| ---------------------------------- | ---: | -------------------- | -------------------------------------- | --------------------------------- |
| `layouts/Layout.astro`             |   42 | `descriptor`         | なし                                   | 間接（descriptor 経由）           |
| `layouts/PageLayout.astro`         |   38 | `entry`, `headings`  | `articleDescriptor`, `getRelatedLinks` | **強い**                          |
| `components/PageView.astro`        |   52 | `entry`              | `getPages`, `render`                   | **強い**                          |
| `components/PageList.astro`        |   44 | `pages: PageEntry[]` | なし                                   | **強い**（導出は pageInfo）       |
| `components/LinkRelations.astro`   |   78 | `related`            | なし                                   | **中**（pageInfo で表示値を作る） |
| `components/TableOfContents.astro` |   73 | `headings`           | なし                                   | 弱（Heading 型）                  |
| `components/PageMeta.astro`        |   38 | `metadata`           | なし                                   | 弱（PageMetadata）                |
| `components/SiteHead.astro`        |   41 | `metadata`, `jsonLd` | なし                                   | 弱                                |
| `components/Topbar.astro`          |   13 | なし                 | なし                                   | なし                              |
| `components/SiteFooter.astro`      |   10 | なし                 | なし                                   | なし                              |
| `components/SearchForm.astro`      |   24 | なし                 | なし                                   | なし                              |
| `components/PalettePicker.astro`   |   50 | なし                 | なし                                   | なし                              |
| `components/ThemeInit.astro`       |   16 | なし                 | なし                                   | なし                              |

### 境界の状態

| #   | 状態                                                                                            | 判断                                                                                 |
| --- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | **PageLayout がデータを取っている**（`articleDescriptor` / `getRelatedLinks`）                  | **直す**。Layout は描くだけにする                                                    |
| 2   | **PageView がスマート**（全ページ取得、`PageLayout` を import）                                 | **許容**。記事ページのオーケストレーターと割り切る。名前を変えるなら `ArticlePage`   |
| 3   | **コンポーネントが `PageEntry` を受けて `pageInfo` を呼ぶ**（`PageList` / `LinkRelations`）     | **許容**。モデルが1つしかないアプリでは、view model に写すと同じ情報の二重管理になる |
| 4   | **slot が default だけ**                                                                        | **今は許容**。領域を差し替えたくなったら named slot を足す                           |
| 5   | **`data-format` / `data-source` / `data-slug` が複数箇所**                                      | **直す**。`descriptor.page` を正本にする                                             |
| 6   | **スクリプトの所有が曖昧**（link preview は Layout、一覧フィルタは page、配色はコンポーネント） | **保留**。DOM の所有者とスクリプトを揃えるのは別タスク                               |

### 良い点

- `Layout` は descriptor 1個で、文書シェルに集中できている。
- `PageMeta` / `SiteHead` / `TableOfContents` はすでに view model を受け取る形になっている。
- `pageInfo` に派生値が集約されているので、コンポーネントは `entry` からそのまま描ける。

---

## 3. ライトな責務モデル

```text
pages/route
  データ取得と構成。entry を選び、PageView に渡す。

PageView（記事のオーケストレーター）
  descriptor / headings / related を集め、本文を描く。
  PageLayout に「描くための材料」を渡す。

PageLayout（presentational）
  descriptor / related / headings を配置するだけ。fetch しない。

Layout（document shell）
  html / head / body / ランドマーク / Topbar / Footer。
```

import のルール:

| 層                               | データ取得 | content / links の import  |
| -------------------------------- | ---------- | -------------------------- |
| `pages/`                         | してよい   | してよい                   |
| `PageView`（オーケストレーター） | してよい   | してよい                   |
| `PageLayout` / `Layout`          | **しない** | 型だけ                     |
| その他の `components/`           | しない     | 型だけ（`PageEntry` は可） |

「Layout は fetch しない」だけを線にする。コンポーネントが `PageEntry` を受けて `pageInfo` を呼ぶのは、モデルが1つしかないアプリでは素直なので許容する。

## 4. 具体的な変更

### 4.1 PageView が材料を集める

```astro
---
// components/PageView.astro
const descriptor = await articleDescriptor(entry);
const related = await getRelatedLinks(entry);
// ...本文の render（Cosense / Markdown）
---

<PageLayout descriptor={descriptor} related={related} headings={headings}>
  {cosenseHtml && <Fragment set:html={cosenseHtml} />}
  {Content && <Content />}
</PageLayout>
```

### 4.2 PageLayout は描くだけ

```astro
---
// layouts/PageLayout.astro
import type { PageDescriptor } from "../lib/site/page-descriptor";
import type { RelatedLinks } from "../lib/links";

interface Props {
  descriptor: PageDescriptor;
  related: RelatedLinks;
  headings: Heading[];
}

const { descriptor, related, headings } = Astro.props;
const tocHeadings = headings.filter(
  (heading) => (heading.depth === 2 || heading.depth === 3) && heading.slug !== "footnote-label",
);
---

<Layout descriptor={descriptor}>
  <main class="page-main" id="main" data-toc={tocHeadings.length > 0 ? "true" : undefined}>
    <div>
      <article
        data-format={descriptor.page?.format}
        data-source={descriptor.page?.source}
        data-slug={descriptor.page?.slug}
      >
        <slot />
      </article>
      <LinkRelations related={related} />
    </div>
    <TableOfContents headings={tocHeadings} label="目次" />
  </main>
</Layout>
```

- `PageLayout` から `entry` が消え、`PageEntry` / `getRelatedLinks` / `articleDescriptor` の import も消える。
- 目次の絞り込みは表示の都合なので Layout に残してよい（純粋な計算）。

### 4.3 data 属性の正本

`descriptor.page` を唯一の正本にし、`PageLayout` はそこから `data-format` / `data-source` / `data-slug` を出す。`PageView` 側では出さない。

カード（`PageList`）の `data-*` はカード自身の検索用なので別物として残す。

## 5. やらないこと

- `PageDescriptor` の union 化（`article` / `index` / `error`）。3種類のために分岐と型を増やす割に、いまの descriptor は十分小さい。
- `lib/view` の追加と `PageCard` / `HeadModel` / `ArticleMeta` への写像。`pageInfo` がすでに導出を集約していて、二重に持つだけになる。
- 汎用 `<Page>` + compound slots。利用者が1つしかない。
- レイヤード Layout（Base → Site → Article）。クロームが増えたら考える。
- `PageLayout` の改名。必要になったらやる。

## 6. なぜこの線引きか

- **Astro の Layout は普通のコンポーネント**なので、境界は型やランタイムではなく import の向きでしか守れない。だから「Layout はデータを取らない」という1本の線に絞る。
- **単一消費者**のアプリで view model を挟むと、`PageEntry → PageCard → 表示` の写像が増え、変更時に2箇所直すことになる。
- **`pageInfo` がすでにキャッシュ付きの導出**を持っている。コンポーネントが `pageInfo` を読むのは、実質的に view model を読むのと同じ。
- union は「不正な状態を消す」ために効くが、いまの descriptor は `kind` ごとの差分が小さく、optional で足りている。差分が大きくなったら union にする。

## 7. 移行手順

1. `PageView` で `articleDescriptor` と `getRelatedLinks` を呼び、`PageLayout` に渡す。
2. `PageLayout` の props を `descriptor` / `related` / `headings` に変え、fetch と `entry` を消す。
3. `data-*` を `descriptor.page` からのみ出す。
4. `bun run check:astro` / `bun run build` で HTML の head・data 属性・目次・関連ページを確認。

## 8. 将来の分岐点

次のどれかが起きたら、今回見送った抽象を再検討する。

- 2つ目のサイト／テーマで同じ Layout を使う。
- コンポーネント単体のテスト（Container API）を書き始める。
- `PageDescriptor` の `kind` ごとの差分が増える（index に独自フィールドが必要になる、など）。
- 記事以外のページ種別が増えて、`PageLayout` の optional が増え続ける。

## 参考

- [Layouts | Astro Docs](https://docs.astro.build/en/basics/layouts/)
- [Components | Astro Docs](https://docs.astro.build/en/basics/astro-components/)
- [Astro.slots | Astro Docs](https://docs.astro.build/en/reference/astro-syntax/#astroslots)
- [Container API | Astro Docs](https://docs.astro.build/en/reference/container-reference/)
- [Data fetching | Astro Docs](https://docs.astro.build/en/guides/data-fetching/)
- [TypeScript: Discriminated unions](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#discriminated-unions)
- [Passing Props to a Component | React](https://react.dev/learn/passing-props-to-a-component)
