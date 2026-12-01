import { collectLinks } from "@cosense-toolbox/parser/utils";
import { ATTACHMENT_EXTENSIONS, bodyLinksSpanned } from "@osdlc/markdown-link";
import { marked, walkTokens } from "marked";
import { buildPageGraph, type PageGraph, type PageGraphNode } from "@saqula/astro-pagegraph";
import { getPages, isCosensePage, isLinkPage, pageInfo, type PageEntry } from "../content/pages";
import { getCosensePage } from "@saqula/astro-cosense";
import { SITE_URL } from "../site";
import { isGraph } from "../site/visibility";
import type { PreviewMode } from "../dev/preview/contract";
import { previewMode } from "../dev/preview/state";

export interface PageIndex {
  find(title: string): PageEntry | undefined;
}

const titleCollator = new Intl.Collator("ja");

/**
 * getPages() が返す配列は version ごとに同じなので、配列 + モードをキーに使い回す。
 * 索引の中身（build で絞るか）がモードで変わるため、モードを分ける。
 */
const indexes = new WeakMap<PageEntry[], Map<PreviewMode, PageIndex>>();

export function getPageIndex(pages: PageEntry[]): PageIndex {
  const mode = previewMode();
  let modes = indexes.get(pages);
  if (!modes) {
    modes = new Map();
    indexes.set(pages, modes);
  }

  let index = modes.get(mode);
  if (!index) {
    index = createPageIndex(pages);
    modes.set(mode, index);
  }
  return index;
}

function createPageIndex(pages: PageEntry[]): PageIndex {
  const targets = new Map<string, PageEntry>();

  for (const page of pages) {
    if (!pageInfo(page).visibility.build) continue;

    addKey(targets, pageInfo(page).title.toLowerCase(), page);
    addKey(targets, pageInfo(page).slug.toLowerCase(), page);
  }

  return {
    find(title) {
      return targets.get(title.toLowerCase());
    },
  };
}

function addKey(targets: Map<string, PageEntry>, key: string, page: PageEntry): void {
  const existing = targets.get(key);
  if (existing && existing !== page) {
    console.warn(
      `[content] タイトルまたは slug が重複しています: ${key} (${pageLabel(existing)} と ${pageLabel(page)})`,
    );
  }
  targets.set(key, page);
}

function pageLabel(page: PageEntry): string {
  return page.filePath ?? page.id;
}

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
  // ここで外しておくと、タイトル索引やパス索引からも自然に消える。
  const contentPages = pages.filter((page) => !isLinkPage(page));
  const buildPages = contentPages.filter((page) => pageInfo(page).visibility.build);
  const graphPages = buildPages.filter((page) => isGraph(pageInfo(page).visibility));
  const pageIndex = getPageIndex(contentPages);
  const pathIndex = createPathIndex(buildPages);

  const inputs = graphPages.map((page) => ({
    id: linkNodeId(page),
    entry: page,
    links: collectTargets(page, pageIndex, pathIndex).map(linkNodeId),
  }));

  return buildPageGraph(inputs, {
    compare: (a, b) => titleCollator.compare(pageInfo(a).title, pageInfo(b).title),
  });
}

function collectTargets(
  source: PageEntry,
  pageIndex: PageIndex,
  pathIndex: PathIndex,
): PageEntry[] {
  const body = pageInfo(source).visibleBody;

  if (isCosensePage(source)) {
    return collectLinks(getCosensePage(body))
      .map((target) => pageIndex.find(target))
      .filter((entry): entry is PageEntry => Boolean(entry));
  }

  const wiki = collectWikiTargets(body)
    .map((target) => pageIndex.find(target) ?? pathIndex.find(source, `/${target}/`))
    .filter((entry): entry is PageEntry => Boolean(entry));

  const hrefs = collectMarkdownHrefs(body, pageLabel(source))
    .map((href) => pathIndex.find(source, href))
    .filter((entry): entry is PageEntry => Boolean(entry));

  const seen = new Set<PageEntry>();
  return [...wiki, ...hrefs].filter((entry) => {
    if (seen.has(entry)) return false;
    seen.add(entry);
    return true;
  });
}

const ATTACHMENTS = new Set(ATTACHMENT_EXTENSIONS);

/**
 * Obsidian の `[[...]]` / `![[...]]` から、ページとして解決すべき target を拾う。
 *
 * 添付ファイルへの embed は除外する。`chatgpt:` のような typed ref は
 * ページ索引に無いので、この後の解決で落ちる。
 */
function collectWikiTargets(body: string): string[] {
  const targets = new Set<string>();

  for (const link of bodyLinksSpanned(body)) {
    if (link.kind === "markdown") continue;

    const target = normalizeWikiTarget(link.target);
    if (!target) continue;

    const extension = target.split(".").at(-1)?.toLowerCase();
    if (extension && ATTACHMENTS.has(extension)) continue;

    targets.add(target);
  }

  return [...targets];
}

function normalizeWikiTarget(target: string): string {
  return target
    .trim()
    .replace(/^\.\//u, "")
    .replace(/^\/+/u, "")
    .replace(/\.(?:md|mdx|csn)$/iu, "")
    .normalize("NFC");
}

function collectMarkdownHrefs(body: string, label: string): string[] {
  const hrefs: string[] = [];

  try {
    void walkTokens(marked.lexer(body), (token) => {
      if (token.type === "link") hrefs.push(token.href);
    });
  } catch (error) {
    throw new Error(`Markdown のリンクを解析できません: ${label}`, { cause: error });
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
    const raw = pageInfo(page).path;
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
        const url = new URL(href, new URL(pageInfo(source).path, SITE_URL));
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
