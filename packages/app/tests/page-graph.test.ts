import { describe, expect, test } from "bun:test";
import {
  buildPageGraph,
  type PageGraphInput,
  type PageGraphIssue,
} from "../src/lib/links/page-graph";

interface Page {
  id: string;
  title: string;
}

function page(
  id: string,
  title: string,
  links: string[] = [],
  targetable = true,
): PageGraphInput<Page> {
  return { id, entry: { id, title }, links, targetable };
}

describe("buildPageGraph", () => {
  test("リンクから outgoing / incoming / neighbors を作る", () => {
    const graph = buildPageGraph([
      page("a", "A", ["b", "c"]),
      page("b", "B", ["c"]),
      page("c", "C"),
    ]);

    expect([...graph.nodes.get("a")!.outgoing]).toEqual(["b", "c"]);
    expect([...graph.nodes.get("b")!.incoming]).toEqual(["a"]);
    expect(graph.nodes.get("b")!.neighbors.map((entry) => entry.id)).toEqual(["a", "c"]);
    expect(graph.nodes.get("c")!.incoming.size).toBe(2);
  });

  test("自分自身・存在しない ID・targetable: false は辺にしない", () => {
    const graph = buildPageGraph([
      page("a", "A", ["a", "missing", "b"]),
      page("b", "B", [], false),
    ]);

    expect([...graph.nodes.get("a")!.outgoing]).toEqual([]);
    expect([...graph.nodes.get("b")!.incoming]).toEqual([]);
  });

  test("同じ ID は後勝ちで、辺は一度だけ張る", () => {
    const graph = buildPageGraph([
      page("a", "A", ["b"]),
      page("a", "A2", ["c"]),
      page("b", "B"),
      page("c", "C"),
    ]);

    expect(graph.nodes.size).toBe(3);
    expect(graph.nodes.get("a")!.entry.title).toBe("A2");
    expect([...graph.nodes.get("a")!.outgoing]).toEqual(["c"]);
  });

  test("compare で neighbors の並びを決める", () => {
    const graph = buildPageGraph([page("a", "A", ["c", "b"]), page("b", "B"), page("c", "C")], {
      compare: (x, y) => x.title.localeCompare(y.title),
    });

    expect(graph.nodes.get("a")!.neighbors.map((entry) => entry.id)).toEqual(["b", "c"]);
  });

  test("順序付き ID は entry 配列と同じ順・同じ長さになる", () => {
    const graph = buildPageGraph([page("a", "A", ["c", "b"]), page("b", "B"), page("c", "C")], {
      compare: (x, y) => x.title.localeCompare(y.title),
    });

    const a = graph.nodes.get("a")!;
    expect(a.outgoingIds).toEqual(a.outgoingEntries.map((entry) => entry.id));
    expect(a.incomingIds).toEqual([]);
    expect(a.neighborIds).toEqual(a.neighbors.map((entry) => entry.id));

    const b = graph.nodes.get("b")!;
    expect(b.incomingIds).toEqual(["a"]);
    expect(b.neighborIds).toEqual(["a"]);
  });

  test("targetable をノードに公開する", () => {
    const graph = buildPageGraph([
      page("a", "A", ["b"]),
      page("b", "B", [], false),
      page("c", "C"),
    ]);

    expect(graph.nodes.get("a")!.targetable).toBe(true);
    expect(graph.nodes.get("b")!.targetable).toBe(false);
    expect(graph.nodes.get("c")!.targetable).toBe(true);
  });

  test("targetable: false のページから出るリンクは辺になる", () => {
    const graph = buildPageGraph([page("a", "A", ["b"], false), page("b", "B")]);

    expect(graph.nodes.get("a")!.outgoingIds).toEqual(["b"]);
    expect(graph.nodes.get("b")!.incomingIds).toEqual(["a"]);
  });

  test("compare が同値を返したら入力順になる", () => {
    const graph = buildPageGraph([page("a", "A", ["c", "b"]), page("b", "B"), page("c", "C")], {
      compare: () => 0,
    });

    expect(graph.nodes.get("a")!.neighborIds).toEqual(["b", "c"]);
  });

  test("空の入力でもグラフを作れる", () => {
    const graph = buildPageGraph([]);

    expect(graph.nodes.size).toBe(0);
  });

  test("onIssue で落とした辺を知らせる", () => {
    const issues: PageGraphIssue[] = [];

    buildPageGraph([page("a", "A", ["a", "missing", "b"]), page("b", "B", [], false)], {
      onIssue: (issue) => issues.push(issue),
    });

    expect(issues).toEqual([
      { kind: "self-link", source: "a" },
      { kind: "unknown-target", source: "a", target: "missing" },
      { kind: "non-targetable-target", source: "a", target: "b" },
    ]);
  });

  test("同じ ID は duplicate-page として通知する", () => {
    const issues: PageGraphIssue[] = [];

    buildPageGraph(
      [page("a", "A", ["b"]), page("b", "B"), page("a", "A2", ["c"]), page("c", "C")],
      { onIssue: (issue) => issues.push(issue) },
    );

    expect(issues).toEqual([{ kind: "duplicate-page", id: "a" }]);
  });

  test("同じリンクの重複は通知しない", () => {
    const issues: PageGraphIssue[] = [];

    const graph = buildPageGraph([page("a", "A", ["b", "b"]), page("b", "B")], {
      onIssue: (issue) => issues.push(issue),
    });

    expect(issues).toEqual([]);
    expect(graph.nodes.get("a")!.outgoingIds).toEqual(["b"]);
  });
});
