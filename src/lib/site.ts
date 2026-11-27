import { createHash } from "node:crypto";
import { site as siteConfig } from "./config";
import { OG_TEMPLATE_VERSION, OG_THEME } from "./og/theme";
import { DEFAULT_LANGUAGE } from "./language";
import {
  pageExtension,
  pageLanguage,
  pagePath,
  pageSection,
  pageSlugPath,
  pageTitle,
  type PageEntry,
} from "./pages";

/** astro.config.mjs の site と揃える。 */
export const SITE_URL = (import.meta.env.SITE || siteConfig.url).replace(/\/+$/, "");
export const SITE_NAME = siteConfig.name;
export const SITE_DESCRIPTION = siteConfig.description;
export const SITE_AUTHOR = siteConfig.author ?? siteConfig.name;
export const SITE_ME = siteConfig.me ?? [];
export const SITE_LICENSE = siteConfig.license;
export const SITE_HOST = new URL(SITE_URL).host;

export function absoluteUrl(path: string): string {
  return new URL(path, `${SITE_URL}/`).href;
}

export function pageUrl(entry: PageEntry): string {
  return absoluteUrl(pagePath(entry));
}

export function pageRawName(entry: PageEntry): string {
  const language = pageLanguage(entry);
  const languageSuffix = language === DEFAULT_LANGUAGE ? "" : `.${language}`;
  return `${pageSlugPath(entry)}${languageSuffix}.${pageExtension(entry)}`;
}

export function pageRawPath(entry: PageEntry): string {
  return `/raw/${pageRawName(entry)}`;
}

export function pageRawUrl(entry: PageEntry): string {
  return absoluteUrl(pageRawPath(entry));
}

/** `/foo/` の生データは `/foo/index.<ext>` に置く。 */
export function pageSourcePath(entry: PageEntry): string {
  return `${pagePath(entry)}index.${pageExtension(entry)}`;
}

export function pageSourceUrl(entry: PageEntry): string {
  return absoluteUrl(pageSourcePath(entry));
}

const OG_THEME_SIGNATURE = JSON.stringify(OG_THEME);

/**
 * OGP画像のファイル名。
 * タイトル・セクション・サイト情報・OGテーマが変わるとURLも変わる。
 * テンプレート自体を変えたときは `OG_TEMPLATE_VERSION` を上げる。
 */
export function pageOgName(entry: PageEntry): string {
  return createHash("sha1")
    .update(
      [
        OG_TEMPLATE_VERSION,
        OG_THEME_SIGNATURE,
        SITE_NAME,
        SITE_DESCRIPTION,
        SITE_HOST,
        entry.collection,
        entry.filePath ?? entry.id,
        pageTitle(entry),
        pageSection(entry),
      ].join(":"),
    )
    .digest("hex")
    .slice(0, 16);
}

export function pageOgPath(entry: PageEntry): string {
  return `/og/${pageOgName(entry)}.png`;
}
