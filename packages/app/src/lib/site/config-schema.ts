import { z } from "astro/zod";
import { CONTENT_FORMATS, type ContentFormat } from "@saqula/content/formats";
import { visibilityConfigSchema, visibilityInputSchema } from "./visibility-schema";

export type { ContentFormat } from "@saqula/content/formats";
export { CONTENT_FORMATS };

const contentFormatSchema = z.enum(CONTENT_FORMATS);

/** source の `formats` を省いたときに読む形式。 */
const DEFAULT_FORMATS: readonly ContentFormat[] = CONTENT_FORMATS;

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

export { DEFAULT_FORMATS, clientSettingsSchema };

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
