import { DEFAULT_LANGUAGE, type Language } from "../language";
import { pageLanguage, pageSlug, pageTitle, pageVisibility, type PageEntry } from "../pages";

interface LanguageIndex {
  targets: Map<string, PageEntry>;
}

export interface PageIndex {
  find(title: string, language: Language): PageEntry | undefined;
}

/** getPages() が返す配列は version ごとに同じなので、配列をキーに使い回す。 */
const indexes = new WeakMap<PageEntry[], PageIndex>();

export function getPageIndex(pages: PageEntry[]): PageIndex {
  let index = indexes.get(pages);
  if (!index) {
    index = createPageIndex(pages);
    indexes.set(pages, index);
  }
  return index;
}

function createPageIndex(pages: PageEntry[]): PageIndex {
  const byLanguage = new Map<Language, LanguageIndex>();

  for (const page of pages) {
    if (!pageVisibility(page).build) continue;

    const language = pageLanguage(page);
    const index = byLanguage.get(language) ?? { targets: new Map<string, PageEntry>() };

    addKey(index, pageTitle(page).toLowerCase(), page);
    addKey(index, pageSlug(page).toLowerCase(), page);
    byLanguage.set(language, index);
  }

  return {
    find(title, language) {
      const key = title.toLowerCase();
      const current = byLanguage.get(language);

      if (current?.targets.has(key)) return current.targets.get(key);

      if (language !== DEFAULT_LANGUAGE) {
        return byLanguage.get(DEFAULT_LANGUAGE)?.targets.get(key);
      }

      return undefined;
    },
  };
}

function addKey(index: LanguageIndex, key: string, page: PageEntry): void {
  const existing = index.targets.get(key);
  if (existing && existing !== page) {
    console.warn(
      `[content] タイトルまたは slug が重複しています: ${key} (${pageLabel(existing)} と ${pageLabel(page)})`,
    );
  }
  index.targets.set(key, page);
}

function pageLabel(page: PageEntry): string {
  return page.filePath ?? page.id;
}
