import type { DialectContext } from "./context";
import type { Node } from "./nodes";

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

export function transformSoftBreaks(root: Node, context: DialectContext): void {
  const walk = (node: Node): void => {
    if (SKIP.has(node.type) || node.type.startsWith("dialects:")) return;

    if (!("children" in node) || !Array.isArray(node.children)) return;
    const children = node.children;

    let changed = false;
    const next: Node[] = [];

    for (const child of children) {
      if (
        child &&
        child.type === "text" &&
        typeof child.value === "string" &&
        child.value.includes("\n")
      ) {
        changed = true;
        for (const [index, part] of child.value.split("\n").entries()) {
          if (index > 0) next.push({ type: "break" });
          if (part) next.push({ type: "text", value: part });
        }
        continue;
      }

      if (child) next.push(child);
    }

    if (changed) context.setChildren(node, next);

    for (const child of next) {
      if (child.type !== "text" && child.type !== "break") walk(child);
    }
  };

  walk(root);
}
