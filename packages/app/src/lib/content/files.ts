import { existsSync } from "node:fs";
import path from "node:path";
import { glob as globFiles } from "tinyglobby";
import { getContent, resolveContentPath, type ContentFormat } from "../site/config";
import { createIgnoreRules } from "./ignore";

const DEFAULT_INCLUDE: Record<ContentFormat, string[]> = {
  markdown: ["**/*.{md,mdx}"],
  cosense: ["**/*.csn"],
  link: ["**/*.ln"],
};

export interface ContentFile {
  sourceName: string;
  absoluteDir: string;
  absolutePath: string;
  relativePath: string;
}

export interface ListContentOptions {
  onMissingIgnore?: (sourceName: string, file: string) => void;
  onDuplicate?: (
    absolutePath: string,
    relativePath: string,
    previousSource: string,
    source: string,
  ) => void;
}

export async function listContentFiles(
  formats: ContentFormat[],
  options: ListContentOptions = {},
): Promise<ContentFile[]> {
  const files: ContentFile[] = [];
  const seen = new Map<string, string>();

  for (const source of getContent().sources) {
    if (source.formats && !formats.some((format) => source.formats?.includes(format))) continue;

    const absoluteDir = resolveContentPath(source.dir);
    if (!existsSync(absoluteDir)) {
      throw new Error(
        [
          `コンテンツディレクトリがありません: ${source.name} (${absoluteDir})`,
          "site.config.json の dir を確認してください。",
        ].join("\n"),
      );
    }

    const rules = await createIgnoreRules(absoluteDir, source.ignoreFiles, source.ignore, (file) =>
      options.onMissingIgnore?.(source.name, file),
    );
    const include =
      source.include && source.include.length > 0
        ? source.include
        : formats.flatMap((format) => DEFAULT_INCLUDE[format] ?? []);

    let matches: string[];
    try {
      matches = await globFiles(include, {
        cwd: absoluteDir,
        absolute: true,
        onlyFiles: true,
        dot: true,
        followSymbolicLinks: false,
        caseSensitiveMatch: false,
        ignore: rules.globIgnore,
      });
    } catch (error) {
      throw new Error(`コンテンツを走査できません: ${source.name} (${absoluteDir})`, {
        cause: error,
      });
    }

    for (const match of matches) {
      const absolutePath = path.resolve(match);
      const relativePath = toPosix(path.relative(absoluteDir, absolutePath));
      if (rules.ignores(relativePath)) continue;

      const previous = seen.get(absolutePath);
      if (previous) {
        options.onDuplicate?.(absolutePath, relativePath, previous, source.name);
        continue;
      }

      seen.set(absolutePath, source.name);
      files.push({ sourceName: source.name, absoluteDir, absolutePath, relativePath });
    }
  }

  return files.sort((a, b) => a.absolutePath.localeCompare(b.absolutePath));
}

function toPosix(value: string): string {
  return value.split(path.sep).join("/");
}
