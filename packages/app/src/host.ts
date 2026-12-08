import { renderCosense } from "@saqula/content/cosense";
import type { OxContentCustomHostModule } from "@ox-content/vite-plugin/custom-host";
import { renderDialects } from "./dialects";
import {
  renderContent,
  renderIndex,
  renderNotFound,
  type PageLink,
  type PageMetaData,
  type SiteMeta,
  type TocEntry,
} from "./layout";
import { loadPages, type Page } from "./loader";
import { renderUrlBlockSync } from "./lib/links/render";
import { linkAttributes } from "./lib/links/url";
import { rewriteMedia } from "./media";
import { renderMdx } from "./mdx";
import { renderOg } from "./og";
import {
  headersFile,
  linkPreviews,
  oembedPath,
  pageOembed,
  renderFeeds,
  renderLlms,
  renderLlmsFull,
  renderRobots,
  renderSitemap,
  securityTxt,
  siteOembed,
  type SiteInfo,
} from "./output";

type RenderContext = {
  assets: { document(input?: unknown): { headHtml: string } };
  markdown: {
    render(input: { source: string; documentPath: string }): Promise<{
      html: string;
      toc: TocEntry[];
    }>;
  };
};

let fallbackSite: SiteMeta = {
  name: "saq.la",
  description: "",
  url: "https://saq.la",
  author: "saqula",
};

function normalizeKey(value: string): string {
  return value.normalize("NFC").trim().toLowerCase();
}

function tocFromHeadings(
  headings: readonly { depth: number; slug: string; text: string }[],
): TocEntry[] {
  const roots: TocEntry[] = [];
  const stack: TocEntry[] = [];

  for (const heading of headings) {
    const entry: TocEntry = { ...heading, children: [] };
    while (stack.length > 0 && (stack.at(-1)?.depth ?? 0) >= entry.depth) stack.pop();
    if (stack.length > 0) stack.at(-1)?.children.push(entry);
    else roots.push(entry);
    stack.push(entry);
  }

  return roots;
}

function renderCosensePage(
  page: Page,
  pages: readonly Page[],
  siteUrl: string,
  project: string | undefined,
): { html: string; toc: TocEntry[] } {
  const index = new Map<string, Page>();
  for (const item of pages) {
    const stem = item.relativePath
      .split("/")
      .at(-1)
      ?.replace(/\.[^.]+$/u, "");
    for (const key of [item.slug, item.title, stem]) {
      if (!key) continue;
      const normalized = normalizeKey(key);
      if (!index.has(normalized)) index.set(normalized, item);
    }
  }

  const rendered = renderCosense(page.body, {
    project,
    resolveLink(title) {
      const resolved = index.get(normalizeKey(title));
      return resolved ? { mode: "link", href: resolved.path } : undefined;
    },
    linkAttributes: (href) => linkAttributes(href, siteUrl),
    renderUrlBlock: (urls) => renderUrlBlockSync(urls, siteUrl),
    warn: (message) => console.warn(`[cosense] ${page.relativePath}: ${message}`),
  });

  return { html: rendered.html, toc: tocFromHeadings(rendered.headings) };
}

function shuffle<T>(items: readonly T[]): T[] {
  return [...items].sort(() => Math.random() - 0.5);
}

