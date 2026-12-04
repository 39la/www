import type { APIRoute } from "astro";
import { pageDates } from "@saqula/content/dates";
import { Feed as FeedWriter, type Item } from "feed";
import { getPublishedPages, pageDateSource, pageViewModel, type PageEntry } from "../content/pages";
import { respond } from "../http/response";
import { absoluteUrl, SITE_AUTHOR, SITE_DESCRIPTION, SITE_LANGUAGE, SITE_NAME } from "../site";

/** フィードの種類。 */
export type FeedKind = "rss" | "atom" | "json";

const FEED_LIMIT = 50;

const FEEDS = {
  rss: { file: "feed.xml", type: "application/rss+xml" },
  atom: { file: "atom.xml", type: "application/atom+xml" },
  json: { file: "feed.json", type: "application/feed+json" },
} as const satisfies Record<FeedKind, { file: string; type: string }>;

export interface FeedItem {
  /** 変化しない識別子。URL をそのまま使う。 */
  id: string;
  url: string;
  title: string;
  summary: string;
  created?: string;
  updated: string;
}

export interface Feed {
  title: string;
  description: string;
  homeUrl: string;
  items: FeedItem[];
}

function feedItems(feed: Feed): Item[] {
  return feed.items.map((item) => ({
    title: item.title,
    link: item.url,
    date: new Date(item.updated),
    published: item.created ? new Date(item.created) : undefined,
    description: item.summary || undefined,
  }));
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
  const dates = await pageDates(pageDateSource(entry));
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
  const updated = feed.items[0]?.updated ?? new Date(0).toISOString();
  const writer = new FeedWriter({
    title: feed.title,
    link: feed.homeUrl,
    description: feed.description,
    language: SITE_LANGUAGE,
    feed: feedUrl("rss"),
    updated: new Date(updated),
    generator: false,
  });

  for (const item of feedItems(feed)) writer.addItem(item);

  return writer.rss2();
}

/** Atom 1.0。 */
export function renderAtom(feed: Feed): string {
  const updated = feed.items[0]?.updated ?? new Date(0).toISOString();
  const writer = new FeedWriter({
    id: feed.homeUrl,
    title: feed.title,
    link: feed.homeUrl,
    description: feed.description,
    language: SITE_LANGUAGE,
    feed: feedUrl("atom"),
    updated: new Date(updated),
    author: { name: SITE_AUTHOR },
    generator: false,
  });

  for (const item of feedItems(feed)) writer.addItem(item);

  return writer.atom1();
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

    return respond(renderFeed(feed), {
      headers: { "Content-Type": feedContentType(kind) },
    });
  };
}
