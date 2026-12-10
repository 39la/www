import type { Graph } from "schema-dts";
import { buildJsonLd, oembedPath, sectionLabel } from "@saqula/app-core";
import {
  pageInfo,
  type ContentPageEntry,
  type LinkPageEntry,
  type PageEntry,
} from "../content/pages";
import { homeDiscordEmbed, type DiscordComponentEmbed } from "../output/discord";
import { pageOgPath } from "../og";
import {
  absoluteUrl,
  resolvePageMetadata,
  siteInfo,
  SITE_DESCRIPTION,
  SITE_NAME,
  type PageMetadata,
} from "./index";
import { isPublished } from "./visibility";

export interface PageDescriptor {
  metadata: PageMetadata;
  jsonLd?: Graph;
  discordEmbed?: DiscordComponentEmbed;
  dates?: { created?: string; updated?: string };
}

function jsonLdOf(
  metadata: PageMetadata,
  info: ReturnType<typeof pageInfo>,
  section: string | undefined,
): Graph {
  const openGraph = metadata.openGraph;

  return buildJsonLd(
    {
      title: openGraph?.title ?? metadata.title,
      description: metadata.description,
      url: metadata.canonical ?? absoluteUrl("/"),
      kind: openGraph?.type === "article" ? "article" : "website",
      section,
      image: openGraph?.image,
      sources: info.sources,
      created: info.dates.created,
      updated: info.dates.updated,
    },
    siteInfo,
  ) as unknown as Graph;
}

export async function articleDescriptor(entry: ContentPageEntry): Promise<PageDescriptor> {
  const info = pageInfo(entry);
  const isSlashPage = info.source === "slashpages";
  const section = isSlashPage || !info.source ? undefined : sectionLabel(info.source);
  const fallback = section
    ? `「${info.title}」は ${SITE_NAME} の ${section} ページです。`
    : `「${info.title}」は ${SITE_NAME} のページです。`;

  const metadata = resolvePageMetadata({
    title: info.title,
    description: info.summary || fallback,
    canonicalPath: info.path,
    noindex: info.visibility.noindex,
    ogType: isSlashPage ? "website" : "article",
    ogImage: pageOgPath(entry),
    ogImageAlt: `${SITE_NAME} — ${info.title}`,
    source: section,
    rawHref: isPublished(info.visibility) ? info.sourcePath : undefined,
    rawType: info.format === "cosense" ? "text/plain" : "text/markdown",
    sources: info.sources,
    publishedTime: info.dates.created,
    modifiedTime: info.dates.updated,
    oembed: absoluteUrl(oembedPath(info.path)),
  });

  return { metadata, jsonLd: jsonLdOf(metadata, info, section), dates: info.dates };
}

export function linkDescriptor(entry: LinkPageEntry, target: PageEntry): PageDescriptor {
  const info = pageInfo(entry);
  const targetInfo = pageInfo(target);

  return {
    metadata: resolvePageMetadata({
      title: info.title,
      description: `「${targetInfo.title}」への案内ページです。`,
      noindex: true,
      ogType: "website",
      ogImageAlt: `${SITE_NAME} — ${info.title}`,
    }),
  };
}

interface IndexDescriptorOptions {
  path?: string;
  title?: string;
  description?: string;
  noindex?: boolean;
  oembed?: boolean;
  discordEmbed?: boolean;
}

export function indexDescriptor(options: IndexDescriptorOptions = {}): PageDescriptor {
  const path = options.path ?? "/";
  const title = options.title ?? SITE_NAME;
  const description = options.description ?? SITE_DESCRIPTION;

  const metadata = resolvePageMetadata({
    title,
    description,
    canonicalPath: path,
    noindex: options.noindex ?? false,
    ogType: "website",
    ogImageAlt: `${SITE_NAME} — ${description}`,
    oembed: options.oembed ? absoluteUrl(oembedPath(path)) : undefined,
  });

  return {
    metadata,
    discordEmbed: options.discordEmbed ? homeDiscordEmbed() : undefined,
    jsonLd: buildJsonLd(
      {
        title,
        description,
        url: absoluteUrl(path),
        kind: "website",
      },
      siteInfo,
    ) as unknown as Graph,
  };
}

export function notFoundDescriptor(): PageDescriptor {
  return {
    metadata: resolvePageMetadata({
      title: "404 Not Found",
      description: "ページが見つかりませんでした",
      noindex: true,
      ogType: "website",
      ogImageAlt: SITE_NAME,
    }),
  };
}
