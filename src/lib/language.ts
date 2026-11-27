export const DEFAULT_LANGUAGE = "ja";

export const SUPPORTED_LANGUAGES = ["ja", "en"] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

const NON_DEFAULT_LANGUAGES = new Set<Language>(
  SUPPORTED_LANGUAGES.filter((language) => language !== DEFAULT_LANGUAGE),
);

/** ファイルIDの末尾が対応言語なら、その言語として扱う。 */
export function languageFromId(id: string): Language {
  const base = id.split("/").at(-1) ?? id;
  const dot = base.lastIndexOf(".");

  if (dot > 0) {
    const suffix = base.slice(dot + 1) as Language;
    if (NON_DEFAULT_LANGUAGES.has(suffix)) return suffix;
  }

  return DEFAULT_LANGUAGE;
}

/** 言語サフィックスを除いたベースslug。 */
export function baseSlugFromId(id: string): string {
  const base = id.split("/").at(-1) ?? id;
  const language = languageFromId(id);

  if (language === DEFAULT_LANGUAGE) return base;
  return base.slice(0, -(language.length + 1));
}

/** URLの言語プレフィックス。jaは空。 */
export function languagePrefix(language: Language): string {
  return language === DEFAULT_LANGUAGE ? "" : `/${language}`;
}

const LANGUAGE_LABELS: Record<Language, string> = {
  ja: "日本語",
  en: "English",
};

const LANGUAGE_LOCALES: Record<Language, string> = {
  ja: "ja_JP",
  en: "en_US",
};

/** 言語切り替えリンクの表示名。 */
export function languageLabel(language: Language): string {
  return LANGUAGE_LABELS[language];
}

/** OGPのlocale。 */
export function languageLocale(language: Language): string {
  return LANGUAGE_LOCALES[language];
}
