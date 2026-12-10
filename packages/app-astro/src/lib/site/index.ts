import { getSite } from "./config";
import { OG_FALLBACK_PATH } from "../og/image";

/** astro.config.mjs の site と揃える。 */
const siteConfig = getSite();

export const SITE_URL = (import.meta.env.SITE || siteConfig.url).replace(/\/+$/, "");
export const SITE_NAME = siteConfig.name;
export const SITE_DESCRIPTION = siteConfig.description;
export const SITE_AUTHOR = siteConfig.author ?? siteConfig.name;
export const SITE_ME = siteConfig.me ?? [];
export const SITE_LICENSE = siteConfig.license;
export const SITE_TWITTER_SITE = siteConfig.twitter?.site;
export const SITE_TWITTER_CREATOR = siteConfig.twitter?.creator;
export const SITE_HOST = new URL(SITE_URL).host;

/**
 * サイトの言語。いまは日本語だけを扱う。
 * `<html lang>`、JSON-LD の `inLanguage`、フィードの言語に使う。
 */
export const SITE_LANGUAGE = "ja";

/** 現在のパッケージ API に渡すサイト情報。 */
export const siteInfo = {
  url: SITE_URL,
  name: SITE_NAME,
  description: SITE_DESCRIPTION,
  author: SITE_AUTHOR,
};

/** OGP の `og:locale`。 */
const SITE_OG_LOCALE = "ja_JP";

export function absoluteUrl(path: string): string {
  return new URL(path, `${SITE_URL}/`).href;
}

export type RawContentType = "text/plain" | "text/markdown";

export interface OpenGraph {
  type: "website" | "article";
  title: string;
  description: string;
  url: string;
  locale: string;
  image: string;
  imageAlt: string;
  section?: string;
  /** 記事の公開日時（ISO 8601）。 */
  publishedTime?: string;
  /** 記事の更新日時（ISO 8601）。 */
  modifiedTime?: string;
}

export interface PageMetadata {
  /** `<title>`。トップだけサイト名。 */
  title: string;
  /** `<meta name="description">`。 */
  description: string;
  noindex: boolean;
  canonical?: string;
  /** canonical があるページだけ。404 などでは undefined。 */
  openGraph?: OpenGraph;
  /** 生データを出すページだけ。 */
  raw?: { href: string; type: RawContentType };
  /** 元記事の URL。 */
  sources?: string[];
  /** Discord などの oEmbed discovery 用 URL。 */
  oembed?: string;
}

export interface MetadataInput {
  title: string;
  description: string;
  canonicalPath?: string;
  noindex: boolean;
  ogType: "website" | "article";
  ogImage?: string;
  ogImageAlt: string;
  source?: string;
  rawHref?: string;
  rawType?: RawContentType;
  sources?: string[];
  publishedTime?: string;
  modifiedTime?: string;
  /** oEmbed discovery を出す場合のエンドポイント URL。 */
  oembed?: string;
}

/** Layout の props から head に出すメタデータを組み立てる。 */
export function resolvePageMetadata(input: MetadataInput): PageMetadata {
  const canonical = input.canonicalPath ? absoluteUrl(input.canonicalPath) : undefined;
  const image = absoluteUrl(input.ogImage ?? OG_FALLBACK_PATH);

  return {
    title: input.title === SITE_NAME ? input.title : `${input.title} | ${SITE_NAME}`,
    description: input.description,
    noindex: input.noindex,
    canonical,
    openGraph: canonical
      ? {
          type: input.ogType,
          title: input.title,
          description: input.description,
          url: canonical,
          locale: SITE_OG_LOCALE,
          image,
          imageAlt: input.ogImageAlt,
          section: input.ogType === "article" ? input.source : undefined,
          publishedTime: input.ogType === "article" ? input.publishedTime : undefined,
          modifiedTime: input.ogType === "article" ? input.modifiedTime : undefined,
        }
      : undefined,
    raw: input.rawHref && input.rawType ? { href: input.rawHref, type: input.rawType } : undefined,
    sources: input.ogType === "article" ? input.sources : undefined,
    oembed: canonical ? input.oembed : undefined,
  };
}
