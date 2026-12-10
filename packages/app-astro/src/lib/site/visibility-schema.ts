import { z } from "astro/zod";
import { VISIBILITY_LINKS, VISIBILITY_MEDIA } from "@saqula/visibility";

/**
 * Astro 側の可視性スキーマ。
 *
 * `astro/zod` に依存する。`src/lib/site/config.ts`（site.config.json）と
 * `src/content.config.ts`（frontmatter）の両方から使い、設定ファイルと
 * frontmatter で同じキー・同じ enum を使うことを保証する。
 */

const visibilityLinksSchema = z.enum(VISIBILITY_LINKS);

const visibilityMediaSchema = z.enum(VISIBILITY_MEDIA);

/** ページ単位の可視性。すべて省略可（省略したキーは下位の設定を継承する）。 */
export const visibilityInputSchema = z
  .object({
    build: z.boolean().optional(),
    index: z.boolean().optional(),
    noindex: z.boolean().optional(),
    links: visibilityLinksSchema.optional(),
    media: visibilityMediaSchema.optional(),
  })
  .strict();

/** 本文マーカー（区間）の可視性。ページのフラグとは意味が違うので分ける。 */
const fragmentPolicySchema = z
  .object({
    render: z.boolean().optional(),
    media: visibilityMediaSchema.optional(),
  })
  .strict();

const GLOB_CHARS = /[*?[\]{}()!+@|\\]/;

/** パスとして安全か（source の外に出ないか）をざっくり見る。 */
function isSafeRelativePath(value: string): boolean {
  if (value.startsWith("/")) return false;
  return !value.split("/").some((segment) => segment === "..");
}

/** site.config.json のディレクトリ / ファイル単位ルール。 */
const visibilityRuleSchema = z
  .object({
    /** ルールを適用する source 名。省略時は全 source。 */
    source: z.string().trim().min(1).optional(),
    /** source ルートからのディレクトリ。サブツリー全体に適用する。 */
    dir: z.string().trim().min(1).optional(),
    /** source ルートからの gitignore 形式のパターン。 */
    match: z.string().trim().min(1).optional(),
    /** `presets` の名前。 */
    preset: z.string().trim().min(1).optional(),
    /** preset に重ねる直接指定。 */
    visibility: visibilityInputSchema.optional(),
    /** ページ frontmatter からの上書きを禁止する。設定ルール同士は順序で決める。 */
    locked: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const selectors = Number(value.dir !== undefined) + Number(value.match !== undefined);
    if (selectors !== 1) {
      ctx.addIssue({
        code: "custom",
        path: ["dir"],
        message: "dir か match のどちらか一方だけ指定してください",
      });
    }

    if (!value.preset && !value.visibility) {
      ctx.addIssue({
        code: "custom",
        path: ["visibility"],
        message: "preset か visibility のどちらかが必要です",
      });
    }

    if (value.dir !== undefined) {
      if (GLOB_CHARS.test(value.dir)) {
        ctx.addIssue({
          code: "custom",
          path: ["dir"],
          message: "dir に glob は使えません。glob は match に書いてください",
        });
      }
      if (!isSafeRelativePath(value.dir)) {
        ctx.addIssue({
          code: "custom",
          path: ["dir"],
          message: "dir は source 内の相対パスにしてください",
        });
      }
    }

    if (value.match !== undefined) {
      if (value.match.startsWith("!") || value.match.startsWith("#")) {
        ctx.addIssue({
          code: "custom",
          path: ["match"],
          message: "match に否定パターンやコメントは使えません",
        });
      }
      if (!isSafeRelativePath(value.match)) {
        ctx.addIssue({
          code: "custom",
          path: ["match"],
          message: "match は source 内の相対パスにしてください",
        });
      }
    }
  });

export const visibilityConfigSchema = z
  .object({
    /** 全ページの初期値。 */
    default: visibilityInputSchema.optional(),
    /** 名前付きの可視性セット。 */
    presets: z.record(z.string(), visibilityInputSchema).optional(),
    /** パス単位のルール。上から順に評価し、後勝ち。 */
    rules: z.array(visibilityRuleSchema).optional(),
    /** 本文中のマーカー名と、その区間のポリシー。 */
    markers: z.record(z.string(), fragmentPolicySchema).optional(),
  })
  .strict();
