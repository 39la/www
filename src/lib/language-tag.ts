/**
 * 言語タグ（BCP 47）の判定。
 *
 * 言語の一覧は持たない。`Intl` の ICU データに「実在する言語として
 * 補完できるか」を判定させ、表示名・OGP locale・組版の系統も同じデータから引く。
 */

/** 縦組みではなく、和文寄りの組版にする文字体系。 */
const CJK_SCRIPTS = new Set(["Jpan", "Hani", "Hant", "Hans", "Hang", "Kore", "Kana", "Hira"]);

/** 言語タグだが「特定の言語」ではないもの。 */
const NON_LANGUAGES = new Set(["und", "mul", "zxx"]);

/**
 * 実在する言語タグなら正規化した文字列を返す。
 *
 * `js` や `em` のような未割当の 2 文字は、`maximize()` しても script / region が
 * 補完されないので弾ける。これで `p5.js.csn` を言語と誤認しない。
 */
export function canonicalLanguageTag(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  // `zh_hant` や `en.` のような形は BCP 47 ではない。
  if (trimmed.includes("_") || trimmed.includes(".")) return undefined;

  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(trimmed);
  } catch {
    return undefined;
  }

  const language = locale.language;
  if (language.length < 2 || language.length > 3) return undefined;
  if (NON_LANGUAGES.has(language)) return undefined;

  const maximized = locale.maximize();
  if (!maximized.script && !maximized.region) return undefined;

  return locale.toString();
}

/**
 * ファイル名のベース（拡張子を除いたもの）から言語を切り出す。
 *
 * 最後の `.` 以降が **設定された言語** のときだけ言語として扱う。
 * `site.languages` を明示するのは、`OpenFront.io` や `saqu.la` のような
 * ドメイン名、`roadmap.sh` の `sh`（`sr-Latn` に正規化される）を
 * 言語と誤認しないため。`Intl` だけでは意図を区別できない。
 */
export function splitLanguageSuffix(
  base: string,
  languages: readonly string[],
): { name: string; language: string } {
  const fallback = languages[0] ?? "ja";
  const dot = base.lastIndexOf(".");

  if (dot > 0) {
    const language = canonicalLanguageTag(base.slice(dot + 1));
    if (language && languages.includes(language)) {
      return { name: base.slice(0, dot), language };
    }
  }

  return { name: base, language: fallback };
}

/** URL の言語プレフィックス。既定言語は空。 */
export function languagePathPrefix(language: string, fallback: string): string {
  return language === fallback ? "" : `/${language}`;
}

/** 言語の表示名。既定言語の名前で出す（`en` → 英語）。 */
export function languageDisplayName(language: string, displayIn: string): string {
  const tag = canonicalLanguageTag(language) ?? language;

  try {
    return new Intl.DisplayNames([displayIn], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/** OGP の `og:locale`（`en_US` 形式）。script は表現できないので region だけ使う。 */
export function openGraphLocale(language: string): string {
  const tag = canonicalLanguageTag(language) ?? language;

  try {
    const maximized = new Intl.Locale(tag).maximize();
    return maximized.region
      ? `${maximized.language}_${maximized.region.toUpperCase()}`
      : maximized.language;
  } catch {
    return tag;
  }
}

/** 組版の系統。CJK だけ和文寄りにする。 */
export function typographyScript(language: string): "cjk" | "latin" {
  const tag = canonicalLanguageTag(language) ?? language;

  try {
    const script = new Intl.Locale(tag).maximize().script;
    return script && CJK_SCRIPTS.has(script) ? "cjk" : "latin";
  } catch {
    return "latin";
  }
}
