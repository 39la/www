import type { Language } from "../language";
import {
  getFeedPages,
  pageDates,
  pageLanguage,
  pageSummary,
  pageTitle,
  type PageEntry,
} from "../pages";
import { absoluteUrl, pageUrl, SITE_AUTHOR, SITE_DESCRIPTION, SITE_NAME } from "../site";
import { escapeXml } from "./xml";

/** フィードの種類。 */
export type FeedKind = "rss" | "atom" | "json";

/** 1 フィードに載せる最大件数。 */
export const FEED_LIMIT = 50;

const FEED_FILES: Record<FeedKind, string> = {
  rss: "feed.xml",
  atom: "atom.xml",
  json: "feed.json",
};

const FEED_TYPES: Record<FeedKind, string> = {
  rss: "application/rss+xml",
  atom: "application/atom+xml",
  json: "application/feed+json",
};

export interface FeedItem {
  /** 変化しない識別子。URL をそのまま使う。 */
  id: string;
  url: string;
  title: string;
  summary: string;
  language: Language;
  created?: string;
  updated: string;
}

export interface Feed {
  title: string;
  description: string;
  homeUrl: string;
  items: FeedItem[];
  /**
   * 全 item が同じ言語のときだけ入る。
   * RSS の `<language>` と JSON Feed の `language` はフィード単位でしか持てないので、
   * 混在しているときは省略する（Atom は entry ごとに `xml:lang` を出す）。
   */
  language?: Language;
}

export function feedPath(kind: FeedKind): string {
  return `/${FEED_FILES[kind]}`;
}

export function feedContentType(kind: FeedKind): string {
  return `${FEED_TYPES[kind]}; charset=utf-8`;
}

/**
 * 全言語をまとめたフィード。
 *
 * 日付が取れないページは載せない（Atom は entry の `updated` が必須で、
 * ビルド時刻で埋めると内容と関係ない日付になるため）。
 */
export async function getFeed(): Promise<Feed> {
  const pages = await getFeedPages();
  const items = (await Promise.all(pages.map(toItem)))
    .filter((item): item is FeedItem => Boolean(item))
    .sort(
      (a, b) =>
        Date.parse(b.updated) - Date.parse(a.updated) || a.title.localeCompare(b.title, "ja"),
    )
    .slice(0, FEED_LIMIT);

  return {
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    homeUrl: absoluteUrl("/"),
    items,
    language: uniformLanguage(items),
  };
}

function uniformLanguage(items: FeedItem[]): Language | undefined {
  const languages = new Set(items.map((item) => item.language));
  return languages.size === 1 ? [...languages][0] : undefined;
}

async function toItem(entry: PageEntry): Promise<FeedItem | undefined> {
  const dates = await pageDates(entry);
  if (!dates.updated) return undefined;

  return {
    id: pageUrl(entry),
    url: pageUrl(entry),
    title: pageTitle(entry),
    summary: pageSummary(entry) ?? "",
    language: pageLanguage(entry),
    created: dates.created,
    updated: dates.updated,
  };
}

/** RSS 2.0。 */
export function renderRss(feed: Feed): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${escapeXml(feed.title)}</title>`,
    `    <link>${escapeXml(feed.homeUrl)}</link>`,
    `    <description>${escapeXml(feed.description)}</description>`,
    ...(feed.language ? [`    <language>${feed.language}</language>`] : []),
    `    <atom:link href="${escapeXml(feedUrl("rss"))}" rel="self" type="${FEED_TYPES.rss}"/>`,
    ...feed.items.map(renderRssItem),
    "  </channel>",
    "</rss>",
    "",
  ];

  return lines.join("\n");
}

function renderRssItem(item: FeedItem): string {
  return [
    "    <item>",
    `      <title>${escapeXml(item.title)}</title>`,
    `      <link>${escapeXml(item.url)}</link>`,
    `      <guid isPermaLink="true">${escapeXml(item.id)}</guid>`,
    `      <pubDate>${new Date(item.created ?? item.updated).toUTCString()}</pubDate>`,
    ...(item.summary ? [`      <description>${escapeXml(item.summary)}</description>`] : []),
    "    </item>",
  ].join("\n");
}

/** Atom 1.0。 */
export function renderAtom(feed: Feed): string {
  // フィード全体の updated は必須。空ならエポックで埋める（内容は空なので実害がない）。
  const updated = feed.items[0]?.updated ?? new Date(0).toISOString();
  const feedLang = feed.language ? ` xml:lang="${feed.language}"` : "";

  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<feed xmlns="http://www.w3.org/2005/Atom"${feedLang}>`,
    `  <id>${escapeXml(feed.homeUrl)}</id>`,
    `  <title>${escapeXml(feed.title)}</title>`,
    `  <subtitle>${escapeXml(feed.description)}</subtitle>`,
    `  <updated>${updated}</updated>`,
    `  <link rel="self" type="${FEED_TYPES.atom}" href="${escapeXml(feedUrl("atom"))}"/>`,
    `  <link rel="alternate" type="text/html" href="${escapeXml(feed.homeUrl)}"/>`,
    `  <author><name>${escapeXml(SITE_AUTHOR)}</name></author>`,
    ...feed.items.map((item) => renderAtomEntry(item, feed)),
    "</feed>",
    "",
  ];

  return lines.join("\n");
}

function renderAtomEntry(item: FeedItem, feed: Feed): string {
  // フィード全体の言語が決まっていないときだけ、entry 側で言語を明示する。
  const entryLang = feed.language ? "" : ` xml:lang="${item.language}"`;

  return [
    `  <entry${entryLang}>`,
    `    <id>${escapeXml(item.id)}</id>`,
    `    <title>${escapeXml(item.title)}</title>`,
    `    <link rel="alternate" type="text/html" href="${escapeXml(item.url)}"/>`,
    ...(item.created ? [`    <published>${item.created}</published>`] : []),
    `    <updated>${item.updated}</updated>`,
    ...(item.summary ? [`    <summary>${escapeXml(item.summary)}</summary>`] : []),
    "  </entry>",
  ].join("\n");
}

/** JSON Feed 1.1。 */
export function renderJsonFeed(feed: Feed): string {
  return `${JSON.stringify(
    {
      version: "https://jsonfeed.org/version/1.1",
      title: feed.title,
      home_page_url: feed.homeUrl,
      feed_url: feedUrl("json"),
      description: feed.description,
      ...(feed.language ? { language: feed.language } : {}),
      items: feed.items.map((item) => ({
        id: item.id,
        url: item.url,
        title: item.title,
        summary: item.summary || undefined,
        language: item.language,
        date_published: item.created,
        date_modified: item.updated,
      })),
    },
    null,
    2,
  )}\n`;
}

function feedUrl(kind: FeedKind): string {
  return absoluteUrl(feedPath(kind));
}
