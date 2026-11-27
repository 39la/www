/*
 * コンテンツの衝突を 1 箇所で扱う。
 *
 * ここに集めるのは「ページ同士」「ページとシステムのルート」「ページと言語の
 * プレフィックス」など、URL の取り合いになるもの。個別の機能の中に
 * `throw` や `console.warn` を散らかさない。
 *
 * 検出（detect）→ 方針の決定（decide）→ 報告と除外（report）の 3 段。
 */

import { findSystemPath } from "./routes";

export type ConflictKind =
  /** 同じ URL になるページが複数ある。 */
  | "duplicate-page"
  /** システムのファイル（`/robots.txt` など）と URL が衝突する。 */
  | "system-path"
  /** 既定言語の slug が、使っている言語のプレフィックスと衝突する。 */
  | "language-prefix"
  /** 翻訳ペアのディレクトリが揃っていない。 */
  | "translation-dir"
  /** 同じファイルを複数の source が読んでいる。 */
  | "shared-file";

export interface Conflict {
  kind: ConflictKind;
  /** 報告の見出しになる対象（URL やファイル）。 */
  subject: string;
  reason: string;
  hint: string;
  /** 解決のために落とすページの source。 */
  drop?: string;
  /** 残すページの source。 */
  keep?: string;
}

/** 衝突に対する扱い。 */
export type ConflictAction = "error" | "skip" | "warn";

/** 衝突判定に使うページの最小情報。Astro の型を持ち込まない。 */
export interface PageRef {
  /** ページの出どころ（`entry.filePath` か `entry.id`）。 */
  source: string;
  slug: string;
  url: string;
  language: string;
}

/**
 * ページ確定前に見つかった衝突を溜める。
 * loader はページの一覧を作る前に走るので、ここに預けて後でまとめて報告する。
 */
const pending = new Map<string, Conflict>();
const reported = new Set<string>();

export function recordConflict(conflict: Conflict): void {
  pending.set(conflictKey(conflict), conflict);
}

export function takeConflicts(): Conflict[] {
  const conflicts = [...pending.values()];
  pending.clear();
  return conflicts;
}

/**
 * 衝突をまとめて報告する。
 *
 * `error` が 1 つでもあれば、全部並べて投げる。それ以外は警告し、
 * `skip` の分だけ `drop` を返す（呼び出し側がそのページを除外する）。
 */
export function reportConflicts(
  conflicts: Conflict[],
  decide: (conflict: Conflict) => ConflictAction,
): Set<string> {
  const dropped = new Set<string>();
  if (conflicts.length === 0) return dropped;

  const errors: Conflict[] = [];

  for (const conflict of conflicts) {
    const action = decide(conflict);

    if (action === "error") {
      errors.push(conflict);
      continue;
    }

    if (action === "skip" && conflict.drop) dropped.add(conflict.drop);

    const key = conflictKey(conflict);
    if (reported.has(key)) continue;
    reported.add(key);
    console.warn(formatConflict(conflict, action));
  }

  if (errors.length > 0) {
    throw new Error(
      [
        ...errors.map((conflict) => formatConflict(conflict, "error")),
        '衝突を無視して続行するなら content.conflicts.mode を "skip" にしてください。',
      ].join("\n\n"),
    );
  }

  return dropped;
}

/**
 * ページの URL がシステムのパスや言語のプレフィックスと衝突していないか。
 *
 * `systemPath` を差し替えられるので、ファイルシステムを見ずにテストできる。
 */
export function detectPageConflicts(
  pages: PageRef[],
  options: {
    defaultLanguage: string;
    systemPath?: (urlPath: string) => string | undefined;
  },
): Conflict[] {
  const systemPath = options.systemPath ?? ((urlPath: string) => findSystemPath(urlPath)?.origin);
  const languages = new Set(
    pages.map((page) => page.language).filter((language) => language !== options.defaultLanguage),
  );
  const conflicts: Conflict[] = [];

  for (const page of pages) {
    const origin = systemPath(`/${page.slug}`);

    if (origin) {
      conflicts.push({
        kind: "system-path",
        subject: page.url,
        reason: `システムのパス /${page.slug} と衝突しています（${origin}）`,
        hint: "ファイル名を変えるか、.contentignore で除外してください。",
        drop: page.source,
      });
      continue;
    }

    if (page.language === options.defaultLanguage && languages.has(page.slug)) {
      conflicts.push({
        kind: "language-prefix",
        subject: page.url,
        reason: `言語コード ${page.slug} は /${page.slug}/ を言語のプレフィックスとして使っています`,
        hint: "ファイル名を変えるか、site.languages を見直してください。",
        drop: page.source,
      });
    }
  }

  return conflicts;
}

export function formatConflict(conflict: Conflict, action: ConflictAction): string {
  const label = action === "error" ? "エラー" : action === "skip" ? "スキップ" : "警告";

  return [
    `[content] ${label}: ${conflict.subject}`,
    `  種別: ${conflict.kind}`,
    `  理由: ${conflict.reason}`,
    ...(conflict.keep ? [`  採用: ${conflict.keep}`] : []),
    ...(conflict.drop && action !== "warn" ? [`  除外: ${conflict.drop}`] : []),
    `  対処: ${conflict.hint}`,
  ].join("\n");
}

function conflictKey(conflict: Conflict): string {
  return [conflict.kind, conflict.subject, conflict.reason, conflict.drop ?? ""].join("\u0000");
}