function sourcesOf(page: Page): string[] {
  const value = page.data.sources;
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function thumbnailOf(page: Page): string | undefined {
  return typeof page.data.thumbnail === "string" ? page.data.thumbnail : undefined;
}

function pageLink(page: Page): PageLink {
  return {
    path: page.path,
    title: page.title,
    summary: page.summary,
    thumbnail: thumbnailOf(page),
  };
}

function pageMeta(page: Page, site: SiteInfo): PageMetaData {
  const section = page.section && page.section !== "slashpages" ? page.section : undefined;
  const fallback = section
    ? `「${page.title}」は ${site.name} の ${section} ページです。`
    : `「${page.title}」は ${site.name} のページです。`;

  return {
    title: page.title,
    description: page.summary || fallback,
    canonical: page.url,
    noindex: page.visibility.noindex,
    ogImage: `${page.url}og.webp`,
    ogType: section ? "article" : "website",
    ogImageAlt: `${site.name} — ${page.title}`,
    section,
    published: page.created,
    modified: page.updated,
    oembed: new URL(oembedPath(page.path), site.url).href,
    sources: sourcesOf(page),
    raw: {
      href: page.sourceUrl,
      type: "text/markdown",
    },
  };
}

function indexMeta(
  site: SiteInfo,
  options: {
    title?: string;
    description?: string;
    path?: string;
    noindex?: boolean;
    oembed?: boolean;
  } = {},
): PageMetaData {
  const path = options.path ?? "/";
  const canonical = new URL(path, `${site.url}/`).href;
  return {
    title: options.title ?? site.name,
    description: options.description ?? site.description,
    canonical,
    noindex: options.noindex ?? false,
    ogImage: new URL("/og.webp", `${site.url}/`).href,
    ogType: "website",
    ogImageAlt: site.name,
    oembed: options.oembed ? new URL("/oembed.json", `${site.url}/`).href : undefined,
  };
}

export default {
  async routes(context) {
    const {
      pages,
      duplicates,
      errors,
      siteUrl,
      siteName,
      siteDescription,
      siteAuthor,
      cosenseProject,
    } = await loadPages(context.root);

    console.log(
      `[host] ${pages.length} pages / ${duplicates.length} duplicates / ${errors.length} errors`,
    );
    for (const error of errors) console.error(`[host] ${error.filePath}: ${error.message}`);

    const site: SiteInfo = {
      url: siteUrl,
      name: siteName,
      description: siteDescription,
      author: siteAuthor,
    };
    fallbackSite = {
      name: siteName,
      description: siteDescription,
      url: siteUrl,
      author: siteAuthor,
    };

    const listed = pages.filter((page) => page.visibility.build && page.visibility.index);
    const sortedByTitle = [...listed].sort((a, b) => a.title.localeCompare(b.title, "ja"));
    const sortedByUpdated = [...listed].sort(
      (a, b) =>
        (Date.parse(b.updated ?? "") || 0) - (Date.parse(a.updated ?? "") || 0) ||
        a.title.localeCompare(b.title, "ja"),
    );
    const sortedByCreated = [...listed].sort(
      (a, b) =>
        (Date.parse(a.created ?? "") || 0) - (Date.parse(b.created ?? "") || 0) ||
        a.title.localeCompare(b.title, "ja"),
    );

    const pageRoutes = pages.map((page) => ({
      path: page.path,
      inputPath: page.filePath,
      title: page.title,
      source: page.source,
      dependencies: [page.filePath],
      async render(routeContext: RenderContext) {
        try {
          const native = page.filePath.endsWith(".mdx");
          let rendered: {
            html: string;
            toc: readonly TocEntry[];
            diagnostics?: { message: string }[];
          };
          if (page.format === "cosense") {
            const cosense = renderCosensePage(page, pages, siteUrl, cosenseProject);
            rendered = { html: cosense.html, toc: cosense.toc };
          } else if (page.format === "link") {
            const target = page.body.trim();
            const escaped = target
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;")
              .replace(/"/g, "&quot;");
            rendered = {
              html: target
                ? `<p>このページは「${escaped}」に移動しました。</p><p><a href="${escaped}">${escaped}</a></p>`
                : "<p>リンクページ</p>",
              toc: [],
            };
          } else if (native) {
            try {
              rendered = { html: await renderMdx(page.source, page.filePath, pages), toc: [] };
            } catch (error) {
              console.warn(`[mdx] ${page.relativePath}: ${String(error)}`);
              const fallback = await routeContext.markdown.render({
                source: page.source,
                documentPath: page.filePath,
              });
              rendered = { html: fallback.html, toc: fallback.toc };
            }
          } else {
            rendered = await renderDialects(page.source, page.filePath, pages, siteUrl);
          }

          if (rendered.diagnostics && rendered.diagnostics.length > 0) {
            console.warn(
              `[dialects] ${page.relativePath}: ${rendered.diagnostics
                .map((diagnostic) => diagnostic.message)
                .join(" / ")}`,
            );
          }

          const html = await rewriteMedia(rendered.html);
          const headHtml = routeContext.assets.document({
            clientEntries: ["src/client.ts"],
          }).headHtml;

          return {
            html: renderContent({
              ...pageMeta(page, site),
              site: fallbackSite,
              headHtml,
              html,
              showTitle: !page.titleFromBody,
              toc: rendered.toc,
              created: page.created,
              updated: page.updated,
              pageSources: sourcesOf(page),
            }),
            title: page.title,
            outputPath: `${page.path}index.html`,
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error(`[host] render failed: ${page.filePath}: ${message}`);
          return {
            html: `<pre>${message}</pre>`,
            status: 500,
            contentType: "text/html; charset=utf-8",
          };
        }
      },
    }));

    const rawRoutes = pages.flatMap((page) => [
      {
        path: `/raw/${page.rawName}`,
        render() {
          return {
            text: page.source,
            contentType:
              page.format === "cosense"
                ? "text/plain; charset=utf-8"
                : "text/markdown; charset=utf-8",
          };
        },
      },
      {
        path: `${page.path}index.${page.extension}`,
        render() {
          return {
            text: page.source,
            contentType:
              page.format === "cosense"
                ? "text/plain; charset=utf-8"
                : "text/markdown; charset=utf-8",
          };
        },
      },
    ]);

    const oembedRoutes = pages.map((page) => ({
      path: oembedPath(page.path),
      render() {
        return {
          text: JSON.stringify(pageOembed(page, site)),
          contentType: "application/json; charset=utf-8",
        };
      },
    }));

    const ogRoutes = pages.map((page) => ({
      path: `${page.path}og.webp`,
      async render() {
        return {
          body: await renderOg(page.title, page.summary, siteName),
          contentType: "image/webp",
        };
      },
    }));

    const feeds = renderFeeds(pages, site);
    const sitemap = renderSitemap(pages, site);
    const robots = renderRobots(site);
    const llms = renderLlms(pages, site);
    const llmsFull = renderLlmsFull(pages, site);
    const previews = JSON.stringify(linkPreviews(pages));
    const headers = headersFile();
    const security = securityTxt(site);

    const outputRoutes = [
      {
        path: "/feed.xml",
        render() {
          return { text: feeds.rss, contentType: "application/rss+xml; charset=utf-8" };
        },
      },
      {
        path: "/atom.xml",
        render() {
          return { text: feeds.atom, contentType: "application/atom+xml; charset=utf-8" };
        },
      },
      {
        path: "/feed.json",
        render() {
          return { text: feeds.json, contentType: "application/feed+json; charset=utf-8" };
        },
      },
      {
        path: "/sitemap.xml",
        render() {
          return { text: sitemap, contentType: "application/xml; charset=utf-8" };
        },
      },
      {
        path: "/robots.txt",
        render() {
          return { text: robots, contentType: "text/plain; charset=utf-8" };
        },
      },
      {
        path: "/llms.txt",
        render() {
          return { text: llms, contentType: "text/plain; charset=utf-8" };
        },
      },
      {
        path: "/llms-full.txt",
        render() {
          return { text: llmsFull, contentType: "text/plain; charset=utf-8" };
        },
      },
      {
        path: "/oembed.json",
        render() {
          return {
            text: JSON.stringify(siteOembed(site)),
            contentType: "application/json; charset=utf-8",
          };
        },
      },
      {
        path: "/link-previews.json",
        render() {
          return { text: previews, contentType: "application/json; charset=utf-8" };
        },
      },
      {
        path: "/_headers",
        render() {
          return { text: headers, contentType: "text/plain; charset=utf-8" };
        },
      },
      {
        path: "/.well-known/security.txt",
        render() {
          return { text: security, contentType: "text/plain; charset=utf-8" };
        },
      },
      {
        path: "/og.webp",
        async render() {
          return {
            body: await renderOg(siteName, siteDescription, siteName),
            contentType: "image/webp",
          };
        },
      },
    ];

    const indexRoutes = [
      {
        path: "/",
        render(routeContext: RenderContext) {
          const headHtml = routeContext.assets.document({
            clientEntries: ["src/client.ts"],
          }).headHtml;
          return {
            html: renderIndex({
              ...indexMeta(site, { oembed: true }),
              site,
              headHtml,
              heading: "更新順のページ一覧",
              order: "updated",
              pages: sortedByUpdated.map(pageLink),
            }),
            title: siteName,
          };
        },
      },
      {
        path: "/created/",
        render(routeContext: RenderContext) {
          const headHtml = routeContext.assets.document({
            clientEntries: ["src/client.ts"],
          }).headHtml;
          return {
            html: renderIndex({
              ...indexMeta(site, {
                title: "作成順",
                description: "ページを作った順（古い順）に並べた一覧。",
                path: "/created/",
              }),
              site,
              headHtml,
              heading: "作成順のページ一覧",
              order: "created",
              pages: sortedByCreated.map(pageLink),
            }),
            title: "作成順",
          };
        },
      },
      {
        path: "/name/",
        render(routeContext: RenderContext) {
          const headHtml = routeContext.assets.document({
            clientEntries: ["src/client.ts"],
          }).headHtml;
          return {
            html: renderIndex({
              ...indexMeta(site, {
                title: "名前順",
                description: "ページを名前順に並べた一覧。",
                path: "/name/",
              }),
              site,
              headHtml,
              heading: "名前順のページ一覧",
              order: "name",
              pages: sortedByTitle.map(pageLink),
            }),
            title: "名前順",
          };
        },
      },
      {
        path: "/random/",
        render(routeContext: RenderContext) {
          const headHtml = routeContext.assets.document({
            clientEntries: ["src/client.ts"],
          }).headHtml;
          return {
            html: renderIndex({
              ...indexMeta(site, {
                title: "ランダム順",
                description: "ページをランダムに並べた一覧。",
                path: "/random/",
                noindex: true,
              }),
              site,
              headHtml,
              heading: "ランダム順のページ一覧",
              order: "random",
              pages: shuffle(listed).map(pageLink),
            }),
            title: "ランダム順",
          };
        },
      },
    ];

    return [
      ...indexRoutes,
      ...outputRoutes,
      ...pageRoutes,
      ...rawRoutes,
      ...oembedRoutes,
      ...ogRoutes,
      {
        path: "/404.html",
        render(routeContext: RenderContext) {
          const headHtml = routeContext.assets.document({
            clientEntries: ["src/client.ts"],
          }).headHtml;
          return {
            html: renderNotFound(fallbackSite, headHtml),
            status: 404,
            contentType: "text/html; charset=utf-8",
            title: "404 Not Found",
          };
        },
      },
    ];
  },

  notFound() {
    return {
      html: renderNotFound(fallbackSite),
      status: 404,
      contentType: "text/html; charset=utf-8",
    };
  },
} satisfies OxContentCustomHostModule;
