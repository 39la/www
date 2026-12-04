import { pageDates, type PageDates } from "@saqula/content/dates";
import type { Graph } from "schema-dts";
import {
  pageDateSource,
  pageInfo,
  type ContentPageEntry,
  type LinkPageEntry,
  type PageEntry,
} from "../content/pages";
import { sectionLabel } from "@saqula/content/naming";
import { buildJsonLd } from "../output/jsonld";
import { homeDiscordEmbed, type DiscordComponentEmbed } from "../output/discord";
import { oembedPath } from "../output/oembed";
import { pageOgPath } from "../og";
import { absoluteUrl, SITE_DESCRIPTION, SITE_NAME } from "./index";
import { resolvePageMetadata, type PageMetadata } from "./index";
import { isPublished } from "./visibility";

/** Layout に渡すページの記述。ページ側で組み立て、Layout は描くだけにする。 */
export interface PageDescriptor {
  metadata: PageMetadata;
  jsonLd?: Graph;
  /** Discord の Component Embed。トップだけ。 */
  discordEmbed?: DiscordComponentEmbed;
  dates?: PageDates;
}

export async function articleDescriptor(entry: ContentPageEntry): Promise<PageDescriptor> {
  const info = pageInfo(entry);
  const isSlashPage = info.source === "slashpages";
  const section = isSlashPage || !info.source ? undefined : sectionLabel(info.source);
  const fallback = section
    ? `「${info.title}」は ${SITE_NAME} の ${section} ページです。`
    : `「${info.title}」は ${SITE_NAME} のページです。`;
  const dates = await pageDates(pageDateSource(entry));

  const metadata = resolvePageMetadata({
    title: info.title,
    description: info.summary ?? fallback,
    canonicalPath: info.path,
    noindex: info.visibility.noindex,
    ogType: isSlashPage ? "website" : "article",
    ogImage: pageOgPath(entry),
    ogImageAlt: `${SITE_NAME} — ${info.title}`,
    source: section,
    rawHref: isPublished(info.visibility) ? info.sourcePath : undefined,
    rawType: info.format === "cosense" ? "text/plain" : "text/markdown",
    sources: entry.data.sources,
    publishedTime: dates.created,
    modifiedTime: dates.updated,
    oembed: absoluteUrl(oembedPath(info.path)),
  });

  return { metadata, jsonLd: buildJsonLd(metadata), dates };
}

/**
 * `.ln`（リンクページ）の記述。本文が無いので Article の JSON-LD も OG 画像も出さず、
 * canonical も持たせず `noindex` にする。
 */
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
  /** canonical のパス。省略すると `/`。 */
  path?: string;
  /** `<title>` と OG のタイトル。省略するとサイト名。 */
  title?: string;
  description?: string;
  noindex?: boolean;
  /** oEmbed discovery を出すか。トップだけ true。 */
  oembed?: boolean;
  /** Discord Component Embed を出すか。トップだけ true。 */
  discordEmbed?: boolean;
}

/** トップとその並び順違いの一覧ページの記述。 */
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
    jsonLd: buildJsonLd(metadata),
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
