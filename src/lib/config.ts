import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "astro/zod";
import { canonicalLanguageTag } from "./language-tag";

/**
 * `site.config.json` を読み、サイト本体に渡す値を組み立てる。
 *
 * 設定ファイルは次の順で探す:
 *
 *   1. 環境変数 `WWW_CONFIG` が指す JSON（CI など、repo の外に置ける）
 *   2. repo 直下の `site.config.json`（git 管理外）
 *
 * 設定は 1 つの JSON に集約する。ここには特定のノートやディレクトリの知識を置かない。
 */

export type ContentFormat = "markdown" | "cosense";

const contentFormatSchema = z.enum(["markdown", "cosense"]);

const contentSourceSchema = z
  .object({
    /** ログ・エラー表示に使う名前。 */
    name: z
      .string()
      .trim()
      .min(1, "name は必須です")
      .regex(/^[^/\\]+$/, "name に / や \\ は使えません"),
    /** コンテンツのルート。`~` 可。JSON 内の相対パスは JSON の位置基準。 */
    dir: z.string().trim().min(1, "dir は必須です"),
    /** `dir` からの相対 glob。省略時は選んだ形式の全ファイル。 */
    include: z.array(z.string().min(1)).optional(),
    /** `dir` からの相対パスで指定する ignore ファイル（gitignore と同じ書式）。 */
    ignoreFiles: z.array(z.string().min(1)).optional(),
    /** ignore ファイルに加えて適用する gitignore 形式のパターン。 */
    ignore: z.array(z.string().min(1)).optional(),
    /** この source から読む形式。省略時は markdown と cosense の両方。 */
    formats: z.array(contentFormatSchema).min(1).optional(),
  })
  .strict();

export type ContentSource = z.infer<typeof contentSourceSchema>;

const securitySchema = z
  .object({
    /** RFC 9116 の `Contact`。`mailto:` か `https:` の URI。省略時はサイト URL。 */
    contact: z.array(z.string().trim().min(1)).optional(),
    /** `Expires`。省略時はビルドから 1 年後。 */
    expires: z.string().trim().min(1).optional(),
    /** 脆弱性の扱いを書いたページ。 */
    policy: z.string().trim().min(1).optional(),
    /** 対応できる言語。 */
    preferredLanguages: z.array(z.string().trim().min(1)).optional(),
    /** 正規の security.txt の場所（別ドメインに置く場合）。 */
    canonical: z.string().trim().min(1).optional(),
  })
  .strict();

const siteSettingsSchema = z
  .object({
    url: z.string().refine(isHttpUrl, "http(s) の URL を指定してください"),
    name: z.string().trim().min(1, "name は必須です"),
    description: z.string().default(""),
    /**
     * 使う言語の一覧。先頭が既定言語（接尾辞なしのファイル）。
     * 接尾辞として使えるのはここに並べた言語だけ。省略時は `["ja"]`。
     */
    languages: z.array(z.string().trim().min(1)).min(1).optional(),
    /** JSON-LD の author。省略時は name。 */
    author: z.string().trim().min(1).optional(),
    /** `rel="me"` に出す本人確認用の URL。 */
    me: z.array(z.string().refine(isHttpUrl, "http(s) の URL を指定してください")).optional(),
    /** `rel="license"` に出すライセンスの URL。 */
    license: z.string().refine(isHttpUrl, "http(s) の URL を指定してください").optional(),
    /** `/.well-known/security.txt` の中身。 */
    security: securitySchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>();

    (value.languages ?? ["ja"]).forEach((tag, index) => {
      const canonical = canonicalLanguageTag(tag);

      if (!canonical) {
        ctx.addIssue({
          code: "custom",
          path: ["languages", index],
          message: `言語タグとして読めません: ${tag}`,
        });
        return;
      }

      if (seen.has(canonical)) {
        ctx.addIssue({
          code: "custom",
          path: ["languages", index],
          message: `言語が重複しています: ${tag}`,
        });
      }
      seen.add(canonical);
    });
  });

export type SiteSettings = z.infer<typeof siteSettingsSchema>;

const duplicateModeSchema = z.enum(["error", "prefer-markdown", "prefer-cosense"]);

export type DuplicateMode = z.infer<typeof duplicateModeSchema>;

const duplicatePolicySchema = z
  .object({
    /**
     * 同じ URL になるページの扱い。
     * - `error`: ビルドを止める（既定）
     * - `prefer-markdown` / `prefer-cosense`: その形式を優先
     */
    mode: duplicateModeSchema.default("error"),
  })
  .strict();

export type DuplicatePolicy = z.infer<typeof duplicatePolicySchema>;

