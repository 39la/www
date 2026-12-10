import { renderCosense } from "@saqula/cosense";
import { sectionLabel } from "@saqula/app-core";
import type { OxContentCustomHostModule } from "@ox-content/vite-plugin/custom-host";
import { renderDialects } from "./render/dialects";
import {
  renderContent,
  renderIndex,
  renderLink,
  renderNotFound,
  type PageLink,
  type PageMetaData,
  type RelatedView,
  type TocEntry,
} from "./render/layout";
import { loadPages, type Page } from "@saqula/app-core";
import { renderUrlBlockSync } from "@saqula/link-cards";
import { linkAttributes } from "@saqula/link-cards";
import { buildJsonLd } from "@saqula/app-core";
import { renderOg, rewriteMedia } from "./build";
import { renderMdx } from "./render/mdx";
import {
  buildRelatedGraph,
  createCatalog,
  relatedFor,
  resolveLinkPage,
  type RelatedLinks,
} from "@saqula/app-core";
import type { SiteMeta } from "@saqula/app-core";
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
} from "@saqula/app-core";

type RenderContext = {
  assets: { document(input?: unknown): { headHtml: string } };
  markdown: {
    render(input: { source: string; documentPath: string }): Promise<{
      html: string;
      toc: TocEntry[];
    }>;
  };
};

const ENABLE_OG = process.env.OX_OG !== "off";
const titleCollator = new Intl.Collator("ja");
const PROFILE = process.env.OX_PROFILE === "1";
const hostStarted = performance.now();
const profile = {
  load: 0,
  graph: 0,
  render: 0,
  media: 0,
  cosense: 0,
  markdown: 0,
  mdx: 0,
  template: 0,
  count: 0,
  firstRender: 0,
  lastRender: 0,
};

if (PROFILE) {
  process.once("beforeExit", () => {
    console.log(
      `[profile:timeline] hostStart→firstRender=${(profile.firstRender - hostStarted).toFixed(0)}ms first→last=${(profile.lastRender - profile.firstRender).toFixed(0)}ms last→exit=${(performance.now() - profile.lastRender).toFixed(0)}ms`,
    );
    console.log(
      `[profile] load=${profile.load.toFixed(0)}ms graph=${profile.graph.toFixed(0)}ms render=${profile.render.toFixed(0)}ms cosense=${profile.cosense.toFixed(0)}ms markdown=${profile.markdown.toFixed(0)}ms mdx=${profile.mdx.toFixed(0)}ms template=${profile.template.toFixed(0)}ms media=${profile.media.toFixed(0)}ms count=${profile.count}`,
    );
  });
}

const RESERVED_OUTPUTS = new Set([
  "_astro",
  "_headers",
  ".vite",
  ".well-known",
  "404.html",
  "assets",
  "atom.xml",
  "created",
  "feed.json",
  "feed.xml",
  "link-previews.json",
  "llms-full.txt",
  "llms.txt",
  "media",
  "name",
  "oembed",
  "oembed.json",
  "og.webp",
  "random",
  "raw",
  "robots.txt",
  "sitemap.xml",
]);

let fallbackSite: SiteMeta = {
  name: "saq.la",
  description: "",
  url: "https://saq.la",
  author: "saqula",
};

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
  catalog: ReturnType<typeof createCatalog>,
  siteUrl: string,
  project: string | undefined,
): { html: string; toc: TocEntry[] } {
  const rendered = renderCosense(page.body, {
    project,
    resolveLink(title) {
      const resolution = catalog.resolve(title, "cosense");
      if (resolution.kind === "page") return { href: resolution.page.path };
      if (resolution.kind === "text") return { text: true };
      return undefined;
    },
    linkAttributes: (href) => linkAttributes(href, siteUrl),
    renderUrlBlock: (urls) => renderUrlBlockSync(urls, siteUrl),
    warn: (message) => console.warn(`[cosense] ${page.relativePath}: ${message}`),
  });

  return { html: rendered.html, toc: tocFromHeadings(rendered.headings) };
}

async function renderIndexPage(props: Parameters<typeof renderIndex>[0]): Promise<string> {
  return rewriteMedia(renderIndex(props));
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
  return page.thumbnail;
}

function pageLink(page: Page): PageLink {
  return {
    path: page.path,
    title: page.title,
    summary: page.summary,
    thumbnail: thumbnailOf(page),
  };
}

function relatedView(related: RelatedLinks): RelatedView {
  return {
    outgoing: related.outgoing.map(pageLink),
    incoming: related.incoming.map(pageLink),
    twoHop: related.twoHop.map((group, index) => ({
      key: `two-hop-${index}`,
      title: group.hub.title,
      href: group.hub.path,
      entries: group.entries.map(pageLink),
    })),
  };
}

