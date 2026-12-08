import { collectLinks } from "@cosense-toolbox/parser/utils";
import { getCosensePage } from "@saqula/content/cosense";
import { PageCatalog, type CatalogResolution } from "@saqula/content/catalog";
import { buildPageGraph, type PageGraph } from "./lib/links/graph";
import { extractMarkdownLinks } from "./lib/links/extract";
import type { Page } from "./loader";

export interface TwoHopGroup {
  hub: Page;
  entries: readonly Page[];
}

export interface RelatedLinks {
  outgoing: readonly Page[];
  incoming: readonly Page[];
  twoHop: TwoHopGroup[];
}

const EMPTY: RelatedLinks = { outgoing: [], incoming: [], twoHop: [] };

function stemOf(page: Page): string | undefined {
  return page.relativePath
    .split("/")
    .at(-1)
    ?.replace(/\.[^.]+$/u, "");
}

export function createCatalog(pages: readonly Page[]): PageCatalog<Page> {
  return new PageCatalog(
    pages
      .filter((page) => page.format !== "link")
      .map((page) => ({
        id: page.filePath,
        filePath: page.filePath,
        slug: page.slug,
        path: page.path,
        title: page.title,
        format: page.format,
        stems: [stemOf(page), page.relativePath.replace(/\.[^.]+$/u, "")].filter(
          (value): value is string => Boolean(value),
        ),
        visibility: page.visibility,
        entry: page,
      })),
  );
}

function resolveTarget(target: string, catalog: PageCatalog<Page>): Page | undefined {
  const resolution: CatalogResolution<Page> = catalog.resolve(target, "alias");
  return resolution.kind === "page" ? resolution.page.entry : undefined;
}

export function resolveLinkPage(page: Page, catalog: PageCatalog<Page>): Page | undefined {
  return page.target ? resolveTarget(page.target, catalog) : undefined;
}

function collectTargets(page: Page, catalog: PageCatalog<Page>): Page[] {
  const targets: Page[] = [];
  const push = (target: string, kind: "wiki" | "href" | "cosense"): void => {
    const resolution = catalog.resolve(target, kind);
    if (resolution.kind === "page" && resolution.page.entry.format !== "link") {
      targets.push(resolution.page.entry);
    }
  };

  if (page.format === "cosense") {
    for (const target of collectLinks(getCosensePage(page.body))) push(target, "cosense");
  } else if (page.format === "markdown" || page.format === "mdx") {
    const extracted = extractMarkdownLinks(page.body, page.format === "mdx" ? "mdx" : "markdown");
    for (const edge of extracted.edges) {
      if (edge.kind === "wiki") push(edge.target, "wiki");
      else push(edge.href, "href");
    }
    if (Array.isArray(page.data.linkTargets)) {
      for (const target of page.data.linkTargets) {
        if (typeof target === "string") push(target, "href");
      }
    }
  }

  const seen = new Set<Page>();
  return targets.filter((entry) => {
    if (seen.has(entry)) return false;
    seen.add(entry);
    return true;
  });
}

export function buildRelatedGraph(pages: readonly Page[]): PageGraph<Page> {
  const started = performance.now();
  const catalogStart = performance.now();
  const catalog = createCatalog(pages);
  const catalogTime = performance.now() - catalogStart;
  const graphPages = pages.filter(
    (page) =>
      page.format !== "link" && page.visibility.build && page.visibility.links === "resolve",
  );

  const collectStart = performance.now();
  const inputs = graphPages.map((page) => ({
    id: page.filePath,
    entry: page,
    links: collectTargets(page, catalog).map((target) => target.filePath),
  }));
  const collectTime = performance.now() - collectStart;
  const graphStart = performance.now();
  const graph = buildPageGraph(inputs, {
    compare: (a, b) => a.title.localeCompare(b.title, "ja"),
  });
  if (process.env.OX_PROFILE === "1") {
    console.log(
      `[profile:related] catalog=${catalogTime.toFixed(0)}ms collect=${collectTime.toFixed(0)}ms graph=${(performance.now() - graphStart).toFixed(0)}ms total=${(performance.now() - started).toFixed(0)}ms pages=${graphPages.length}`,
    );
  }
  return graph;
}

export function relatedFor(page: Page, graph: PageGraph<Page>): RelatedLinks {
  if (page.format === "link" || !page.visibility.build || page.visibility.links !== "resolve") {
    return EMPTY;
  }

  const node = graph.nodes.get(page.filePath);
  if (!node) return EMPTY;

  const direct = new Set(node.neighborIds);
  const twoHop: TwoHopGroup[] = [];

  for (const hubId of node.neighborIds) {
    const hub = graph.nodes.get(hubId);
    if (!hub) continue;

    const entries: Page[] = [];
    for (const candidateId of hub.neighborIds) {
      if (candidateId === node.id || direct.has(candidateId)) continue;
      const candidate = graph.nodes.get(candidateId)?.entry;
      if (candidate) entries.push(candidate);
    }

    if (entries.length > 0) twoHop.push({ hub: hub.entry, entries });
  }

  twoHop.sort(
    (a, b) => b.entries.length - a.entries.length || a.hub.title.localeCompare(b.hub.title, "ja"),
  );

  return {
    outgoing: node.outgoingEntries,
    incoming: node.incomingEntries,
    twoHop,
  };
}
