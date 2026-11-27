import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Loader } from "astro/loaders";
import { glob as globFiles } from "tinyglobby";
import {
  content as contentConfig,
  resolveContentPath,
  type ContentFormat,
  type ContentSource,
} from "../config";
import { recordConflict } from "../conflicts";
import { describeCosense } from "./cosense";
import { splitFrontmatter } from "./frontmatter";
import { createIgnoreRules } from "./ignore";
import { bumpContentVersion } from "./version";

/**
 * 派生データの作り方を変えたら上げる。
 * digest に混ぜることで、内容が同じでも store のキャッシュを作り直す。
 */
const CONTENT_LOADER_VERSION = "2";

const SYNC_DEBOUNCE_MS = 100;

const DEFAULT_INCLUDE: Record<ContentFormat, string[]> = {
  markdown: ["**/*.{md,mdx}"],
  cosense: ["**/*.csn"],
};

const EXTENSION_BY_FORMAT: Record<ContentFormat, RegExp> = {
  markdown: /\.(?:md|mdx)$/i,
  cosense: /\.csn$/i,
};

interface LoadedFile {
  id: string;
  /** 読み込みに使う絶対パス。 */
  filePath: string;
  /** Astro の store に渡す、サイトルートからの相対パス。 */
  sitePath: string;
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

          const rules = createIgnoreRules(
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
            if (rules.matcher.ignores(relativePath)) continue;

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
              section: slash === -1 ? "" : stem.slice(0, slash),
              titleFallback: stem.slice(stem.lastIndexOf("/") + 1),
            });
          }
        }

        return files.sort((a, b) => a.filePath.localeCompare(b.filePath));
      }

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

          const digest = context.generateDigest(`${CONTENT_LOADER_VERSION}\n${contents}`);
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
            const { data: frontmatter, body } = splitFrontmatter(contents, file.sitePath);
            const section = sectionFrom(frontmatter) ?? file.section;
            const data =
              format === "cosense"
                ? { ...describeCosense(body, frontmatter, file.titleFallback), section }
                : { ...frontmatter, section };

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
  return contentConfig.sources
    .filter((source) => !source.formats || source.formats.includes(format))
    .map((source) => ({
      ...source,
      absoluteDir: resolveContentPath(source.dir),
    }));
}

function sectionFrom(frontmatter: Record<string, unknown>): string | undefined {
  return typeof frontmatter.section === "string" ? frontmatter.section.trim() : undefined;
}

function toPosix(value: string): string {
  return value.split(path.sep).join("/");
}
