import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ignore, { type Ignore } from "ignore";

/**
 * コンテンツ側に ignore ファイルが無くても最低限守るもの。
 * ここには特定のノートアプリやディレクトリ構成の知識を置かない。
 */
const DEFAULT_IGNORE = ["node_modules/", ".git/", ".DS_Store"];

/** glob のメタ文字を含むパターンは、低速だが確実な matcher 側だけで扱う。 */
const GLOB_CHARS = /[*?[\]{}()!+@|\\]/;

export interface IgnoreRules {
  /** 正本。gitignore と同じ書式で判定する。 */
  matcher: Ignore;
  /** 走査を減らすための glob。matcher の結果を変えない範囲でのみ使う。 */
  globIgnore: string[];
}

/**
 * source の ignore 設定を読み込む。
 * `ignoreFiles` は source のルートからの相対パス（または絶対パス）。
 * 省略時は `.contentignore` を探すが、無くても正常。明示指定して見つからない
 * 場合だけ `onMissing` を呼ぶ（設定ミスに気付けるように）。
 */
export function createIgnoreRules(
  sourceDir: string,
  ignoreFiles: string[] | undefined,
  extra: string[] = [],
  onMissing?: (file: string) => void,
): IgnoreRules {
  const matcher = ignore().add(DEFAULT_IGNORE);
  const globIgnore = new Set<string>(["**/node_modules/**", "**/.git/**"]);
  const explicit = ignoreFiles !== undefined;

  for (const file of ignoreFiles ?? [".contentignore"]) {
    const found = findIgnoreFile(file, sourceDir);
    if (!found) {
      if (explicit) onMissing?.(file);
      continue;
    }

    const rules = readFileSync(found, "utf8");
    matcher.add(rules);
    addGlobIgnores(globIgnore, rules);
  }

  if (extra.length > 0) {
    matcher.add(extra);
    for (const pattern of extra) addGlobIgnores(globIgnore, pattern);
  }

  return { matcher, globIgnore: [...globIgnore] };
}

function findIgnoreFile(file: string, sourceDir: string): string | undefined {
  const candidate = path.isAbsolute(file) ? file : path.join(sourceDir, file);
  return existsSync(candidate) ? candidate : undefined;
}

/**
 * ignore ファイルの「単純なパス」だけを glob の除外に変換する。
 *
 * 否定パターン（`!`）があると、ディレクトリごと除外すると再包含を壊すので
 * そのファイルからは一切変換しない。変換しなくても matcher が正しく判定する。
 */
function addGlobIgnores(target: Set<string>, rules: string): void {
  const lines = rules.split(/\r?\n/);
  if (lines.some((line) => line.trim().startsWith("!"))) return;

  for (const line of lines) {
    const value = line.trim();
    if (!value || value.startsWith("#") || value.startsWith("!")) continue;

    const anchored = value.startsWith("/");
    const cleaned = value.replace(/^\//, "").replace(/\/+$/, "").replace(/\\/g, "/");
    if (!cleaned || GLOB_CHARS.test(cleaned)) continue;

    // スラッシュを含むパターンは ignore ファイルからの相対。
    const base = anchored || cleaned.includes("/") ? cleaned : `**/${cleaned}`;
    target.add(base);
    target.add(`${base}/**`);
  }
}
