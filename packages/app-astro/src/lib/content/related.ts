import { buildRelatedGraph, relatedFor, type Page, type PageGraph } from "@saqula/app-core";
import { entryFor, getPages, pageInfo, type PageEntry } from "./pages";

export interface TwoHopGroup {
  hub: PageEntry;
  entries: readonly PageEntry[];
}

export interface RelatedLinks {
  outgoing: readonly PageEntry[];
  incoming: readonly PageEntry[];
  twoHop: TwoHopGroup[];
}

const EMPTY_RELATIONS: RelatedLinks = {
  outgoing: [],
  incoming: [],
  twoHop: [],
};

let graphCache: { pages: PageEntry[]; graph: PageGraph<Page> } | undefined;

async function getLinkGraph(entries: PageEntry[]): Promise<PageGraph<Page>> {
  if (graphCache?.pages === entries) return graphCache.graph;

  const graph = buildRelatedGraph(entries.map((entry) => pageInfo(entry).page));
  graphCache = { pages: entries, graph };
  return graph;
}

export async function getRelatedLinks(entry: PageEntry): Promise<RelatedLinks> {
  const pages = await getPages();
  const graph = await getLinkGraph(pages);
  const related = relatedFor(pageInfo(entry).page, graph);

  return {
    outgoing: related.outgoing.map(entryFor),
    incoming: related.incoming.map(entryFor),
    twoHop: related.twoHop.map((group) => ({
      hub: entryFor(group.hub),
      entries: group.entries.map(entryFor),
    })),
  };
}

export { EMPTY_RELATIONS };
