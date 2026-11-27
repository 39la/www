import { defaultLanguage, languages } from "./config";
import {
  languageDisplayName,
  languagePathPrefix,
  openGraphLocale,
  splitLanguageSuffix,
  typographyScript,
} from "./language-tag";

/**
 * 接尾辞のないファイルの言語。`site.languages` の先頭。
 * 接尾辞として扱うのは `site.languages` に並べた言語だけ。
 */
export const DEFAULT_LANGUAGE = defaultLanguage;

/** 言語タグ（BCP 47）。既定言語以外は `foo.en.md` のように接尾辞で表す。 */
export type Language = string;

/** ファイル ID を「言語サフィックスを除いた名前」と「言語」に分ける。 */
export function parsePageId(id: string): { name: string; language: Language } {
  const base = id.split("/").at(-1) ?? id;
  return splitLanguageSuffix(base, languages);
}

/** 言語サフィックスを除いた名前。 */
export function baseSlugFromId(id: string): string {
  return parsePageId(id).name;
}

/** ファイル ID の言語。接尾辞が実在する言語タグのときだけ採用する。 */
export function languageFromId(id: string): Language {
  return parsePageId(id).language;
}

/** URL の言語プレフィックス。既定言語は空。 */
export function languagePrefix(language: Language): string {
  return languagePathPrefix(language, DEFAULT_LANGUAGE);
}

/** 言語切り替えリンクの表示名（既定言語で表記）。 */
export function languageLabel(language: Language): string {
  return languageDisplayName(language, DEFAULT_LANGUAGE);
}

/** OGP の locale。 */
export function languageLocale(language: Language): string {
  return openGraphLocale(language);
}

/** 組版の系統。CJK だけ和文寄りの CSS にする。 */
export function languageScript(language: Language): "cjk" | "latin" {
  return typographyScript(language);
}
