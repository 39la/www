/**
 * ページのグラフ。
 *
 * このパッケージは「ページ情報からグラフを組む」ところまでを持つ。
 * 何をページとして扱うか、リンクをどう解決するか（タイトル / パス / 可視性）、
 * プレビューや関連ページの見せ方は呼び出し側の責務。
 */

export interface PageGraphInput<T> {
  /** 一意な ID。リンクはこの ID で張る。 */
  id: string;
  /** 元のページ情報。 */
  entry: T;
  /** このページから出るリンク（解決済みの ID）。 */
  links?: readonly string[];
  /** リンク先として解決してよいか。false なら被リンクを持たない。 */
  targetable?: boolean;
}

export type PageGraphIssue =
  | { kind: "duplicate-page"; id: string }
  | { kind: "self-link"; source: string }
  | { kind: "unknown-target"; source: string; target: string }
  | { kind: "non-targetable-target"; source: string; target: string };

export interface PageGraphOptions<T> {
  /** `outgoingEntries` / `incomingEntries` / `neighbors` と、対応する ID 配列の並び。同値なら入力順。 */
  compare?: (a: T, b: T) => number;
  /** 辺を捨てた理由を受け取る。省略時は通知しない。 */
  onIssue?: (issue: PageGraphIssue) => void;
}

export interface PageGraphNode<T> {
  id: string;
  entry: T;
  /** リンク先として解決してよいか。false なら被リンクを持たない。 */
  targetable: boolean;
  /** このページから出るリンク先の ID。所属判定用。 */
  outgoing: ReadonlySet<string>;
  /** このページへ入るリンク元の ID。所属判定用。 */
  incoming: ReadonlySet<string>;
  /** `outgoingEntries` と同じ順・同じ長さの ID。 */
  outgoingIds: readonly string[];
  /** `incomingEntries` と同じ順・同じ長さの ID。 */
  incomingIds: readonly string[];
  /** `neighbors` と同じ順・同じ長さの ID。 */
  neighborIds: readonly string[];
  /** outgoing と incoming の和集合。重複なし。 */
  neighbors: readonly T[];
  outgoingEntries: readonly T[];
  incomingEntries: readonly T[];
}

export interface PageGraph<T> {
  nodes: ReadonlyMap<string, PageGraphNode<T>>;
}

interface MutableNode<T> extends Omit<PageGraphNode<T>, "outgoing" | "incoming"> {
  outgoing: Set<string>;
  incoming: Set<string>;
}

/**
 * ページ情報から有向グラフを組む。
 *
 * - 自分自身へのリンク、存在しない ID、`targetable: false` のページへのリンクは捨てる。
 * - 同じ ID のページが複数あるときは後勝ち。
 * - `neighbors` などの配列は `compare` で並べる。同値なら入力順。
 * - 捨てた辺は `onIssue` で通知する（省略時は通知しない）。
 */
export function buildPageGraph<T>(
  pages: readonly PageGraphInput<T>[],
  options: PageGraphOptions<T> = {},
): PageGraph<T> {
  const { compare, onIssue } = options;

  // 同じ ID が複数あるときは最後の指定を採用する（辺もそのページのものだけ）。
  const inputs = new Map<string, PageGraphInput<T>>();
  for (const page of pages) {
    if (inputs.has(page.id)) onIssue?.({ kind: "duplicate-page", id: page.id });
    inputs.set(page.id, page);
  }

  const nodes = new Map<string, MutableNode<T>>();
  const order = new Map<string, number>();

  for (const page of inputs.values()) {
    order.set(page.id, order.size);
    nodes.set(page.id, {
      id: page.id,
      entry: page.entry,
      targetable: page.targetable ?? true,
      outgoing: new Set<string>(),
      incoming: new Set<string>(),
      outgoingIds: [],
      incomingIds: [],
      neighborIds: [],
      neighbors: [],
      outgoingEntries: [],
      incomingEntries: [],
    });
  }

  for (const page of inputs.values()) {
    const source = nodes.get(page.id);
    if (!source) continue;

    for (const targetId of page.links ?? []) {
      if (targetId === page.id) {
        onIssue?.({ kind: "self-link", source: page.id });
        continue;
      }

      const target = nodes.get(targetId);
      if (!target) {
        onIssue?.({ kind: "unknown-target", source: page.id, target: targetId });
        continue;
      }

      if (!target.targetable) {
        onIssue?.({ kind: "non-targetable-target", source: page.id, target: targetId });
        continue;
      }

      source.outgoing.add(targetId);
      target.incoming.add(source.id);
    }
  }

  // 比較順位を1回だけ決める。同値は入力順に落とす。
  const rank = createRank(nodes, order, compare);

  for (const node of nodes.values()) {
    node.outgoingIds = sortIds(node.outgoing, rank);
    node.incomingIds = sortIds(node.incoming, rank);
    node.outgoingEntries = node.outgoingIds.map((id) => mustGet(nodes, id).entry);
    node.incomingEntries = node.incomingIds.map((id) => mustGet(nodes, id).entry);

    const neighborIds = new Set([...node.outgoing, ...node.incoming]);
    node.neighborIds = sortIds(neighborIds, rank);
    node.neighbors = node.neighborIds.map((id) => mustGet(nodes, id).entry);
  }

  return { nodes };
}

function createRank<T>(
  nodes: ReadonlyMap<string, PageGraphNode<T>>,
  order: ReadonlyMap<string, number>,
  compare: ((a: T, b: T) => number) | undefined,
): ReadonlyMap<string, number> {
  if (!compare) return order;

  const ranked = [...nodes.keys()].sort(
    (a, b) =>
      compare(mustGet(nodes, a).entry, mustGet(nodes, b).entry) ||
      mustGet(order, a) - mustGet(order, b),
  );

  return new Map(ranked.map((id, index) => [id, index]));
}

function sortIds(ids: ReadonlySet<string>, rank: ReadonlyMap<string, number>): readonly string[] {
  return [...ids].sort((a, b) => mustGet(rank, a) - mustGet(rank, b));
}

function mustGet<K, V>(map: ReadonlyMap<K, V>, key: K): V {
  const value = map.get(key);
  if (value === undefined) throw new Error(`graph の不変条件が壊れています: ${String(key)}`);
  return value;
}
