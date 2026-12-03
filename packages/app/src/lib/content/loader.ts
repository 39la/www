import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Loader } from "astro/loaders";
import { glob as globFiles } from "tinyglobby";
import {
  getContent,
  resolveContentPath,
  type ContentFormat,
  type ContentSource,
} from "../site/config";
import { recordConflict } from "../routing/conflicts";
import { cosenseTitle } from "@saqula/astro-cosense";
import { createIgnoreRules } from "./ignore";
import { parseLinkTarget } from "./link";
import { resolvePageVisibility } from "../site/visibility";
import { visibilityInputSchema } from "@saqula/astro-visibility/zod";
import type { VisibilityInput } from "@saqula/astro-visibility";
import { parse as parseYaml } from "yaml";

const SYNC_DEBOUNCE_MS = 100;

const DEFAULT_INCLUDE: Record<ContentFormat, string[]> = {
  markdown: ["**/*.{md,mdx}"],
  cosense: ["**/*.csn"],
  link: ["**/*.ln"],
};

const EXTENSION_BY_FORMAT: Record<ContentFormat, RegExp> = {
  markdown: /\.(?:md|mdx)$/i,
  cosense: /\.(?:csn|sb)$/i,
  link: /\.ln$/i,
};

interface LoadedFile {
  id: string;
  /** 読み込みに使う絶対パス。 */
  filePath: string;
  /** Astro の store に渡す、サイトルートからの相対パス。 */
  sitePath: string;
  /** source 名。可視性ルールの source 指定に使う。 */
  sourceName: string;
  /** source ルートからの相対パス（POSIX）。可視性ルールのパス一致に使う。 */
  relativePath: string;
  /** source 内の先頭ディレクトリ名。無ければ空文字。 */
  section: string;
  /** タイトルが本文にも frontmatter にも無いときの名前。 */
  titleFallback: string;
}

interface PreparedFile {
  file: LoadedFile;
  body: string;
  digest: string;
  data: Record<string, unknown>;
  /** 内容も描画情報も変わっていないので store を触らない。 */
  skip: boolean;
}

interface ResolvedSource extends ContentSource {
  absoluteDir: string;
}

/**
 * `site.config.json` の source を読み、指定した形式のページだけを
 * `pages` / `cosense` コレクションに流し込むローダー。
 *
 * Markdown / MDX と Cosense を同じ仕組みで扱うので、
 * コンテンツがこのリポジトリの外にあっても dev の変更を拾える。
 */
