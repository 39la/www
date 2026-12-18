import { z } from "astro/zod";
import { CONTENT_FORMATS } from "@saqula/content/formats";
import { VISIBILITY_LINKS, VISIBILITY_MEDIA } from "@saqula/visibility";

export { CONTENT_FORMATS };

const visibilityLinksSchema = z.enum(VISIBILITY_LINKS);

const visibilityMediaSchema = z.enum(VISIBILITY_MEDIA);

/** ページ単位の可視性。すべて省略可（省略したキーは下位の設定を継承する）。 */
const visibilityInputSchema = z
  .object({
    build: z.boolean().optional(),
    unlisted: z.boolean().optional(),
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

const visibilityConfigSchema = z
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

const contentFormatSchema = z.enum(CONTENT_FORMATS);

const contentSourceSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "name は必須です")
      .regex(/^[^/\\]+$/, "name に / や \\ は使えません"),
    dir: z.string().trim().min(1, "dir は必須です"),
    include: z.array(z.string().min(1)).optional(),
    ignoreFiles: z.array(z.string().min(1)).optional(),
    ignore: z.array(z.string().min(1)).optional(),
    formats: z.array(contentFormatSchema).min(1).optional(),
    visibility: visibilityInputSchema.optional(),
  })
  .strict();

export type ContentSource = z.infer<typeof contentSourceSchema>;

const securitySchema = z
  .object({
    contact: z.array(z.string().trim().min(1)).optional(),
    expires: z.string().trim().min(1).optional(),
    policy: z.string().trim().min(1).optional(),
    preferredLanguages: z.array(z.string().trim().min(1)).optional(),
    canonical: z.string().trim().min(1).optional(),
  })
  .strict();

const twitterHandleSchema = z
  .string()
  .trim()
  .regex(/^@?[A-Za-z0-9_]{1,15}$/, "Twitter の @handle を指定してください")
  .transform((value) => (value.startsWith("@") ? value : `@${value}`));

const siteSettingsSchema = z
  .object({
    url: z.string().refine(isHttpUrl, "http(s) の URL を指定してください"),
    productionBranch: z.string().trim().min(1).default("main"),
    name: z.string().trim().min(1, "name は必須です"),
    description: z.string().default(""),
    author: z.string().trim().min(1).optional(),
    me: z.array(z.string().refine(isHttpUrl, "http(s) の URL を指定してください")).optional(),
    license: z.string().refine(isHttpUrl, "http(s) の URL を指定してください").optional(),
    twitter: z
      .object({
        site: twitterHandleSchema.optional(),
        creator: twitterHandleSchema.optional(),
      })
      .strict()
      .optional(),
    security: securitySchema.optional(),
  })
  .strict();

export type SiteSettings = z.infer<typeof siteSettingsSchema>;

const duplicateModeSchema = z.enum(["error", "prefer-markdown", "prefer-cosense"]);

export type DuplicateMode = z.infer<typeof duplicateModeSchema>;

const duplicatePolicySchema = z
  .object({
    mode: duplicateModeSchema.default("error"),
  })
  .strict();

export type DuplicatePolicy = z.infer<typeof duplicatePolicySchema>;

const conflictPolicySchema = z
  .object({
    mode: z.enum(["error", "skip"]).default("skip"),
  })
  .strict();

export type ConflictPolicy = z.infer<typeof conflictPolicySchema>;

const contentSchema = z
  .object({
    sources: z.array(contentSourceSchema).min(1, "sources は1件以上必要です"),
    duplicates: duplicatePolicySchema.default({ mode: "error" }),
    conflicts: conflictPolicySchema.default({ mode: "skip" }),
    visibility: visibilityConfigSchema.optional(),
    cosenseProject: z.string().trim().min(1).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const names = new Set<string>();

    value.sources.forEach((source, index) => {
      if (names.has(source.name)) {
        ctx.addIssue({
          code: "custom",
          path: ["sources", index, "name"],
          message: `source 名が重複しています: ${source.name}`,
        });
      }
      names.add(source.name);
    });

    const presets = value.visibility?.presets ?? {};

    (value.visibility?.rules ?? []).forEach((rule, index) => {
      if (rule.source && !names.has(rule.source)) {
        ctx.addIssue({
          code: "custom",
          path: ["visibility", "rules", index, "source"],
          message: `存在しない source です: ${rule.source}`,
        });
      }

      if (rule.preset && !(rule.preset in presets)) {
        ctx.addIssue({
          code: "custom",
          path: ["visibility", "rules", index, "preset"],
          message: `存在しない preset です: ${rule.preset}`,
        });
      }
    });
  });

const clientSettingsSchema = z
  .object({
    enabled: z.boolean().default(true),
    linkPreview: z.boolean().default(true),
    tocScrollSpy: z.boolean().default(true),
    embedResize: z.boolean().default(true),
    pageList: z.boolean().default(true),
    imageFallback: z.boolean().default(true),
    imageViewer: z.boolean().default(true),
  })
  .strict();

export type ClientSettings = z.infer<typeof clientSettingsSchema>;

export const siteConfigFileSchema = z
  .object({
    site: siteSettingsSchema,
    content: contentSchema,
    client: clientSettingsSchema.optional(),
    build: z
      .object({
        outDir: z.string().trim().min(1),
      })
      .strict()
      .optional(),
  })
  .strict();

export type SiteConfigFile = z.infer<typeof siteConfigFileSchema>;

export { clientSettingsSchema };

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
