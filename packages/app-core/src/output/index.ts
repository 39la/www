import { Feed as FeedWriter, type Item } from "feed";
import { trimSlashes } from "@saqula/content";
import { renderHeadersFile } from "./headers";
import type { Page } from "../content/loader";
import { siteLocale, type SiteInfo } from "../site";

export type { SiteInfo } from "../site";

const FEED_LIMIT = 50;
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export type FeedKind = "rss" | "atom" | "json";

const FEEDS = {
  rss: { file: "feed.xml", type: "application/rss+xml" },
  atom: { file: "atom.xml", type: "application/atom+xml" },
  json: { file: "feed.json", type: "application/feed+json" },
} as const satisfies Record<FeedKind, { file: string; type: string }>;

export function feedPath(kind: FeedKind): string {
  return `/${FEEDS[kind].file}`;
}

export function feedContentType(kind: FeedKind): string {
  return `${FEEDS[kind].type}; charset=utf-8`;
}

function absolute(site: SiteInfo, pathname: string): string {
  return new URL(pathname, `${site.url}/`).href;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeMarkdownText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/\*/g, "\\*")
    .replace(/_/g, "\\_")
    .replace(/\r?\n/g, " ");
}

const titleCollator = new Intl.Collator("ja");

function sortByTitle(pages: readonly Page[]): Page[] {
  return [...pages].sort((a, b) => titleCollator.compare(a.title, b.title));
}

function published(pages: readonly Page[]): Page[] {
  return pages.filter((page) => page.visibility.build);
}

interface FeedItem {
  id: string;
  url: string;
  title: string;
  summary: string;
  created?: string;
  updated: string;
}

function feedItems(pages: readonly Page[]): FeedItem[] {
  return published(pages)
    .filter((page): page is Page & { updated: string } => Boolean(page.updated))
    .map((page) => ({
      id: page.url,
      url: page.url,
      title: page.title,
      summary: page.summary,
      created: page.created,
      updated: page.updated,
    }))
    .sort(
      (a, b) =>
        Date.parse(b.updated) - Date.parse(a.updated) || a.title.localeCompare(b.title, "ja"),
    )
    .slice(0, FEED_LIMIT);
}

function feedWriter(site: SiteInfo, items: readonly FeedItem[], kind: "rss" | "atom") {
  const updated = items[0]?.updated ?? new Date(0).toISOString();
  return new FeedWriter({
    title: site.name,
    link: absolute(site, "/"),
    description: site.description,
    language: siteLocale(site),
    feed: absolute(site, kind === "rss" ? "/feed.xml" : "/atom.xml"),
    updated: new Date(updated),
    ...(kind === "atom" ? { id: absolute(site, "/"), author: { name: site.author } } : {}),
    generator: false,
  });
}

function toFeedItem(item: FeedItem): Item {
  return {
    title: item.title,
    link: item.url,
    date: new Date(item.updated),
    published: item.created ? new Date(item.created) : undefined,
    description: item.summary || undefined,
  };
}

export function renderFeeds(pages: readonly Page[], site: SiteInfo) {
  const items = feedItems(pages);

  const rss = feedWriter(site, items, "rss");
  const atom = feedWriter(site, items, "atom");
  for (const item of items) {
    rss.addItem(toFeedItem(item));
    atom.addItem(toFeedItem(item));
  }

  return {
    rss: rss.rss2(),
    atom: atom.atom1(),
    json: `${JSON.stringify(
      {
        version: "https://jsonfeed.org/version/1.1",
        title: site.name,
        home_page_url: absolute(site, "/"),
        feed_url: absolute(site, "/feed.json"),
        description: site.description,
        language: siteLocale(site),
        items: items.map((item) => ({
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
    )}\n`,
  };
}

