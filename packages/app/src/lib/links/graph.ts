import { collectLinks } from "@cosense-toolbox/parser/utils";
import { buildPageGraph, type PageGraph, type PageGraphNode } from "@saqula/astro-pagegraph";
import {
  createPageCatalog,
  getPages,
  isCosensePage,
  isLinkPage,
  pageInfo,
  type PageEntry,
} from "../content/pages";
import { getCosensePage } from "@saqula/astro-cosense";
import { extractMarkdownLinks } from "./extract";
import { isGraph } from "../site/visibility";
import type { PreviewMode } from "../dev/preview/contract";
import { previewMode } from "../dev/preview/state";

const titleCollator = new Intl.Collator("ja");

export type LinkGraphNode = PageGraphNode<PageEntry>;
export type LinkGraph = PageGraph<PageEntry>;

export interface TwoHopGroup {
  /** 2 hop の入口になったページ。ラベルになる。 */
  hub: PageEntry;
  entries: readonly PageEntry[];
}

export interface RelatedLinks {
  outgoing: readonly PageEntry[];
  incoming: readonly PageEntry[];
  /** 直リンクの相手ごとの 2 hop。まとめず、入口ページ単位で持つ。 */
  twoHop: TwoHopGroup[];
}

const EMPTY_RELATIONS: RelatedLinks = {
  outgoing: [],
  incoming: [],
  twoHop: [],
};

/**
 * 直近のスナップショットに対するリンクグラフ。
 *
 * getPages() は version・モードごとに同じ配列を返すので、その identity を
 * キーにすれば足りる。コードを変えたときはモジュールごと作り直されるため、
 * グラフの版を手で持つ必要はない。
 */
let linkGraphCache:
  | { pages: PageEntry[]; mode: PreviewMode; promise: Promise<LinkGraph> }
  | undefined;

/**
 * 現在のcontentスナップショットに対するリンクグラフ。
 * contentVersion が変わったときだけ作り直す。
 */
export async function getLinkGraph(): Promise<LinkGraph> {
  const pages = await getPages();
  const mode = previewMode();
  if (linkGraphCache?.pages === pages && linkGraphCache.mode === mode) {
    return linkGraphCache.promise;
  }

  const promise = Promise.resolve(buildLinkGraph(pages));
  promise.catch(() => {
    if (linkGraphCache?.promise === promise) linkGraphCache = undefined;
  });

  linkGraphCache = { pages, mode, promise };
  return promise;
}

export async function getRelatedLinks(entry: PageEntry): Promise<RelatedLinks> {
  // グラフ非対象のページは、グラフを作る必要すらない。
  if (!isGraph(pageInfo(entry).visibility)) return EMPTY_RELATIONS;

  const graph = await getLinkGraph();
  const node = graph.nodes.get(linkNodeId(entry));
  if (!node) return EMPTY_RELATIONS;

  const directIds = new Set(node.neighborIds);
  const twoHop: TwoHopGroup[] = [];

  for (const hubId of node.neighborIds) {
    const hubNode = graph.nodes.get(hubId);
    if (!hubNode) continue;

    // hub の neighbors は無向・重複なし・タイトル順。
    // グループをまたぐ重複はそのまま残し、グループ内だけ一意にする。
    const entries: PageEntry[] = [];
    for (const candidateId of hubNode.neighborIds) {
      if (candidateId === node.id || directIds.has(candidateId)) continue;

      const candidate = graph.nodes.get(candidateId)?.entry;
      if (candidate) entries.push(candidate);
    }

    if (entries.length > 0) twoHop.push({ hub: hubNode.entry, entries });
  }

  twoHop.sort(
    (a, b) =>
      b.entries.length - a.entries.length ||
      pageInfo(a.hub).title.localeCompare(pageInfo(b.hub).title, "ja"),
  );

  return {
    outgoing: node.outgoingEntries,
    incoming: node.incomingEntries,
    twoHop,
  };
}

function linkNodeId(entry: PageEntry): string {
  return `${entry.collection}:${entry.filePath ?? entry.id}`;
}

function buildLinkGraph(pages: PageEntry[]): LinkGraph {
  // `.ln` は本文を持たない誘導ページなので、グラフのノードにも辺にもしない。
  const contentPages = pages.filter((page) => !isLinkPage(page));
  const catalog = createPageCatalog(contentPages);
  const buildPages = contentPages.filter((page) => pageInfo(page).visibility.build);
  const graphPages = buildPages.filter((page) => isGraph(pageInfo(page).visibility));

  const inputs = graphPages.map((page) => ({
    id: linkNodeId(page),
    entry: page,
    links: collectTargets(page, catalog).map(linkNodeId),
  }));

  return buildPageGraph(inputs, {
    compare: (a, b) => titleCollator.compare(pageInfo(a).title, pageInfo(b).title),
  });
}

function collectTargets(
  source: PageEntry,
  catalog: ReturnType<typeof createPageCatalog>,
): PageEntry[] {
  const body = pageInfo(source).visibleBody;
  const targets: PageEntry[] = [];

  if (isCosensePage(source)) {
    for (const target of collectLinks(getCosensePage(body))) {
      const resolution = catalog.resolve(target, "cosense");
      if (resolution.kind === "page" && !isLinkPage(resolution.page.entry)) {
        targets.push(resolution.page.entry);
      }
    }
  } else {
    const format = pageInfo(source).extension === "mdx" ? "mdx" : "markdown";
    for (const edge of extractMarkdownLinks(body, format).edges) {
      const resolution = catalog.resolve(
        edge.kind === "wiki" ? edge.target : (edge.href ?? edge.target),
        edge.kind === "wiki" ? "wiki" : "href",
      );
      if (resolution.kind === "page" && !isLinkPage(resolution.page.entry)) {
        targets.push(resolution.page.entry);
      }
    }

    for (const target of source.data.linkTargets ?? []) {
      const resolution = catalog.resolve(target, "href");
      if (resolution.kind === "page" && !isLinkPage(resolution.page.entry)) {
        targets.push(resolution.page.entry);
      }
    }
  }

  const seen = new Set<PageEntry>();
  return targets.filter((entry) => {
    if (seen.has(entry)) return false;
    seen.add(entry);
    return true;
  });
}
