import { pageOgPath, pageDetails } from "../content/page";
import type { Page } from "../content/loader";
import type { PageDates } from "../content/dates";
import { sectionLabel } from "../content/metadata";
import type { SiteInfo } from "../site";
import { homeDiscordEmbed, type DiscordComponentEmbed } from "./discord";
import { buildJsonLd, type JsonLdInput } from "./jsonld";
import { oembedPath } from "./oembed";
import { openGraphLocale, siteLocale } from "../site";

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
  publishedTime?: string;
  modifiedTime?: string;
}

export interface PageMetadata {
  title: string;
  description: string;
  noindex: boolean;
  canonical?: string;
  openGraph?: OpenGraph;
  raw?: { href: string; type: RawContentType };
  sources?: string[];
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
  oembed?: string;
}

function absolute(site: SiteInfo, pathname: string): string {
  return new URL(pathname, `${site.url}/`).href;
}

export function resolvePageMetadata(site: SiteInfo, input: MetadataInput): PageMetadata {
  const canonical = input.canonicalPath ? absolute(site, input.canonicalPath) : undefined;
  const image = absolute(site, input.ogImage ?? site.ogImage ?? "/og.webp");

  return {
    title: input.title === site.name ? input.title : `${input.title} | ${site.name}`,
    description: input.description,
    noindex: input.noindex,
    canonical,
    openGraph: canonical
      ? {
          type: input.ogType,
          title: input.title,
          description: input.description,
          url: canonical,
          locale: openGraphLocale(siteLocale(site)),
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

export interface PageDescriptor {
  metadata: PageMetadata;
  jsonLd?: Record<string, unknown>;
  discordEmbed?: DiscordComponentEmbed;
  dates?: PageDates;
}

function jsonLdOf(
  site: SiteInfo,
  metadata: PageMetadata,
  input: Omit<JsonLdInput, "title" | "description" | "url" | "kind">,
): Record<string, unknown> {
  const openGraph = metadata.openGraph;

  return buildJsonLd(
    {
      title: openGraph?.title ?? metadata.title,
      description: metadata.description,
      url: metadata.canonical ?? absolute(site, "/"),
      kind: openGraph?.type === "article" ? "article" : "website",
      ...input,
    },
    site,
  );
}

export interface DescriptorCopy {
  article(input: { title: string; siteName: string }): string;
  articleWithSection(input: { title: string; siteName: string; section: string }): string;
  link(input: { title: string; targetTitle: string }): string;
  notFoundTitle: string;
  notFoundDescription: string;
}

export const DEFAULT_DESCRIPTOR_COPY: DescriptorCopy = {
  article: ({ title, siteName }) => `「${title}」は ${siteName} のページです。`,
  articleWithSection: ({ title, siteName, section }) =>
    `「${title}」は ${siteName} の ${section} ページです。`,
  link: ({ targetTitle }) => `「${targetTitle}」への案内ページです。`,
  notFoundTitle: "404 Not Found",
  notFoundDescription: "ページが見つかりませんでした",
};

export interface DescriptorOptions {
  /** slash ページとして扱う section。null で無効。省略時は "slashpages"。 */
  slashSection?: string | null;
  copy?: Partial<DescriptorCopy>;
}

function descriptorCopy(options?: DescriptorOptions): DescriptorCopy {
  return { ...DEFAULT_DESCRIPTOR_COPY, ...options?.copy };
}

export function articleDescriptor(
  page: Page,
  site: SiteInfo,
  options?: DescriptorOptions,
): PageDescriptor {
  const details = pageDetails(page);
  const slashSection = options?.slashSection === undefined ? "slashpages" : options.slashSection;
  const isSlashPage = slashSection !== null && details.section === slashSection;
  const section = details.section && !isSlashPage ? sectionLabel(details.section) : undefined;
  const copy = descriptorCopy(options);
  const fallback = section
    ? copy.articleWithSection({ title: details.title, siteName: site.name, section })
    : copy.article({ title: details.title, siteName: site.name });

  const metadata = resolvePageMetadata(site, {
    title: details.title,
    description: details.summary || fallback,
    canonicalPath: details.path,
    noindex: details.visibility.noindex,
    ogType: isSlashPage ? "website" : "article",
    ogImage: pageOgPath(page),
    ogImageAlt: `${site.name} — ${details.title}`,
    source: section,
    rawHref: details.visibility.build ? details.sourcePath : undefined,
    rawType: details.format === "cosense" ? "text/plain" : "text/markdown",
    sources: details.sources,
    publishedTime: details.dates.created,
    modifiedTime: details.dates.updated,
    oembed: absolute(site, oembedPath(details.path)),
  });

  return {
    metadata,
    jsonLd: jsonLdOf(site, metadata, {
      section,
      image: metadata.openGraph?.image,
      sources: details.sources,
      created: details.dates.created,
      updated: details.dates.updated,
    }),
    dates: details.dates,
  };
}

export function linkDescriptor(
  page: Page,
  target: Page,
  site: SiteInfo,
  options?: DescriptorOptions,
): PageDescriptor {
  const details = pageDetails(page);
  const targetDetails = pageDetails(target);

  return {
    metadata: resolvePageMetadata(site, {
      title: details.title,
      description: descriptorCopy(options).link({
        title: details.title,
        targetTitle: targetDetails.title,
      }),
      noindex: true,
      ogType: "website",
      ogImageAlt: `${site.name} — ${details.title}`,
    }),
    dates: details.dates,
  };
}

export interface IndexDescriptorOptions {
  path?: string;
  title?: string;
  description?: string;
  noindex?: boolean;
  oembed?: boolean;
  discordEmbed?: boolean;
}

export function indexDescriptor(
  site: SiteInfo,
  options: IndexDescriptorOptions = {},
): PageDescriptor {
  const path = options.path ?? "/";
  const title = options.title ?? site.name;
  const description = options.description ?? site.description;

  const metadata = resolvePageMetadata(site, {
    title,
    description,
    canonicalPath: path,
    noindex: options.noindex ?? false,
    ogType: "website",
    ogImageAlt: `${site.name} — ${description}`,
    oembed: options.oembed ? absolute(site, oembedPath(path)) : undefined,
  });

  return {
    metadata,
    discordEmbed: options.discordEmbed ? homeDiscordEmbed(site) : undefined,
    jsonLd: buildJsonLd(
      {
        title,
        description,
        url: absolute(site, path),
        kind: "website",
      },
      site,
    ),
  };
}

export function notFoundDescriptor(site: SiteInfo, options?: DescriptorOptions): PageDescriptor {
  const copy = descriptorCopy(options);
  return {
    metadata: resolvePageMetadata(site, {
      title: copy.notFoundTitle,
      description: copy.notFoundDescription,
      noindex: true,
      ogType: "website",
      ogImageAlt: site.name,
    }),
  };
}