export function renderSitemap(pages: readonly Page[], site: SiteInfo): string {
  const indexable = sortByTitle(pages).filter(
    (page) => page.visibility.build && !page.visibility.noindex,
  );
  const entries = indexable.map((page) => {
    const lastmod = page.updated ? `<lastmod>${escapeXml(page.updated)}</lastmod>` : "";
    return `  <url><loc>${escapeXml(page.url)}</loc>${lastmod}</url>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    `  <url><loc>${escapeXml(absolute(site, "/"))}</loc></url>`,
    ...entries,
    "</urlset>",
    "",
  ].join("\n");
}

export function renderRobots(site: SiteInfo): string {
  return ["User-agent: *", "Allow: /", "", `Sitemap: ${absolute(site, "/sitemap.xml")}`, ""].join(
    "\n",
  );
}

export function groupPagesBySection(pages: readonly Page[]): [string, Page[]][] {
  const groups = new Map<string, Page[]>();

  for (const page of sortByTitle(pages)) {
    const section = page.section || "pages";
    const group = groups.get(section) ?? [];
    group.push(page);
    groups.set(section, group);
  }

  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, "ja"));
}

export function renderLlms(pages: readonly Page[], site: SiteInfo): string {
  const entries = published(pages);
  const lines = [`# ${site.name}`, "", `> ${site.description}`, ""];
  lines.push("このファイルは LLM 向けのページ索引です。", "");

  for (const [section, group] of groupPagesBySection(entries)) {
    lines.push(`## ${section} (${group.length})`, "");
    for (const page of group) {
      const summary = page.summary.replace(/\r?\n/g, " ").trim();
      const suffix = summary ? `: ${summary}` : "";
      lines.push(`- [${escapeMarkdownText(page.title)}](<${page.url}>)${suffix}`);
    }
    lines.push("");
  }

  lines.push(
    "## Full text",
    "",
    `- [llms-full.txt](<${absolute(site, "/llms-full.txt")}>)`,
    "",
    "## Raw content",
    "",
    `- 各ページのソースは \`${site.url}/raw/<slug>.<ext>\` で取得できます（raw: true のページのみ）。`,
    "",
    "## Sitemap",
    "",
    `- [sitemap.xml](<${absolute(site, "/sitemap.xml")}>)`,
    "",
  );

  return lines.join("\n");
}

export function renderLlmsFull(pages: readonly Page[], site: SiteInfo): string {
  const entries = published(pages);
  const lines = [
    `# ${site.name}`,
    "",
    `> ${site.description}`,
    "",
    `Site: ${site.url}`,
    `Index: ${site.url}/llms.txt`,
    `Sitemap: ${site.url}/sitemap.xml`,
    "",
    "このファイルは全ページのソースを含みます。",
    "",
  ];

  for (const [section, group] of groupPagesBySection(entries)) {
    lines.push(`## ${section} (${group.length})`, "");
    for (const page of group) {
      lines.push(
        `Title: ${page.title}`,
        `URL: ${page.url}`,
        `Raw: ${page.sourceUrl}`,
        `Section: ${section}`,
        "",
        page.body.trim(),
        "",
        "---",
        "",
      );
    }
  }

  return lines.join("\n");
}

export function linkPreviews(pages: readonly Page[]) {
  const entries = new Map<string, { path: string; title: string; summary: string }>();

  for (const page of published(pages)) {
    if (page.visibility.links !== "resolve") continue;
    const path = trimSlashes(new URL(page.url).pathname) || "/";
    entries.set(path, { path, title: page.title, summary: page.summary });
  }

  return [...entries.values()].sort((a, b) => a.path.localeCompare(b.path, "ja"));
}

export function headersFile(): string {
  return renderHeadersFile();
}

export interface SecurityOptions {
  contact?: readonly string[];
  expires?: string;
  policy?: string;
  preferredLanguages?: readonly string[];
  canonical?: string;
}

function validDate(value: string | undefined): string | undefined {
  if (!value) return undefined;

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    console.warn(`[security.txt] Expires を日付として読めません: ${value}`);
    return undefined;
  }
  return parsed.toISOString();
}

export function securityTxt(site: SiteInfo, options: SecurityOptions = {}): string {
  const contacts = options.contact?.length ? options.contact : [absolute(site, "/")];
  const expires = validDate(options.expires) ?? new Date(Date.now() + ONE_YEAR_MS).toISOString();

  return [
    ...contacts.map((contact) => `Contact: ${contact}`),
    `Expires: ${expires}`,
    ...(options.policy ? [`Policy: ${options.policy}`] : []),
    ...(options.preferredLanguages?.length
      ? [`Preferred-Languages: ${options.preferredLanguages.join(", ")}`]
      : []),
    ...(options.canonical ? [`Canonical: ${options.canonical}`] : []),
    "",
  ].join("\n");
}
