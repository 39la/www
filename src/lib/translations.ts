import { contentVersion } from "./content/version";
import { DEFAULT_LANGUAGE, type Language } from "./language";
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

    if (language === DEFAULT_LANGUAGE && key === "en") {
      throw new Error(
        "`en` は言語プレフィックスとして予約されています。日本語ページのslugには使えません。",
      );
    }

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
      throw new Error(`翻訳ページのディレクトリが揃っていません: ${set.key}`);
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