export function createContentLoader(format: ContentFormat): Loader {
  const isMarkdown = format === "markdown";

  return {
    name: `${format}-content-loader`,
    load: async (context) => {
      const { config, store, logger, watcher } = context;
      const projectRoot = fileURLToPath(config.root);
      const sources = resolveSources(format);

      async function collect(): Promise<LoadedFile[]> {
        const files: LoadedFile[] = [];
        const seenFiles = new Map<string, string>();

        for (const source of sources) {
          if (!existsSync(source.absoluteDir)) {
            throw new Error(
              [
                `コンテンツディレクトリがありません: ${source.name} (${source.absoluteDir})`,
                "site.config.json の dir を確認してください。",
              ].join("\n"),
            );
          }

          const rules = await createIgnoreRules(
            source.absoluteDir,
            source.ignoreFiles,
            source.ignore,
            (file) => logger.warn(`ignore ファイルがありません: ${source.name}/${file}`),
          );

          let matches: string[];
          try {
            matches = await globFiles(source.include ?? DEFAULT_INCLUDE[format], {
              cwd: source.absoluteDir,
              absolute: true,
              onlyFiles: true,
              dot: true,
              followSymbolicLinks: false,
              caseSensitiveMatch: false,
              ignore: rules.globIgnore,
            });
          } catch (error) {
            throw new Error(`コンテンツを走査できません: ${source.name} (${source.absoluteDir})`, {
              cause: error,
            });
          }

          for (const match of matches) {
            const filePath = path.resolve(match);
            const relativePath = toPosix(path.relative(source.absoluteDir, filePath));

            if (!EXTENSION_BY_FORMAT[format].test(relativePath)) continue;
            if (rules.ignores(relativePath)) continue;

            const alreadySeen = seenFiles.get(filePath);
            if (alreadySeen) {
              recordConflict({
                kind: "shared-file",
                subject: relativePath,
                reason: `同じファイルが複数の source から読まれています（${alreadySeen} と ${source.name}）`,
                hint: "site.config.json の include / ignore を見直してください。",
              });
              continue;
            }
            seenFiles.set(filePath, source.name);

            const stem = relativePath.replace(/\.[^.]+$/, "");
            if (!stem) continue;

            const slash = stem.indexOf("/");
            files.push({
              // source 名を前置して、別 source の同名ファイルと衝突させない。
              id: `${source.name}/${stem}`,
              filePath,
              sitePath: toPosix(path.relative(projectRoot, filePath)),
              sourceName: source.name,
              relativePath,
              section: slash === -1 ? "" : stem.slice(0, slash),
              titleFallback: stem.slice(stem.lastIndexOf("/") + 1),
            });
          }
        }

        return files.sort((a, b) => a.filePath.localeCompare(b.filePath));
      }

      const sourceDefaults = new Map(sources.map((source) => [source.name, source.visibility]));
      const visibilityFingerprint = JSON.stringify({
        visibility: getContent().visibility,
        sources: sources.map((source) => [source.name, source.visibility]),
      });

      async function sync(): Promise<void> {
        const files = await collect();
        const prepared: PreparedFile[] = [];

        // 先に全部読み切ってから store に反映する。
        // 途中で失敗しても、半端に更新された store を残さない。
        for (const file of files) {
          let contents: string;
          try {
            contents = await fs.readFile(file.filePath, "utf8");
          } catch (error) {
            throw new Error(`コンテンツを読めません: ${file.sitePath}`, { cause: error });
          }

          const digest = context.generateDigest(`${visibilityFingerprint}\n${contents}`);
          const existing = store.get(file.id);

          if (
            existing &&
            existing.digest === digest &&
            existing.filePath === file.sitePath &&
            (!isMarkdown || existing.rendered || existing.deferredRender)
          ) {
            prepared.push({ file, body: "", digest, data: {}, skip: true });
            continue;
          }

          try {
            const { data, body } = describeContent(format, contents, file);

            const page = parsePageVisibility(data.visibility, file.sitePath);
            const resolution = resolvePageVisibility({
              source: file.sourceName,
              path: file.relativePath,
              sourceDefault: sourceDefaults.get(file.sourceName),
              page,
            });

            data.visibility = resolution.visibility;

            if (resolution.ignored.length > 0) {
              logger.warn(
                `visibility の ${resolution.ignored.join(", ")} は親ルールでロックされているため、${file.sitePath} の指定を無視しました`,
              );
            }

            prepared.push({
              file,
              body,
              digest,
              data: await context.parseData({ id: file.id, data, filePath: file.sitePath }),
              skip: false,
            });
          } catch (error) {
            throw new Error(`コンテンツを読み込めません: ${file.sitePath}`, { cause: error });
          }
        }

        for (const item of prepared) {
          if (item.skip) {
            if (store.get(item.file.id)?.deferredRender) {
              store.addModuleImport(item.file.sitePath);
            }
            continue;
          }

          store.set({
            id: item.file.id,
            data: item.data,
            body: item.body,
            filePath: item.file.sitePath,
            digest: item.digest,
            // Markdown / MDX はコンパイルを Vite に任せる。
            // ここで `rendered` か `deferredRender` を渡さないと `render()` が
            // 空のコンポーネントを返し、200 のまま本文が出なくなる。
            ...(isMarkdown ? { deferredRender: true } : {}),
          });
        }

        // 削除されたファイルを dev でも反映する。
        const ids = new Set(prepared.map((item) => item.file.id));
        for (const id of store.keys()) {
          if (!ids.has(id)) store.delete(id);
        }

        bumpContentVersion();
      }

      await sync();

      for (const source of sources) {
        watcher?.add(source.absoluteDir);
      }

      let timer: ReturnType<typeof setTimeout> | undefined;
      let queue: Promise<void> = Promise.resolve();

      watcher?.on("all", (_event, changedPath) => {
        if (typeof changedPath !== "string") return;
        if (!EXTENSION_BY_FORMAT[format].test(changedPath)) return;

        clearTimeout(timer);
        timer = setTimeout(() => {
          queue = queue.then(sync).catch((error) => logger.error(String(error)));
        }, SYNC_DEBOUNCE_MS);
      });
    },
  };
}

function resolveSources(format: ContentFormat): ResolvedSource[] {
  return getContent().sources
    .filter((source) => !source.formats || source.formats.includes(format))
    .map((source) => ({
      ...source,
      absoluteDir: resolveContentPath(source.dir),
    }));
}

/**
 * ファイルの中身から、コレクションに入れるデータと本文を作る。
 *
 * - markdown / cosense: frontmatter + 本文
 * - link: 1 行の slug だけ。本文は持たない（`.ln` は誘導ページそのもの）
 */
