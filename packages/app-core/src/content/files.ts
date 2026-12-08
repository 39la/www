import { existsSync, promises as fs, readFileSync, type Dirent } from "node:fs";
import path from "node:path";
import { includeForFormats, pageType } from "@saqula/content";
import ignore, { type Ignore } from "ignore";
import { glob } from "tinyglobby";

export interface FileSource {
  name: string;
  dir: string;
  include?: string[];
  formats?: string[];
  ignoreFiles?: string[];
  ignore?: string[];
}

export interface DiscoveredFiles {
  files: string[];
  rules: IgnoreRules;
  warnings: string[];
}

const DEFAULT_INCLUDE = ["**/*.{md,mdx}"];

export async function discoverSourceFiles(
  source: FileSource,
  dir: string,
  extraIgnore: string[] | undefined,
): Promise<DiscoveredFiles> {
  const warnings: string[] = [];
  const rules = await createIgnoreRules(
    dir,
    source.ignoreFiles,
    source.ignore ?? extraIgnore,
    (file) => warnings.push(`${source.name}: ignore ファイルがありません: ${file}`),
  );
  const include =
    source.include ??
    (source.formats?.length ? includeForFormats(source.formats as never) : DEFAULT_INCLUDE);
  const matches = await glob(include, {
    cwd: dir,
    absolute: true,
    onlyFiles: true,
    dot: true,
    followSymbolicLinks: false,
    caseSensitiveMatch: false,
    ignore: rules.globIgnore,
  });

  const priority = (file: string): number => {
    const format = pageType(file)?.format;
    if (format === "markdown" || format === "mdx") return 0;
    if (format === "cosense") return 1;
    return 2;
  };

  const files = matches
    .sort((a, b) => priority(a) - priority(b) || a.localeCompare(b))
    .filter((filePath) => !rules.ignores(path.relative(dir, filePath).split(path.sep).join("/")));

  return { files, rules, warnings };
}

export async function readSourceFiles(
  files: readonly string[],
): Promise<Map<string, string | Error>> {
  const sources = new Map<string, string | Error>();

  for (let index = 0; index < files.length; index += 64) {
    await Promise.all(
      files.slice(index, index + 64).map(async (filePath) => {
        try {
          sources.set(filePath, await fs.readFile(filePath, "utf8"));
        } catch (error) {
          sources.set(filePath, error instanceof Error ? error : new Error(String(error)));
        }
      }),
    );
  }

  return sources;
}

const DEFAULT_IGNORE = ["node_modules/", ".git/", ".DS_Store"];
const DEFAULT_IGNORE_NAME = ".contentignore";
const GLOB_CHARS = /[*?[\]{}()!+@|\\]/;

export interface IgnoreRules {
  /** source ルート相対（POSIX）のパスが除外されるか。 */
  ignores(relativePath: string): boolean;
  /** 走査を減らすための glob。matcher の結果を変えない範囲でのみ使う。 */
  globIgnore: string[];
}

/**
 * 1 つの ignore ファイル（または設定由来のパターン群）と、その基準ディレクトリ。
 *
 * gitignore と同じく、パターンはそのファイルのあるディレクトリからの相対として扱う。
 * `ignore` パッケージはルートを 1 つしか持てないので、ファイルごとに matcher を作り、
 * 基準ディレクトリで切り出したパスを渡して判定する。
 */
interface Scope {
  /** source ルートからの相対ディレクトリ（POSIX）。ルートは空文字。 */
  base: string;
  /** そのファイルの生のパターン。glob への変換に使う。 */
  rules: string;
  matcher: Ignore;
  /** 否定パターンを含まず、glob へ安全に変換できるか。 */
  globbable: boolean;
}

/** `ignoreFiles` の 1 要素。名前なら全階層、パスなら 1 ファイル。 */
interface IgnoreFileEntry {
  value: string;
  /** パスを含む指定。この場合は source ルート基準の 1 ファイルだけを読む。 */
  fixed: boolean;
}

/**
 * source の ignore 設定を読み込む。
 *
 * `ignoreFiles` は `source` のルートからの相対パス（または絶対パス）。
 * スラッシュを含まない名前は **全階層で同じ名前のファイルを探す**。
 * 省略時は `.contentignore` を全階層で探すが、無くても正常。
 * 明示指定して 1 つも見つからない場合だけ `onMissing` を呼ぶ。
 *
 * パターンの解釈は gitignore に合わせる。
 *
 * - パターンはその ignore ファイルのあるディレクトリからの相対
 * - 浅い階層から順に評価し、深い階層の指定が勝つ
 * - 除外されたディレクトリの中は走査しない（中の ignore ファイルも読まない）
 *
 * `extra` はリポジトリ側（site.config.json）の明示指定なので、全 ignore ファイルより
 * 後に評価して最優先にする。
 */
