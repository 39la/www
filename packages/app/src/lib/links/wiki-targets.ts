/**
 * Obsidian の `[[...]]` を解決するための、ファイル名ベースの索引。
 *
 * このサイトの Markdown は Astro の deferred render で描画されるため、
 * Sätteri プラグインから `getPages()` を呼べない。リンクの解決に必要なのは
 * 「その名前のページがあるか」だけなので、source のファイル名から軽い索引を作る。
 *
 * タイトルや frontmatter の alias は見ない。今回の content では、タイトル
 * 経由でしか解決できないリンクが実質無かったため。
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ignore, { type Ignore } from "ignore";
import { globSync } from "tinyglobby";
import { getContent, resolveContentPath, type ContentSource } from "../site/config";
import { routeSlug } from "../routing/slug";

const PAGE_EXTENSION = /\.(?:md|mdx|csn)$/i;

export interface WikiTargetIndex {
  resolve(target: string): string | undefined;
}

export function createWikiTargetIndex(): WikiTargetIndex {
  const targets = new Map<string, string>();

  for (const source of getContent().sources) {
    const directory = resolveContentPath(source.dir);
    const patterns = source.include?.length ? source.include : ["**/*.{md,mdx,csn}"];

    let files: string[];
    try {
      files = globSync(patterns, { cwd: directory, dot: false, onlyFiles: true });
    } catch {
      continue;
    }

    const ignores = createIgnoreMatcher(directory, source);

    for (const relative of files) {
      if (!PAGE_EXTENSION.test(relative)) continue;

      const posix = relative.replaceAll("\\", "/");
      if (ignores.ignores(posix)) continue;

      const stem = path.posix.basename(posix).replace(PAGE_EXTENSION, "").normalize("NFC");
      if (!stem) continue;

      const route = `/${routeSlug(stem)}/`;
      targets.set(stem.toLowerCase(), route);

      const withoutExtension = posix.replace(PAGE_EXTENSION, "").normalize("NFC");
      targets.set(withoutExtension.toLowerCase(), route);
    }
  }

  return {
    resolve(target) {
      const normalized = normalizeTarget(target);
      return normalized ? targets.get(normalized.toLowerCase()) : undefined;
    },
  };
}

export function createIgnoreMatcher(directory: string, source: ContentSource): Ignore {
  const matcher = ignore();
  const files = source.ignoreFiles?.length ? source.ignoreFiles : [".contentignore"];

  for (const name of files) {
    const file = path.join(directory, name);
    if (!existsSync(file)) continue;
    matcher.add(readFileSync(file, "utf8"));
  }

  if (source.ignore?.length) matcher.add(source.ignore);

  return matcher;
}

function normalizeTarget(target: string): string | undefined {
  const trimmed = target.trim().replace(/^\.\//u, "");
  if (!trimmed) return undefined;

  const withoutExtension = trimmed.replace(PAGE_EXTENSION, "");
  return withoutExtension.normalize("NFC");
}