function describeContent(
  format: ContentFormat,
  contents: string,
  file: LoadedFile,
): { data: Record<string, unknown>; body: string } {
  if (format === "link") {
    return {
      data: { target: parseLinkTarget(contents, file.sitePath), section: file.section },
      body: "",
    };
  }

  const { data: frontmatter, body } = splitFrontmatter(contents, file.sitePath);
  const section = sectionFrom(frontmatter) ?? file.section;
  const data =
    format === "cosense"
      ? { ...describeCosense(body, frontmatter, file.titleFallback), section }
      : { ...frontmatter, section };

  return { data, body };
}

function sectionFrom(frontmatter: Record<string, unknown>): string | undefined {
  return typeof frontmatter.section === "string" ? frontmatter.section.trim() : undefined;
}

/**
 * frontmatter の `visibility` を検証する。
 * ここで検証しておくことで、site.config.json のルールを適用した後のデータだけを
 * content スキーマに渡せる。区間は frontmatter ではなく本文マーカーで指定する。
 */
function parsePageVisibility(value: unknown, sitePath: string): VisibilityInput | undefined {
  if (value === undefined || value === null) return undefined;

  if (typeof value === "object" && !Array.isArray(value) && "fragments" in value) {
    throw new Error(
      `visibility.fragments は廃止されました。区間は本文中の <!-- visibility:name --> マーカーで指定してください: ${sitePath}`,
    );
  }

  const result = visibilityInputSchema.safeParse(value);
  if (!result.success) {
    throw new Error(
      [
        `visibility の形式が正しくありません: ${sitePath}`,
        ...result.error.issues.map((issue) => {
          const key = issue.path.length > 0 ? issue.path.join(".") : "(root)";
          return `  - ${key}: ${issue.message}`;
        }),
      ].join("\n"),
      { cause: result.error },
    );
  }

  return result.data;
}

function toPosix(value: string): string {
  return value.split(path.sep).join("/");
}

// ---- content version -------------------------------------------------------

let version = 0;

/** content store の更新回数。ページ一覧・リンクグラフのキャッシュを無効化する。 */
export function contentVersion(): number {
  return version;
}

function bumpContentVersion(): void {
  version += 1;
}

// ---- frontmatter -----------------------------------------------------------

const FRONTMATTER_RE = /^\uFEFF?---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n+|$)/;

interface Frontmatter {
  data: Record<string, unknown>;
  body: string;
  /** 先頭の `---` ブロック（区切りと末尾の改行を含む）。無ければ空文字。 */
  header: string;
}

/** YAML frontmatter を本文から分ける。`.md` / `.mdx` / `.csn` で同じ扱い。 */
export function splitFrontmatter(source: string, filePath: string): Frontmatter {
  const match = FRONTMATTER_RE.exec(source);
  if (!match) return { data: {}, body: source, header: "" };

  let parsed: unknown;
  try {
    parsed = parseYaml(match[1] ?? "");
  } catch (error) {
    throw new Error(`frontmatter の YAML を読めません: ${filePath}`, { cause: error });
  }

  const body = source.slice(match[0].length);
  const header = match[0];

  if (parsed == null) return { data: {}, body, header };

  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`frontmatter は key: value のマッピングにしてください: ${filePath}`);
  }

  return { data: parsed as Record<string, unknown>, body, header };
}

// ---- Cosense metadata ------------------------------------------------------

interface CosenseData extends Record<string, unknown> {
  title: string;
  id?: string;
  slug?: string;
  summary?: string;
  thumbnail?: string;
  created?: string;
  updated?: string;
  visibility?: VisibilityInput;
}

/**
 * Cosense 記法の本文からページのメタデータを作る。
 *
 * タイトルは本文が frontmatter より強い: 1 行目のタイトル行 >
 * frontmatter の `title` > ファイル名。Markdown の h1 と同じ優先順。
 * summary / thumbnail / visibility / slug / id / created / updated は frontmatter を使う。
 */
function describeCosense(
  source: string,
  frontmatter: Record<string, unknown>,
  fallbackTitle: string,
): CosenseData {
  const title = cosenseTitle(source) ?? stringField(frontmatter.title) ?? fallbackTitle;
  const slug = stringField(frontmatter.slug);
  const summary = stringField(frontmatter.summary);
  const thumbnail = stringField(frontmatter.thumbnail);
  const id = stringField(frontmatter.id);
  const created = stringField(frontmatter.created);
  const updated = stringField(frontmatter.updated);
  const visibility = frontmatter.visibility as VisibilityInput | undefined;

  const data: CosenseData = { title };
  if (id) data.id = id;
  if (slug) data.slug = slug;
  if (summary) data.summary = summary;
  if (thumbnail) data.thumbnail = thumbnail;
  if (created) data.created = created;
  if (updated) data.updated = updated;
  if (visibility !== undefined) data.visibility = visibility;

  return data;
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
