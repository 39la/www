import { describe, expect, test } from "bun:test";
import { visibilityMdastPlugin } from "../src/satteri";

function context(source: string) {
  const removed: unknown[] = [];
  const ctx = {
    source,
    sourceFormat: "mdx",
    data: {} as Record<string, unknown>,
    removeNode: (node: unknown) => removed.push(node),
    replaceNode: () => {},
    wrapNode: () => {},
    report: () => {},
  };

  return { ctx, removed };
}

const expression = (line: number) => ({
  position: { start: { line, column: 1 }, end: { line, column: 1 } },
  value: "1 + 1",
});

describe("visibilityMdastPlugin の MDX 式", () => {
  test("visibility マーカーが無い文書の flow expression は消さない", () => {
    const plugin = visibilityMdastPlugin() as any;
    const { ctx, removed } = context("本文\n\n{1 + 1}\n");

    plugin.before(null, ctx);
    plugin.mdxFlowExpression(expression(3), ctx);

    expect(removed).toHaveLength(0);
  });

  test("visibility マーカーの行の expression は消す", () => {
    const plugin = visibilityMdastPlugin({ markers: { hidden: { render: false } } }) as any;
    const { ctx, removed } = context(
      "{/* visibility:hidden */}\n中身\n{/* /visibility:hidden */}\n",
    );

    plugin.before(null, ctx);
    plugin.mdxFlowExpression(expression(1), ctx);
    plugin.mdxFlowExpression(expression(2), ctx);

    // マーカー行だけ消す。非表示区間の中の式は mark に回す（ここでは remove）。
    expect(removed).toHaveLength(2);
  });

  test("非表示の外にある expression は消さない", () => {
    const plugin = visibilityMdastPlugin({ markers: { hidden: { render: false } } }) as any;
    const { ctx, removed } = context(
      "{/* visibility:hidden */}\n中身\n{/* /visibility:hidden */}\n\n{1 + 1}\n",
    );

    plugin.before(null, ctx);
    plugin.mdxFlowExpression(expression(5), ctx);

    expect(removed).toHaveLength(0);
  });
});
