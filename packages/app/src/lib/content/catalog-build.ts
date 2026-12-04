import {
  detectPageConflicts,
  reportConflicts,
  takeConflicts,
  type Conflict,
  type PageRef,
} from "../routing/conflicts";
import { getContent, type DuplicateMode } from "../site/config";
import { PageCatalog, type CatalogPage } from "@saqula/content/catalog";
import { catalogPageOf } from "@saqula/content/describe-page";
import { entryPath, pageInfo, type PageEntry } from "./page-info";

/** ページ集合から、解決の唯一の索引を作る。 */
export function createPageCatalog(entries: readonly PageEntry[]): PageCatalog<PageEntry> {
  return new PageCatalog(entries.map(toCatalogPage));
}

function toCatalogPage(entry: PageEntry): CatalogPage<PageEntry> {
  const info = pageInfo(entry);
  return catalogPageOf(info, {
    id: entryPath(entry),
    entry,
    filePath: entryPath(entry),
    visibility: info.visibility,
  });
}

export function resolvePageSet(entries: PageEntry[]): PageEntry[] {
  const deduped = dedupePages(entries);
  const conflicts: Conflict[] = [
    ...takeConflicts(),
    ...deduped.conflicts,
    ...detectPageConflicts(deduped.entries.map(toPageRef)),
  ];

  const dropped = reportConflicts(conflicts, (conflict) =>
    conflict.kind === "duplicate-page"
      ? getContent().duplicates.mode === "error"
        ? "error"
        : "warn"
      : getContent().conflicts.mode === "error"
        ? "error"
        : "skip",
  );

  return deduped.entries.filter((entry) => !dropped.has(entryPath(entry)));
}

function toPageRef(entry: PageEntry): PageRef {
  const info = pageInfo(entry);

  return {
    source: entryPath(entry),
    slug: info.slug,
    url: info.path,
  };
}

function dedupePages(entries: PageEntry[]): { entries: PageEntry[]; conflicts: Conflict[] } {
  const groups = new Map<string, PageEntry[]>();

  for (const entry of entries) {
    const key = pageInfo(entry).routeSlug.toLowerCase();
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }

  if (groups.size === entries.length) return { entries, conflicts: [] };

  const conflicts: Conflict[] = [];
  const resolved = [...groups.values()].map((group) => {
    const first = group[0];
    return group.length === 1 && first ? first : resolveDuplicate(group, conflicts);
  });

  return { entries: resolved, conflicts };
}

function resolveDuplicate(group: PageEntry[], conflicts: Conflict[]): PageEntry {
  const sorted = [...group].sort((a, b) => entryPath(a).localeCompare(entryPath(b)));
  const { mode } = getContent().duplicates;

  const buildable = sorted.filter((entry) => pageInfo(entry).visibility.build);
  const candidates = buildable.length > 0 ? buildable : sorted;
  const winner = chooseByMode(candidates, mode);

  if (candidates.length < sorted.length) {
    for (const entry of sorted) {
      if (candidates.includes(entry)) continue;
      if (entry.body === winner.body) continue;
      console.warn(
        `[content] 非公開の重複ページを無視しました: ${entryPath(entry)} (${pageInfo(entry).path})`,
      );
    }
  }

  if (mode === "error") {
    if (candidates.length > 1) {
      conflicts.push({
        kind: "duplicate-page",
        subject: pageInfo(winner).path,
        reason: `同じ URL になるページが複数あります: ${candidates.map(entryPath).join(", ")}`,
        hint: "content.duplicates.mode で解決するか、ファイル名を変えてください。",
      });
    }
    return winner;
  }

  for (const entry of candidates) {
    if (entry === winner) continue;
    if (entry.body === winner.body && JSON.stringify(entry.data) === JSON.stringify(winner.data)) {
      continue;
    }

    conflicts.push({
      kind: "duplicate-page",
      subject: pageInfo(winner).path,
      reason: `同じ URL のページを 1 つに畳みました（${entryPath(entry)} は内容が違います）`,
      hint: "content.duplicates.mode の採用方針で選んでいます。ファイル名を変えると解消します。",
      keep: entryPath(winner),
      drop: entryPath(entry),
    });
  }

  return winner;
}

function chooseByMode(candidates: PageEntry[], mode: DuplicateMode): PageEntry {
  const first = candidates[0];
  if (!first) throw new Error("重複ページの候補がありません");

  const preferredCollection = mode === "prefer-cosense" ? "cosense" : "pages";
  return candidates.find((entry) => entry.collection === preferredCollection) ?? first;
}