function pageMeta(page: Page, site: SiteInfo): PageMetaData {
  const section =
    page.section && page.section !== "slashpages" ? sectionLabel(page.section) : undefined;
  const fallback = section
    ? `「${page.title}」は ${site.name} の ${section} ページです。`
    : `「${page.title}」は ${site.name} のページです。`;
  const ogType = page.section === "slashpages" ? "website" : "article";
  const description = page.summary || fallback;
  const image = `${page.url}og.webp`;

  return {
    title: page.title,
    description,
    canonical: page.url,
    noindex: page.visibility.noindex,
    ogImage: image,
    ogType,
    ogImageAlt: `${site.name} — ${page.title}`,
    section,
    published: ogType === "article" ? page.created : undefined,
    modified: ogType === "article" ? page.updated : undefined,
    oembed: new URL(oembedPath(page.path), site.url).href,
    sources: sourcesOf(page),
    raw: {
      href: page.sourceUrl,
      type: "text/markdown",
    },
    jsonLd: page.visibility.noindex
      ? undefined
      : buildJsonLd(
          {
            title: page.title,
            description,
            url: page.url,
            kind: ogType,
            section,
            image,
            sources: sourcesOf(page),
            created: ogType === "article" ? page.created : undefined,
            updated: ogType === "article" ? page.updated : undefined,
          },
          site,
        ),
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
  const title = options.title ?? site.name;
  const description = options.description ?? site.description;
  const noindex = options.noindex ?? false;
  return {
    title,
    description,
    canonical,
    noindex,
    ogImage: new URL("/og.webp", `${site.url}/`).href,
    ogType: "website",
    ogImageAlt: site.name,
    oembed: options.oembed ? new URL("/oembed.json", `${site.url}/`).href : undefined,
    jsonLd: noindex
      ? undefined
      : buildJsonLd(
          {
            title,
            description,
            url: canonical,
            kind: "website",
          },
          site,
        ),
  };
}

export default {
  async routes(context) {
    const loadStart = performance.now();
    const {
      pages,
      duplicates,
      errors,
      warnings,
      siteUrl,
      siteName,
      siteDescription,
      siteAuthor,
      cosenseProject,
      client,
    } = await loadPages(context.root);
    profile.load = performance.now() - loadStart;

    console.log(
      `[host] ${pages.length} pages / ${duplicates.length} duplicates / ${errors.length} errors`,
    );
    for (const error of errors) console.error(`[host] ${error.filePath}: ${error.message}`);
    for (const warning of warnings) console.warn(`[host] ${warning}`);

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

    const showSearch = client.enabled && client.pageList;
    const buildPages = pages.filter((page) => {
      const segment = page.path.split("/")[1]?.toLowerCase() ?? "";
      return !RESERVED_OUTPUTS.has(segment);
    });
    if (buildPages.length !== pages.length) {
      console.warn(`[host] reserved output: ${pages.length - buildPages.length} pages skipped`);
    }
    const graphStart = performance.now();
    const catalog = createCatalog(buildPages);
    const graph = buildRelatedGraph(buildPages);
    profile.graph = performance.now() - graphStart;
    const contentPages = buildPages.filter((page) => page.format !== "link");
    const listed = contentPages.filter((page) => page.visibility.build && page.visibility.index);
    const sortedByTitle = [...listed].sort((a, b) => titleCollator.compare(a.title, b.title));
    const sortedByUpdated = [...listed].sort(
      (a, b) =>
        (Date.parse(b.updated ?? "") || 0) - (Date.parse(a.updated ?? "") || 0) ||
        titleCollator.compare(a.title, b.title),
    );
    const sortedByCreated = [...listed].sort(
      (a, b) =>
        (Date.parse(a.created ?? "") || 0) - (Date.parse(b.created ?? "") || 0) ||
        titleCollator.compare(a.title, b.title),
    );

    const pageRoutes = buildPages.map((page) => ({
      path: page.path,
      inputPath: page.filePath,
      title: page.title,
      source: page.source,
      dependencies: [page.filePath],
      async render(routeContext: RenderContext) {
        const renderStart = performance.now();
        try {
          const native = page.filePath.endsWith(".mdx");
          let rendered: {
            html: string;
            toc: readonly TocEntry[];
            diagnostics?: { message: string }[];
          };
          if (page.format === "link") {
            const target = resolveLinkPage(page, catalog);
            if (!target) {
              throw new Error(`.ln の移動先がありません: ${page.target ?? "(empty)"}`);
            }
            const headHtml = routeContext.assets.document({
              clientEntries: ["src/client.ts"],
            }).headHtml;
            return {
              html: renderLink({
                site,
                headHtml,
                showSearch,
                title: page.title,
                description: page.summary || `「${target.title}」への案内ページです。`,
                ogType: "website",
                ogImageAlt: `${site.name} — ${page.title}`,
                summary: page.summary || target.summary,
                destination: pageLink(target),
              }),
              title: page.title,
              outputPath: `${page.path}index.html`,
            };
          }

          if (page.format === "cosense") {
            const cosenseStart = performance.now();
            const cosense = renderCosensePage(page, catalog, siteUrl, cosenseProject);
            profile.cosense += performance.now() - cosenseStart;
            rendered = { html: cosense.html, toc: cosense.toc };
          } else if (native) {
            try {
              const mdxStart = performance.now();
              rendered = await renderMdx(page.source, page.filePath, pages);
              profile.mdx += performance.now() - mdxStart;
            } catch (error) {
              console.warn(`[mdx] ${page.relativePath}: ${String(error)}`);
              const fallback = await routeContext.markdown.render({
                source: page.source,
                documentPath: page.filePath,
              });
              rendered = { html: fallback.html, toc: fallback.toc };
            }
          } else {
            const markdownStart = performance.now();
            rendered = await renderDialects(page.source, page.filePath, pages, siteUrl);
            profile.markdown += performance.now() - markdownStart;
          }

          if (rendered.diagnostics && rendered.diagnostics.length > 0) {
            console.warn(
              `[dialects] ${page.relativePath}: ${rendered.diagnostics
                .map((diagnostic) => diagnostic.message)
                .join(" / ")}`,
            );
          }

          const headHtml = routeContext.assets.document({
            clientEntries: ["src/client.ts"],
          }).headHtml;

          const templateStart = performance.now();
          const pageHtml = renderContent({
            ...pageMeta(page, site),
            site: fallbackSite,
            headHtml,
            showSearch,
            html: rendered.html,
            showTitle: !page.titleFromBody,
            toc: rendered.toc,
            created: page.created,
            updated: page.updated,
            pageSources: sourcesOf(page),
            related: relatedView(relatedFor(page, graph)),
          });
          profile.template += performance.now() - templateStart;

          const mediaStart = performance.now();
          const html = await rewriteMedia(pageHtml);
          profile.media += performance.now() - mediaStart;

          return {
            html,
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
        } finally {
          profile.render += performance.now() - renderStart;
          profile.count += 1;
          const now = performance.now();
          if (!profile.firstRender) profile.firstRender = now;
          profile.lastRender = now;
        }
      },
    }));

    const rawRoutes = buildPages.flatMap((page) => [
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

    const oembedRoutes = contentPages.map((page) => ({
      path: oembedPath(page.path),
      render() {
        return {
          text: JSON.stringify(pageOembed(page, site)),
          contentType: "application/json; charset=utf-8",
        };
      },
    }));

    const ogRoutes = ENABLE_OG
      ? contentPages.map((page) => ({
          path: `${page.path}og.webp`,
          async render() {
            return {
              body: await renderOg(page.title, page.summary, siteName),
              contentType: "image/webp",
            };
          },
        }))
      : [];

    const feeds = renderFeeds(contentPages, site);
    const sitemap = renderSitemap(contentPages, site);
    const robots = renderRobots(site);
    const llms = renderLlms(contentPages, site);
    const llmsFull = renderLlmsFull(contentPages, site);
    const previews = JSON.stringify(linkPreviews(contentPages));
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
    ].filter((route) => ENABLE_OG || route.path !== "/og.webp");

    const indexRoutes = [
      {
        path: "/",
        async render(routeContext: RenderContext) {
          const headHtml = routeContext.assets.document({
            clientEntries: ["src/client.ts"],
          }).headHtml;
          return {
            html: await renderIndexPage({
              ...indexMeta(site, { oembed: true }),
              site,
              headHtml,
              showSearch,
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
        async render(routeContext: RenderContext) {
          const headHtml = routeContext.assets.document({
            clientEntries: ["src/client.ts"],
          }).headHtml;
          return {
            html: await renderIndexPage({
              ...indexMeta(site, {
                title: "作成順",
                description: "ページを作った順（古い順）に並べた一覧。",
                path: "/created/",
              }),
              site,
              headHtml,
              showSearch,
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
        async render(routeContext: RenderContext) {
          const headHtml = routeContext.assets.document({
            clientEntries: ["src/client.ts"],
          }).headHtml;
          return {
            html: await renderIndexPage({
              ...indexMeta(site, {
                title: "名前順",
                description: "ページを名前順に並べた一覧。",
                path: "/name/",
              }),
              site,
              headHtml,
              showSearch,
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
        async render(routeContext: RenderContext) {
          const headHtml = routeContext.assets.document({
            clientEntries: ["src/client.ts"],
          }).headHtml;
          return {
            html: await renderIndexPage({
              ...indexMeta(site, {
                title: "ランダム順",
                description: "ページをランダムに並べた一覧。",
                path: "/random/",
                noindex: true,
              }),
              site,
              headHtml,
              showSearch,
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
            html: renderNotFound(fallbackSite, headHtml, showSearch),
            status: 404,
            contentType: "text/html; charset=utf-8",
            title: "404 Not Found",
          };
        },
      },
    ];
  },

  notFound(context) {
    const accept = context.request.headers.get("accept") ?? "";
    if (!accept.includes("text/html")) return undefined;

    return {
      html: renderNotFound(fallbackSite),
      status: 404,
      contentType: "text/html; charset=utf-8",
    };
  },
} satisfies OxContentCustomHostModule;
