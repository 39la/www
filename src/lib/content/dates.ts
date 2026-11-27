import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/**
 * ページの日付。どちらも git の author date（ISO 8601、タイムゾーン付き）。
 *
 * - `created`: そのファイルが最初に現れたコミット（リネームは追跡する）
 * - `updated`: そのファイルを最後に変更したコミット
 *
 * frontmatter での明示指定はここより上位で解決する（`pageDates` を参照）。
 */
export interface PageDates {
  created?: string;
  updated?: string;
}

const RECORD = "\x1e";
const FIELD = "\x1f";

/** git log の出力上限。ノート程度のリポジトリなら数 MB に収まる。 */
const MAX_BUFFER = 256 * 1024 * 1024;

/** ディレクトリ → リポジトリのルート。`.git` を上に辿るので何度も stat しない。 */
const repoRoots = new Map<string, Promise<string | undefined>>();

/** リポジトリ → 全ファイルの日付。プロセス内で一度だけ history を走査する。 */
const repoDates = new Map<string, Promise<Map<string, PageDates> | undefined>>();

const warned = new Set<string>();

/**
 * ファイルの日付を git の履歴から引く。
 *
 * - git 管理下でないディレクトリなら `undefined`
 * - 空のリポジトリや git が無い環境でも落とさず `undefined`
 *
 * 走査はリポジトリごとに 1 回だけ。dev で新しいコミットを反映したいときは
 * プロセスを再起動する（`git log` を毎回回すと編集のたびに重くなるため）。
 */
export async function pageDates(filePath: string): Promise<PageDates | undefined> {
  const absolute = path.resolve(filePath);
  const repo = await findRepoRoot(path.dirname(absolute));
  if (!repo) return undefined;

  const dates = await loadRepoDates(repo);
  return dates?.get(toPosix(path.relative(repo, absolute)));
}

function findRepoRoot(dir: string): Promise<string | undefined> {
  const resolved = path.resolve(dir);
  const cached = repoRoots.get(resolved);
  if (cached) return cached;

  const promise = Promise.resolve(walkUp(resolved));
  repoRoots.set(resolved, promise);
  return promise;
}

function walkUp(dir: string): string | undefined {
  let current = dir;

  for (;;) {
    // `.git` はディレクトリのほか、worktree / submodule ではファイルになる。
    if (existsSync(path.join(current, ".git"))) return current;

    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

function loadRepoDates(repo: string): Promise<Map<string, PageDates> | undefined> {
  const cached = repoDates.get(repo);
  if (cached) return cached;

  const promise = scanRepo(repo).catch((error: unknown) => {
    warnOnce(repo, error);
    return undefined;
  });

  repoDates.set(repo, promise);
  return promise;
}

async function scanRepo(repo: string): Promise<Map<string, PageDates>> {
  const { stdout } = await run(
    "git",
    [
      "-C",
      repo,
      "log",
      "-z",
      `--format=${RECORD}%H${FIELD}%aI${FIELD}%cI`,
      "--raw",
      "--no-abbrev",
      "-M",
    ],
    { maxBuffer: MAX_BUFFER },
  );

  return parseLog(stdout);
}

/**
 * `git log --raw -M -z` の出力を、パス → 日付に畳む。
 *
 * 新しいコミットから順に見るので、最初に入れた `updated` が最新、
 * 最後に上書きした `created` が最古になる。リネームは `old → new` を
 * 覚えておき、古い側の履歴を現在のパスに寄せる。
 */
export function parseLog(output: string): Map<string, PageDates> {
  const dates = new Map<string, PageDates>();
  const renamedFrom = new Map<string, string>();

  const resolve = (file: string): string => {
    let current = file;
    // リネームが連続しても数回で収まる。循環しても止まるよう上限を切る。
    for (let depth = 0; depth < 32 && renamedFrom.has(current); depth += 1) {
      current = renamedFrom.get(current)!;
    }
    return current;
  };

  const touch = (file: string, date: string): void => {
    const entry = dates.get(file);
    if (!entry) {
      dates.set(file, { created: date, updated: date });
      return;
    }
    entry.created = date;
    // 既に入っている値はより新しいコミットのもの。上書きしない。
    entry.updated ??= date;
  };

  // 先頭は `git log` 固有の区切りより前なので捨てる。
  const chunks = output.split(RECORD);
  for (let index = 1; index < chunks.length; index += 1) {
    const chunk = chunks[index]!;
    const headerEnd = chunk.indexOf("\0");
    const header = headerEnd === -1 ? chunk : chunk.slice(0, headerEnd);
    const date = header.split(FIELD)[1];
    if (!date) continue;

    const tokens = (headerEnd === -1 ? "" : chunk.slice(headerEnd + 1)).split("\0");

    for (let token = 0; token < tokens.length; token += 1) {
      // 最初の raw 行の前には改行が入る。
      const meta = tokens[token]!.replace(/^\n+/, "");
      if (!meta.startsWith(":")) continue;

      const status = meta.slice(meta.lastIndexOf(" ") + 1);
      const first = tokens[token + 1];
      if (!first) break;
      token += 1;

      if (status.startsWith("R")) {
        const second = tokens[token + 1];
        if (!second) break;
        token += 1;
        renamedFrom.set(first, second);
        touch(resolve(second), date);
        continue;
      }

      // 削除されたパスはいま存在しないので拾わない。
      if (status.startsWith("D")) continue;
      touch(resolve(first), date);
    }
  }

  return dates;
}

function warnOnce(repo: string, error: unknown): void {
  if (warned.has(repo)) return;
  warned.add(repo);

  const message = error instanceof Error ? error.message : String(error);
  console.warn(`[dates] git の履歴を読めません: ${repo}\n  ${message.split("\n")[0] ?? ""}`);
}

function toPosix(value: string): string {
  return value.split(path.sep).join("/");
}
