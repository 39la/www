import type { Element, Nodes as HastNode } from "hast";

export type { Element };

type ElementContent = Element["children"][number];

/**
 * 画像キャプションの変換が使う hast の編集 API。
 *
 * Sätteri の `HastVisitorContext` をそのまま要求しない。
 * プラグインとして動かすときは `plugin.ts` が適合させる。
 */
export interface FigureContext {
  replaceNode(node: HastNode, replacement: HastNode | HastNode[]): void;
}

export function transformFigureHast(node: Element, context: FigureContext): void {
  const [media, ...rest] = node.children;
  if (!isMedia(media)) return;

  if (rest.length < 2) return;

  const caption = rest.at(-1);
  if (caption?.type !== "element" || caption.tagName !== "em") return;

  const between = rest.slice(0, -1);
  if (!between.every(isLineBreak)) return;

  context.replaceNode(node, {
    type: "element",
    tagName: "figure",
    properties: { className: ["image"] },
    children: [
      media,
      {
        type: "element",
        tagName: "figcaption",
        properties: {},
        children: caption.children,
      },
    ],
  });
}

function isMedia(node: ElementContent | undefined): node is Element {
  if (!node) return false;
  if (node.type !== "element") return false;
  if (node.tagName === "img") return true;
  if (node.tagName !== "a") return false;

  const children = node.children.filter(
    (child) => !(child.type === "text" && child.value.trim() === ""),
  );
  return children.length === 1 && children[0]?.type === "element" && children[0].tagName === "img";
}

function isLineBreak(node: ElementContent): boolean {
  if (node.type === "element" && node.tagName === "br") return true;
  return node.type === "text" && node.value.includes("\n") && node.value.trim() === "";
}
