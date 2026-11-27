import { DEFAULT_LANGUAGE, languageLocale, type Language } from "../language";
import { SITE_NAME } from "../site";

export interface AlternateLink {
  language: Language;
  href: string;
}

export interface OpenGraph {
  type: "website" | "article";
  title: string;
  description: string;
  url: string;
  locale: string;
  alternateLocales: string[];
  image: string;
  imageAlt: string;
  section?: string;
}

export interface PageMetadata {
  /** `<title>`。トップだけサイト名。 */
  title: string;
  /** `<meta name="description">`。 */
  description: string;
  noindex: boolean;
  canonical?: string;
  alternates: AlternateLink[];
  xDefault?: string;
  /** canonical があるページだけ。404 などでは undefined。 */
  openGraph?: OpenGraph;
  /** `raw: true` のページだけ。 */
  raw?: { href: string; type: string };
}

export interface MetadataInput {
  /** `Astro.site`。未設定なら相対URLのまま出す。 */
  site?: URL;
  title: string;
  description: string;
  canonicalPath?: string;
  noindex: boolean;
  ogType: "website" | "article";
  ogImage?: string;
  ogImageAlt: string;
  language: Language;
  alternates: readonly AlternateLink[];
  source?: string;
  rawHref?: string;
  rawType?: string;
}

/** Layout の props から head に出すメタデータを組み立てる。 */
export function resolvePageMetadata(input: MetadataInput): PageMetadata {
  const absolute = (path: string) => (input.site ? new URL(path, input.site).href : path);

  const canonical = input.canonicalPath ? absolute(input.canonicalPath) : undefined;
  const alternates = input.alternates.map((alternate) => ({
    language: alternate.language,
    href: absolute(alternate.href),
  }));
  const xDefault =
    alternates.find((alternate) => alternate.language === DEFAULT_LANGUAGE)?.href ?? canonical;
  const image = absolute(input.ogImage ?? "/og.png");

  return {
    title: input.title === SITE_NAME ? input.title : `${input.title} | ${SITE_NAME}`,
    description: input.description,
    noindex: input.noindex,
    canonical,
    alternates,
    xDefault,
    openGraph: canonical
      ? {
          type: input.ogType,
          title: input.title,
          description: input.description,
          url: canonical,
          locale: languageLocale(input.language),
          alternateLocales: alternates
            .filter((alternate) => alternate.language !== input.language)
            .map((alternate) => languageLocale(alternate.language)),
          image,
          imageAlt: input.ogImageAlt,
          section: input.ogType === "article" ? input.source : undefined,
        }
      : undefined,
    raw: input.rawHref && input.rawType ? { href: input.rawHref, type: input.rawType } : undefined,
  };
}
