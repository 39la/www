import type { APIRoute } from "astro";
import { pageDates } from "../content/dates";
import { getPublishedPages, pageViewModel, type PageEntry } from "../content/pages";
import { absoluteUrl, SITE_AUTHOR, SITE_DESCRIPTION, SITE_LANGUAGE, SITE_NAME } from "../site";
import { escapeXml } from "./xml";

/** フィードの種類。 */
export type FeedKind = "rss" | "atom" | "json";

const FEED_LIMIT = 50;

const FEEDS: Record<FeedKind, { file: string; type: string }> = {
  rss: { file: "feed.xml", type: "application/rss+xml" },
  atom: { file: "atom.xml", type: "application/atom+xml" },
  json: { file: "feed.json", type: "application/feed+json" },
};

interface FeedItem {
  /** 変化しない識別子。URL をそのまま使う。 */
  id: string;
  url: string;
  title: string;
  summary: string;
  created?: string;
  updated: string;
}

interface Feed {
  title: string;
  description: string;
  homeUrl: string;
  items: FeedItem[];
}

export function feedPath(kind: FeedKind): string {
  return `/${FEEDS[kind].file}`;
}

export function feedContentType(kind: FeedKind): string {
  return `${FEEDS[kind].type}; charset=utf-8`;
}

/**
 * サイトのフィード。
 *
 * 日付が取れないページは載せない（Atom は entry の `updated` が必須で、
 * ビルド時刻で埋めると内容と関係ない日付になるため）。
 */
export async function getFeed(): Promise<Feed> {
  const pages = await getPublishedPages();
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
  };
}

async function toItem(entry: PageEntry): Promise<FeedItem | undefined> {
  const dates = await pageDates(entry);
  if (!dates.updated) return undefined;

  const view = pageViewModel(entry);

  return {
    id: view.url,
    url: view.url,
    title: view.title,
    summary: view.summary,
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
    `    <language>${SITE_LANGUAGE}</language>`,
    `    <atom:link href="${escapeXml(feedUrl("rss"))}" rel="self" type="${FEEDS.rss.type}"/>`,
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

  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${SITE_LANGUAGE}">`,
    `  <id>${escapeXml(feed.homeUrl)}</id>`,
    `  <title>${escapeXml(feed.title)}</title>`,
    `  <subtitle>${escapeXml(feed.description)}</subtitle>`,
    `  <updated>${updated}</updated>`,
    `  <link rel="self" type="${FEEDS.atom.type}" href="${escapeXml(feedUrl("atom"))}"/>`,
    `  <link rel="alternate" type="text/html" href="${escapeXml(feed.homeUrl)}"/>`,
    `  <author><name>${escapeXml(SITE_AUTHOR)}</name></author>`,
    ...feed.items.map(renderAtomEntry),
    "</feed>",
    "",
  ];

  return lines.join("\n");
}

function renderAtomEntry(item: FeedItem): string {
  return [
    "  <entry>",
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
      language: SITE_LANGUAGE,
      items: feed.items.map((item) => ({
        id: item.id,
        url: item.url,
        title: item.title,
        summary: item.summary || undefined,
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

/** `/feed.xml` などのエンドポイント。 */
export function feedEndpoint(kind: FeedKind, renderFeed: (feed: Feed) => string): APIRoute {
  return async () => {
    const feed = await getFeed();

    return new Response(renderFeed(feed), {
      headers: { "Content-Type": feedContentType(kind) },
    });
  };
}
