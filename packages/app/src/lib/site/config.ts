import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { FragmentPolicy, VisibilityInput, VisibilityRule } from "@saqula/content";
import {
  DEFAULT_FORMATS,
  clientSettingsSchema,
  siteConfigFileSchema,
  type ClientSettings,
  type ContentFormat,
  type ContentSource,
  type SiteConfigFile,
  type SiteSettings,
} from "./config-schema";

export type {
  ClientSettings,
  ConflictPolicy,
  ContentFormat,
  ContentSource,
  DuplicateMode,
  DuplicatePolicy,
  SiteSettings,
} from "./config-schema";

const CONFIG_FILE = "site.config.json";
const CONFIG_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

let cached: { data: SiteConfigFile; dir: string } | undefined;
let contentCache: ContentSettings | undefined;
let clientCache: ClientSettings | undefined;

function getLoaded(): { data: SiteConfigFile; dir: string } {
  return (cached ??= loadConfig());
}

/** サイト設定。初回アクセス時に読み込む。 */
export function getSite(): SiteSettings {
  return getLoaded().data.site;
}

/** クライアント JS の機能フラグ。初回アクセス時に読み込む。 */
export function getClient(): ClientSettings {
  return (clientCache ??= clientSettingsSchema.parse(getLoaded().data.client ?? {}));
}

type VisibilitySettings = {
  default?: VisibilityInput;
  presets: Record<string, VisibilityInput>;
  rules: VisibilityRule[];
  markers: Record<string, FragmentPolicy>;
};

interface ContentSettings {
  sources: ContentSource[];
  duplicates: { mode: "error" | "prefer-markdown" | "prefer-cosense" };
  conflicts: { mode: "error" | "skip" };
  visibility: VisibilitySettings;
  cosenseProject?: string;
}

/** コンテンツ設定。初回アクセス時に読み込んで正規化する。 */
export function getContent(): ContentSettings {
  if (contentCache) return contentCache;

  const loaded = getLoaded();
  contentCache = {
    sources: normalizeSources(loaded.data.content.sources, loaded.dir),
    duplicates: loaded.data.content.duplicates,
    conflicts: loaded.data.content.conflicts,
    visibility: {
      default: loaded.data.content.visibility?.default,
      presets: loaded.data.content.visibility?.presets ?? {},
      rules: loaded.data.content.visibility?.rules ?? [],
      markers: loaded.data.content.visibility?.markers ?? {},
    },
    cosenseProject: loaded.data.content.cosenseProject,
  };
  return contentCache;
}

/** 設定されている source が使う形式の一覧。 */
export function contentFormats(): ContentFormat[] {
  const formats = new Set<ContentFormat>();
  for (const source of getContent().sources) {
    for (const format of source.formats ?? DEFAULT_FORMATS) formats.add(format);
  }
  return [...formats];
}

/** `~` と相対パスを実パスに直す。 */
export function resolveContentPath(value: string): string {
  return resolvePath(value, CONFIG_ROOT);
}

/** Astro / Vite がファイルを読めるようにするディレクトリ一覧。 */
export function contentSourceDirs(): string[] {
  return [...new Set(getContent().sources.map((source) => resolveContentPath(source.dir)))];
}

/** ビルド出力先。 */
export function getOutDir(): string {
  return getLoaded().data.build?.outDir ?? "dist";
}

function loadConfig(): { data: SiteConfigFile; dir: string } {
  const requested = process.env.WWW_CONFIG;
  const candidates = requested
    ? [resolveContentPath(requested)]
    : [path.join(CONFIG_ROOT, CONFIG_FILE)];
  const file = candidates.find((candidate) => existsSync(candidate));

  if (!file) {
    throw new Error(
      requested
        ? `WWW_CONFIG が指す設定ファイルが見つかりません: ${requested}`
        : [
            `${CONFIG_FILE} が見つかりません。`,
            `  - ${CONFIG_FILE} を packages/app 直下に置く`,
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
  return sources.map((source) => ({ ...source, dir: resolvePath(source.dir, baseDir) }));
}

function resolvePath(value: string, base: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/") || value.startsWith("~\\"))
    return path.join(homedir(), value.slice(2));
  return path.resolve(base, value);
}
