import type { PageDates } from "../content/dates";
import {
  pageDates,
  pageInfo,
  type ContentPageEntry,
  type LinkPageEntry,
  type PageEntry,
} from "../content/pages";
import { sectionLabel } from "../content/sections";
import { buildJsonLd } from "../output/jsonld";
import { homeDiscordEmbed } from "../output/discord";
import { oembedPath } from "../output/oembed";
import { pageOgPath } from "../og";
import { absoluteUrl, SITE_DESCRIPTION, SITE_NAME } from "./index";
import { resolvePageMetadata, type PageMetadata } from "./index";
import { isPublished } from "./visibility";

/** Layout に渡すページの記述。ページ側で組み立て、Layout は描くだけにする。 */
export interface PageDescriptor {
  kind: "index" | "page" | "404";
  metadata: PageMetadata;
  jsonLd?: Record<string, unknown>;
  /** Discord の Component Embed。トップだけ。 */
  discordEmbed?: Record<string, unknown>;
  /** `<body>` に出すページ固有の属性。 */
  page?: {
    slug: string;
    format: string;
    source?: string;
  };
}

export async function articleDescriptor(entry: ContentPageEntry): Promise<PageDescriptor> {
  const title = pageInfo(entry).title;
  const visibility = pageInfo(entry).visibility;
  const format = pageInfo(entry).format;
  const source = pageInfo(entry).source;
  const section = source ? sectionLabel(source) : undefined;
  const isSlashPage = source === "slashpages";
  const fallbackSection = isSlashPage ? undefined : section;
  const fallback = fallbackSection
    ? `「${title}」は ${SITE_NAME} の ${fallbackSection} ページです。`
    : `「${title}」は ${SITE_NAME} のページです。`;
  const description = pageInfo(entry).summary ?? fallback;
  const dates = await pageDates(entry);
  const sources = entry.data.sources;

  const metadata = resolvePageMetadata({
    title,
    description,
    canonicalPath: pageInfo(entry).path,
    noindex: visibility.noindex,
    ogType: isSlashPage ? "website" : "article",
    ogImage: pageOgPath(entry),
    ogImageAlt: `${SITE_NAME} — ${title}`,
    source: isSlashPage ? undefined : section,
    rawHref: isPublished(visibility) ? pageInfo(entry).sourcePath : undefined,
    rawType: format === "cosense" ? "text/plain" : "text/markdown",
    sources,
    publishedTime: dates.created,
    modifiedTime: dates.updated,
    oembed: absoluteUrl(oembedPath(pageInfo(entry).path)),
  });

  const jsonLd = buildJsonLdIfIndexable(metadata, {
    title,
    description,
    dates,
    section: isSlashPage ? undefined : section,
    image: metadata.openGraph?.image,
    sources,
  });

  return {
    kind: "page",
    metadata,
    jsonLd,
    page: { slug: pageInfo(entry).slug, format, source: source || undefined },
  };
}

/**
 * `.ln`（リンクページ）の記述。
 *
 * 見出しはページ自身の名前で、移動先は本文のリンクとして出る。
 * 本文が無いので Article の JSON-LD も OG 画像も出さず、canonical も
 * 持たせず `noindex` にする。ページそのものではなく、移動先への案内だから。
 */
export function linkDescriptor(entry: LinkPageEntry, target: PageEntry): PageDescriptor {
  const info = pageInfo(entry);
  const targetInfo = pageInfo(target);

  const metadata = resolvePageMetadata({
    title: info.title,
    description: `「${targetInfo.title}」への案内ページです。`,
    noindex: true,
    ogType: "website",
    ogImageAlt: `${SITE_NAME} — ${info.title}`,
  });

  return {
    kind: "page",
    metadata,
    page: {
      slug: info.slug,
      format: "link",
      source: info.source || undefined,
    },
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

/**
 * トップとその並び順違いの一覧ページの記述。
 *
 * 同じページ集合を別の順序で見せるだけなので、canonical はそれぞれの URL に置く。
 * ランダム順だけは再現性が無いので `noindex` にする。
 */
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
    kind: "index",
    metadata,
    discordEmbed: options.discordEmbed ? homeDiscordEmbed() : undefined,
    jsonLd: buildJsonLdIfIndexable(metadata, {
      title,
      description,
    }),
  };
}

export function notFoundDescriptor(): PageDescriptor {
  return {
    kind: "404",
    metadata: resolvePageMetadata({
      title: "404 Not Found",
      description: "ページが見つかりませんでした",
      noindex: true,
      ogType: "website",
      ogImageAlt: SITE_NAME,
    }),
  };
}

function buildJsonLdIfIndexable(
  metadata: PageMetadata,
  input: {
    title: string;
    description: string;
    dates?: PageDates;
    section?: string;
    image?: string;
    sources?: string[];
  },
): Record<string, unknown> | undefined {
  if (!metadata.canonical || metadata.noindex) return undefined;

  return buildJsonLd({
    title: input.title,
    description: input.description,
    url: metadata.canonical,
    kind: metadata.openGraph?.type ?? "website",
    dates: input.dates,
    section: input.section,
    image: input.image,
    sources: input.sources,
  });
}