export async function createIgnoreRules(
  sourceDir: string,
  ignoreFiles: string[] | undefined,
  extra: string[] = [],
  onMissing?: (file: string) => void,
): Promise<IgnoreRules> {
  const scopes: Scope[] = [makeScope("", DEFAULT_IGNORE)];
  const extras = extra.length > 0 ? makeScope("", extra) : undefined;

  // 発見済みのスコープ + 設定由来。設定は最後に回して最優先にする。
  const active = (): Scope[] => (extras ? [...scopes, extras] : scopes);

  const entries = (ignoreFiles ?? [DEFAULT_IGNORE_NAME]).map(toEntry);
  const found = new Map<string, number>(entries.map((entry) => [entry.value, 0]));

  const load = (file: string, base: string): void => {
    scopes.push(makeScope(base, [readFileSync(file, "utf8")]));
  };

  // パス指定のファイルは走査より先に読む。ルートの指定で走査を刈りたいため。
  for (const entry of entries) {
    if (!entry.fixed) continue;

    const file = path.isAbsolute(entry.value) ? entry.value : path.join(sourceDir, entry.value);
    if (!existsSync(file)) continue;

    load(file, "");
    found.set(entry.value, 1);
  }

  const walk = async (absDir: string, relBase: string): Promise<void> => {
    // 1. この階層の ignore ファイル。奥の階層より先に読む。
    for (const entry of entries) {
      if (entry.fixed) continue;

      const file = path.join(absDir, entry.value);
      if (!existsSync(file)) continue;

      load(file, relBase);
      found.set(entry.value, (found.get(entry.value) ?? 0) + 1);
    }

    // 2. 子ディレクトリ。除外されたものは中に入らない。
    for (const name of await listDirectories(absDir)) {
      const rel = relBase ? `${relBase}/${name}` : name;
      // gitignore と同じく、ディレクトリごと除外された中は見ない。
      if (evaluate(active(), `${rel}/`)) continue;
      await walk(path.join(absDir, name), rel);
    }
  };

  await walk(sourceDir, "");

  if (ignoreFiles !== undefined) {
    for (const entry of entries) {
      if ((found.get(entry.value) ?? 0) === 0) onMissing?.(entry.value);
    }
  }

  const resolved = active();

  return {
    ignores: (relativePath) => evaluate(resolved, relativePath),
    globIgnore: buildGlobIgnores(resolved),
  };
}

/** 浅い階層から順に、各ファイルの判定を重ねる。後の（深い）判定が勝つ。 */
function evaluate(scopes: readonly Scope[], relativePath: string): boolean {
  const target = normalizePath(relativePath);
  if (!target) return false;

  let ignored = false;

  for (const scope of scopes) {
    const local = scopePath(scope.base, target);
    if (local === undefined) continue;

    let result: { ignored: boolean; unignored: boolean };
    try {
      result = scope.matcher.test(local);
    } catch {
      // 空パスや絶対パスなど、ignore が扱えない入力は判定なしとする。
      continue;
    }

    // ignored / unignored が両方 false なら、そのファイルは何も言っていない。
    if (result.ignored) ignored = true;
    else if (result.unignored) ignored = false;
  }

  return ignored;
}

/** `base` が対象を包含していれば、そのファイル基準の相対パスを返す。 */
function scopePath(base: string, target: string): string | undefined {
  if (!base) return target;
  if (!target.startsWith(`${base}/`)) return undefined;

  const local = target.slice(base.length + 1);
  return local || undefined;
}

function makeScope(base: string, patterns: readonly string[]): Scope {
  const rules = patterns.join("\n");

  return {
    base,
    rules,
    matcher: ignore().add(rules),
    globbable: !hasNegation(rules),
  };
}

function toEntry(value: string): IgnoreFileEntry {
  // スラッシュを含む指定はパス、含まない指定は名前（全階層で探す）。
  return { value, fixed: path.isAbsolute(value) || /[\\/]/.test(value) };
}

async function listDirectories(absDir: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(absDir, { withFileTypes: true });
  } catch {
    // 読めないディレクトリは無いものとして扱う。
    return [];
  }

  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function hasNegation(rules: string): boolean {
  return rules.split(/\r?\n/).some((line) => line.trim().startsWith("!"));
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "");
}

/**
 * ignore ファイルの「単純なパス」だけを glob の除外に変換する。
 *
 * 否定パターン（`!`）があると、ディレクトリごと除外すると再包含を壊すので
 * そのファイルからは一切変換しない。変換しなくても matcher が正しく判定する。
 */
function buildGlobIgnores(scopes: readonly Scope[]): string[] {
  const target = new Set<string>(["**/node_modules/**", "**/.git/**"]);

  for (const scope of scopes) {
    if (!scope.globbable) continue;

    const prefix = scope.base ? `${scope.base}/` : "";

    for (const line of scope.rules.split(/\r?\n/)) {
      const value = line.trim();
      if (!value || value.startsWith("#") || value.startsWith("!")) continue;

      const anchored = value.startsWith("/");
      const cleaned = value.replace(/^\//, "").replace(/\/+$/, "").replace(/\\/g, "/");
      if (!cleaned || GLOB_CHARS.test(cleaned)) continue;

      // スラッシュを含む（か / で始まる）パターンは、その ignore ファイルからの相対。
      const relative = anchored || cleaned.includes("/");
      const glob = relative ? `${prefix}${cleaned}` : `${prefix}**/${cleaned}`;

      target.add(glob);
      target.add(`${glob}/**`);
    }
  }

  return [...target];
}
