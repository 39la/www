import { reportConflicts } from "./conflicts";
import { contentVersion } from "./content/version";
import type { Language } from "./language";
import {
  getRoutablePages,
  pageLanguage,
  pageSlug,
  pageSource,
  pageVisibility,
  type PageEntry,
} from "./pages";

export interface TranslationSet {
  key: string;
  entries: Partial<Record<Language, PageEntry>>;
}

let cache: { version: number; promise: Promise<Map<string, TranslationSet>> } | undefined;

/** ベースslugごとに翻訳をまとめ、重複やディレクトリ不一致を検証する。 */
export function getTranslationSets(): Promise<Map<string, TranslationSet>> {
  const version = contentVersion();
  if (cache?.version !== version) {
    cache = { version, promise: buildTranslationSets() };
  }
  return cache.promise;
}

async function buildTranslationSets(): Promise<Map<string, TranslationSet>> {
  const pages = await getRoutablePages();
  const sets = new Map<string, TranslationSet>();

  for (const entry of pages) {
    const key = pageSlug(entry);
    const language = pageLanguage(entry);
    const set = sets.get(key) ?? { key, entries: {} };
    set.entries[language] = entry;
    sets.set(key, set);
  }

  for (const set of sets.values()) {
    const sources = new Set(
      Object.values(set.entries)
        .filter((entry): entry is PageEntry => Boolean(entry))
        .map((entry) => pageSource(entry)),
    );

    if (sources.size > 1) {
      reportConflicts(
        [
          {
            kind: "translation-dir",
            subject: set.key,
            reason: `翻訳ページのディレクトリが揃っていません: ${set.key}`,
            hint: "翻訳は同じディレクトリ・同じベースファイル名で置いてください。",
          },
        ],
        () => "error",
      );
    }
  }

  return sets;
}

export async function getTranslationSet(entry: PageEntry): Promise<TranslationSet | undefined> {
  const sets = await getTranslationSets();
  return sets.get(pageSlug(entry));
}

/** hreflang に出す翻訳。同一 URL の重複は dedupe 済みなので、ここでは可視性だけを見る。 */
export function getAlternateEntries(set: TranslationSet | undefined): PageEntry[] {
  if (!set) return [];

  return Object.values(set.entries)
    .filter((entry): entry is PageEntry => Boolean(entry))
    .filter((entry) => {
      const visibility = pageVisibility(entry);
      return visibility.build && visibility.links === "resolve" && !visibility.noindex;
    });
}
