import { collectLinks } from "@cosense-toolbox/parser/utils";
import { marked, walkTokens } from "marked";
import { getCosensePage } from "../content/cosense";
import { contentVersion } from "../content/version";
import { getPageIndex, type PageIndex } from "./index";
import {
  getPages,
  isCosensePage,
  pageLanguage,
  pagePath,
  pageTitle,
  pageVisibility,
  sortPages,
  type PageEntry,
} from "../pages";
import { SITE_URL } from "../site";
import { isGraph } from "../visibility";

export interface LinkGraphNode {
  id: string;
  entry: PageEntry;
  outgoing: Set<string>;
  incoming: Set<string>;
  /** 無向の隣人。重複なし・タイトル順。 */
  neighbors: LinkGraphNode[];
  /** outgoing / incoming をタイトル順にしたもの。 */
  outgoingEntries: readonly PageEntry[];
  incomingEntries: readonly PageEntry[];
}

export interface LinkGraph {
  nodes: Map<string, LinkGraphNode>;
}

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

/** グラフの作り方を変えたら上げる。 */
const LINK_GRAPH_VERSION = "3";

let cache: { version: string; promise: Promise<LinkGraph> } | undefined;

/**
 * 現在のcontentスナップショットに対するリンクグラフ。
 * contentVersion が変わったときだけ作り直す。
 */
export function getLinkGraph(): Promise<LinkGraph> {
  const version = `${contentVersion()}:${LINK_GRAPH_VERSION}`;
  if (cache?.version === version) return cache.promise;

  const promise = getPages()
    .then(buildLinkGraph)
    .catch((error) => {
      if (cache?.version === version) cache = undefined;
      throw error;
    });

  cache = { version, promise };
  return promise;
}

export async function getRelatedLinks(entry: PageEntry): Promise<RelatedLinks> {
  // グラフ非対象のページは、グラフを作る必要すらない。
  if (!isGraph(pageVisibility(entry))) return EMPTY_RELATIONS;

  const graph = await getLinkGraph();
  const node = graph.nodes.get(linkNodeId(entry));
  if (!node) return EMPTY_RELATIONS;

  const direct = node.neighbors;
  const directIds = new Set(direct.map((neighbor) => neighbor.id));
  const twoHop: TwoHopGroup[] = [];

  for (const neighbor of direct) {
    // neighbor.neighbors は無向・重複なし・タイトル順。
    // グループをまたぐ重複はそのまま残し、グループ内だけ一意にする。
    const entries: PageEntry[] = [];
    for (const candidate of neighbor.neighbors) {
      if (candidate.id === node.id || directIds.has(candidate.id)) continue;
      entries.push(candidate.entry);
    }

    if (entries.length > 0) twoHop.push({ hub: neighbor.entry, entries });
  }

  twoHop.sort(
    (a, b) =>
      b.entries.length - a.entries.length || pageTitle(a.hub).localeCompare(pageTitle(b.hub), "ja"),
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
  const buildPages = pages.filter((page) => pageVisibility(page).build);
  const graphPages = buildPages.filter((page) => isGraph(pageVisibility(page)));
  const nodes = new Map<string, LinkGraphNode>();

  for (const page of graphPages) {
    const id = linkNodeId(page);
    nodes.set(id, {
      id,
      entry: page,
      outgoing: new Set<string>(),
      incoming: new Set<string>(),
      neighbors: [],
      outgoingEntries: [],
      incomingEntries: [],
    });
  }

  const pageIndex = getPageIndex(pages);
  const pathIndex = createPathIndex(buildPages);

  for (const source of graphPages) {
    const sourceId = linkNodeId(source);
    const sourceNode = nodes.get(sourceId);
    if (!sourceNode) continue;

    for (const target of collectTargets(source, pageIndex, pathIndex)) {
      const targetId = linkNodeId(target);
      if (targetId === sourceId) continue;

      const targetVisibility = pageVisibility(target);
      if (!isGraph(targetVisibility)) continue;
      if (targetVisibility.links !== "resolve") continue;

      const targetNode = nodes.get(targetId);
      if (!targetNode) continue;

      sourceNode.outgoing.add(targetId);
      targetNode.incoming.add(sourceId);
    }
  }

  // クエリ時に毎回やっていた union / ソートを、グラフ構築時に一度だけ済ませる。
  // タイトル順の配列をそのまま使うので、関連ページ生成ではフィルタだけになる。
  for (const node of nodes.values()) {
    const neighborIds = new Set([...node.outgoing, ...node.incoming]);
    node.neighbors = sortPages([...neighborIds].map((id) => nodes.get(id)!.entry)).map((entry) =>
      nodes.get(linkNodeId(entry))!,
    );
    node.outgoingEntries = sortPages([...node.outgoing].map((id) => nodes.get(id)!.entry));
    node.incomingEntries = sortPages([...node.incoming].map((id) => nodes.get(id)!.entry));
  }

  return { nodes };
}

function collectTargets(
  source: PageEntry,
  pageIndex: PageIndex,
  pathIndex: PathIndex,
): PageEntry[] {
  if (isCosensePage(source)) {
    return collectLinks(getCosensePage(source.body ?? ""))
      .map((target) => pageIndex.find(target, pageLanguage(source)))
      .filter((entry): entry is PageEntry => Boolean(entry));
  }

  return collectMarkdownHrefs(source)
    .map((href) => pathIndex.find(source, href))
    .filter((entry): entry is PageEntry => Boolean(entry));
}

function collectMarkdownHrefs(source: PageEntry): string[] {
  const hrefs: string[] = [];

  try {
    void walkTokens(marked.lexer(source.body ?? ""), (token) => {
      if (token.type === "link") hrefs.push(token.href);
    });
  } catch (error) {
    throw new Error(`Markdown のリンクを解析できません: ${pageLabel(source)}`, { cause: error });
  }

  return hrefs;
}

interface PathIndex {
  find(source: PageEntry, href: string): PageEntry | undefined;
}

const SITE_ORIGIN = new URL(SITE_URL).origin;

function createPathIndex(pages: PageEntry[]): PathIndex {
  const paths = new Map<string, PageEntry>();

  for (const page of pages) {
    const raw = pagePath(page);
    const encoded = new URL(raw, SITE_URL).pathname;

    for (const path of [raw, encoded]) {
      paths.set(normalizePath(path), page);
    }
  }

  return {
    find(source, href) {
      if (!href || href.startsWith("#") || href.startsWith("?") || href.startsWith("[[")) {
        return undefined;
      }

      try {
        const url = new URL(href, new URL(pagePath(source), SITE_URL));
        if (url.origin !== SITE_ORIGIN) return undefined;
        return paths.get(normalizePath(url.pathname));
      } catch {
        return undefined;
      }
    },
  };
}

function normalizePath(path: string): string {
  return path === "/" ? "/" : path.replace(/\/+$/, "");
}

function pageLabel(page: PageEntry): string {
  return page.filePath ?? page.id;
}
