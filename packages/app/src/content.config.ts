import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { createContentLoader } from "./lib/content/loader";
import { visibilityInputSchema } from "./lib/site/visibility-schema";

/**
 * コレクション定義だけを持つ薄いファイル。
 *
 * どのディレクトリを読むかは `src/lib/site/config.ts` が決める。
 * `pages` は Markdown / MDX、`cosense` は `.csn`、`links` は `.ln` を担当し、
 * どれも複数の source をまたいで 1 つのコレクションにまとめる。
 *
 * `visibility` は loader が site.config.json のルールを適用した解決済みの値。
 * frontmatter に書く部分指定は loader が受け取り、ここには来ない。
 * 本文中の区間は frontmatter ではなく `<!-- visibility:name -->` などの
 * マーカーで指定する。
 */

const pageFields = {
  /** 同期元のページ ID（Cosense の page id など）。 */
  id: z.string().optional(),
  /** URL のパス。無ければファイル名。ディレクトリは含めない。 */
  slug: z.string().optional(),
  summary: z.string().optional(),
  thumbnail: z.string().optional(),
  /** 作成日時。Cosense 由来のページは API の `created` を入れる。 */
  created: z.string().optional(),
  updated: z.string().optional(),
  /** 一覧・llms で使うセクション名。loader が source 内の先頭ディレクトリから埋める。 */
  section: z.string().optional(),
  /** loader が解決したページ可視性。 */
  visibility: visibilityInputSchema.optional(),
  sources: z.array(z.url()).optional(),
  /** 静的に抽出できない MDX の JSX リンクを補う。 */
  linkTargets: z.array(z.string()).optional(),
};

const pages = defineCollection({
  loader: createContentLoader("markdown"),
  schema: z.object({
    /** 本文に h1 が無いときのタイトル。 */
    title: z.string().optional(),
    ...pageFields,
  }),
});

const cosensePages = defineCollection({
  loader: createContentLoader("cosense"),
  schema: z.object({
    /** loader が 1 行目、無ければ frontmatter、それも無ければファイル名から埋める。 */
    title: z.string(),
    ...pageFields,
  }),
});

/**
 * `.ln`（リンクページ）のコレクション。
 *
 * ファイルは移動先の slug を 1 行だけ持つ。本文は無く、ページは
 * 「移動先を押して開く」誘導ページとして描かれる。HTTP のリダイレクトは
 * 返さない（静的配信では 200 しか返せない）。
 */
const links = defineCollection({
  loader: createContentLoader("link"),
  schema: z.object({
    /** loader が `.ln` の 1 行目から埋める。 */
    target: z.string().min(1),
    /** 表示用のタイトル。省略時はファイル名。 */
    title: z.string().optional(),
    ...pageFields,
  }),
});

export const collections = { pages, cosense: cosensePages, links };
