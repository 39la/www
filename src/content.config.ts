import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { createContentLoader } from "./lib/content/loader";

/**
 * コレクション定義だけを持つ薄いファイル。
 *
 * どのディレクトリを読むかは `src/lib/config.ts` が決める。
 * `pages` は Markdown / MDX、`cosense` は `.csn` を担当し、
 * どちらも複数の source をまたいで 1 つのコレクションにまとめる。
 */

const visibility = z
  .object({
    build: z.boolean().optional(),
    index: z.boolean().optional(),
    noindex: z.boolean().optional(),
    graph: z.boolean().optional(),
    links: z.enum(["resolve", "missing", "text"]).optional(),
    feed: z.boolean().optional(),
    llms: z.boolean().optional(),
    raw: z.boolean().optional(),
  })
  .optional();

const pageFields = {
  summary: z.string().optional(),
  thumbnail: z.string().optional(),
  /** 明示指定だけ。通常は git の履歴から取る。 */
  date: z.string().optional(),
  updated: z.string().optional(),
  /** 一覧・llms で使うセクション名。loader が source 内の先頭ディレクトリから埋める。 */
  section: z.string().optional(),
  visibility,
};

const pages = defineCollection({
  loader: createContentLoader("markdown"),
  schema: z.object({
    title: z.string().optional(),
    ...pageFields,
  }),
});

const cosensePages = defineCollection({
  loader: createContentLoader("cosense"),
  schema: z.object({
    title: z.string(),
    ...pageFields,
  }),
});

export const collections = { pages, cosense: cosensePages };
