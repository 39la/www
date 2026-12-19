export interface SiteMeta {
  name: string;
  description: string;
  url: string;
  author: string;
  locale?: string;
  ogImage?: string;
}

export type SiteInfo = SiteMeta;

export function siteLocale(site: Pick<SiteMeta, "locale">): string {
  return site.locale ?? "ja";
}

export function openGraphLocale(locale: string): string {
  if (locale === "ja") return "ja_JP";
  if (locale === "en") return "en_US";
  const [language, region] = locale.split("-");
  if (language && region) return `${language}_${region.toUpperCase()}`;
  return locale;
}