const conflictPolicySchema = z
  .object({
    /**
     * ページの URL がシステムのパス（`/robots.txt` など）や言語の
     * プレフィックスと衝突したときの扱い。
     * - `error`: ビルドを止める
     * - `skip`: そのページを出力せず警告する（既定）
     */
    mode: z.enum(["error", "skip"]).default("skip"),
  })
  .strict();

export type ConflictPolicy = z.infer<typeof conflictPolicySchema>;

const contentSchema = z
  .object({
    sources: z.array(contentSourceSchema).min(1, "sources は1件以上必要です"),
    duplicates: duplicatePolicySchema.default({ mode: "error" }),
    conflicts: conflictPolicySchema.default({ mode: "skip" }),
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
  });

const siteConfigFileSchema = z
  .object({
    site: siteSettingsSchema,
    content: contentSchema,
    build: z
      .object({
        /** 出力先。省略時は `dist`。相対パスは repo ルート基準。 */
        outDir: z.string().trim().min(1),
      })
      .strict()
      .optional(),
  })
  .strict();

export type SiteConfigFile = z.infer<typeof siteConfigFileSchema>;

const CONFIG_FILE = "site.config.json";

// Astro の prerender バンドルでは import.meta.url が出力先を指すため、
// ここでは cwd を使う。`astro build` / `astro dev` は repo ルートで実行する前提。
const projectRoot = process.cwd();

const loaded = loadConfig();

export const site: SiteSettings = loaded.data.site;

export const content: {
  sources: ContentSource[];
  duplicates: DuplicatePolicy;
  conflicts: ConflictPolicy;
} = {
  sources: normalizeSources(loaded.data.content.sources, loaded.dir),
  duplicates: loaded.data.content.duplicates,
  conflicts: loaded.data.content.conflicts,
};

/** 使う言語。先頭が既定言語。 */
export const languages = (loaded.data.site.languages ?? ["ja"]).map((tag) =>
  canonicalLanguageTag(tag)!,
);

/** 接尾辞のないファイルの言語。 */
export const defaultLanguage = languages[0]!;

/** 設定されている source が使う形式の一覧。 */
export function contentFormats(): ContentFormat[] {
  const formats = new Set<ContentFormat>();
  for (const source of content.sources) {
    for (const format of source.formats ?? ["markdown", "cosense"]) formats.add(format);
  }
  return [...formats];
}

/** `~` と相対パスを実パスに直す。 */
export function resolveContentPath(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/") || value.startsWith("~\\")) {
    return path.join(homedir(), value.slice(2));
  }
  return path.resolve(projectRoot, value);
}

/** Astro / Vite がファイルを読めるようにするディレクトリ一覧。 */
export function contentSourceDirs(): string[] {
  return [...new Set(content.sources.map((source) => resolveContentPath(source.dir)))];
}

/** ビルド出力先。 */
export const outDir = loaded.data.build?.outDir ?? "dist";

function loadConfig(): { data: SiteConfigFile; dir: string } {
  const requested = process.env.WWW_CONFIG;
  const candidates = requested
    ? [resolveContentPath(requested)]
    : [path.join(projectRoot, CONFIG_FILE)];
  const file = candidates.find((candidate) => existsSync(candidate));

  if (!file) {
    throw new Error(
      requested
        ? `WWW_CONFIG が指す設定ファイルが見つかりません: ${requested}`
        : [
            `${CONFIG_FILE} が見つかりません。`,
            `  - ${CONFIG_FILE} を repo 直下に置く`,
            `  - または WWW_CONFIG=/path/to/${CONFIG_FILE} を指定する`,
            "site.config.example.json をコピーして始められます。",
          ].join("\n"),
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`設定ファイルを読めません: ${file}`, { cause: error });
  }

  const result = siteConfigFileSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      [
        `設定ファイルの形式が正しくありません: ${file}`,
        ...result.error.issues.map((issue) => {
          const key = issue.path.length > 0 ? issue.path.join(".") : "(root)";
          return `  - ${key}: ${issue.message}`;
        }),
      ].join("\n"),
      { cause: result.error },
    );
  }

  return { data: result.data, dir: path.dirname(file) };
}

/** JSON 側の相対 `dir` は、その JSON のあるディレクトリ基準にする。 */
function normalizeSources(sources: ContentSource[], baseDir: string): ContentSource[] {
  return sources.map((source) => ({
    ...source,
    dir:
      isHomePath(source.dir) || path.isAbsolute(source.dir)
        ? source.dir
        : path.resolve(baseDir, source.dir),
  }));
}

function isHomePath(value: string): boolean {
  return value === "~" || value.startsWith("~/") || value.startsWith("~\\");
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
