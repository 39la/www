/** 改行をそのまま改行として扱わない文脈。 */
const SKIP = new Set([
  "code",
  "inlineCode",
  "heading",
  "html",
  "mdxjsEsm",
  "mdxFlowExpression",
  "mdxTextExpression",
  "mdxJsxFlowElement",
  "mdxJsxTextElement",
]);

/**
 * Markdown の soft break（段落内の単一改行）を `<br>` にする。
 *
 * CommonMark の既定では soft break はスペースに畳まれる。Cosense 側は
 * もともと `<br>` を出しているので、Markdown / MDX も同じ見え方に揃える。
 * hard break（行末スペース2つ / `\`）はすでに break ノードなので触らない。
 */
export function softBreakMdastPlugin() {
  return {
    name: "soft-break",
    text(node: any, context: any) {
      if (!node.value.includes("\n")) return;

      let parent = context.parent(node);
      while (parent) {
        if (SKIP.has(parent.type)) return;
        parent = context.parent(parent);
      }

      const nodes: Array<{ type: string; value?: string }> = [];
      node.value.split("\n").forEach((part: string, index: number) => {
        if (index > 0) nodes.push({ type: "break" });
        if (part) nodes.push({ type: "text", value: part });
      });
      context.replaceNode(node, nodes);
    },
  };
}
