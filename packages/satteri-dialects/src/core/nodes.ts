import type { Paragraph, PhrasingContent, Text } from "mdast";
import type { Custom, MdastNode } from "satteri";

/** このパッケージが組み立てる mdast ノード。 */
export type Node = MdastNode | Custom;

/**
 * `data.hName` / `data.hProperties` で HTML 要素になる custom node を作る。
 *
 * Sätteri は custom node の parent を `hName`（既定 `<div>`）で描画し、
 * `hProperties` をマージして children を描画する。
 */
export function element(
  tag: string,
  properties: Record<string, unknown> = {},
  children: Node[] = [],
): Custom {
  return {
    type: `satteri-dialects:${tag}`,
    data: { hName: tag, hProperties: properties },
    children,
  };
}

export function text(value: string): Text {
  return { type: "text", value };
}

export function paragraph(children: PhrasingContent[]): Paragraph {
  return { type: "paragraph", children };
}

interface TextContentNode {
  type?: string;
  value?: unknown;
  children?: unknown[];
}

/** mdast-util-to-string 相当。directive の label などから本文を取り出す。 */
export function textContent(nodes: readonly unknown[]): string {
  let output = "";

  for (const item of nodes) {
    if (item === null || typeof item !== "object") continue;

    const node = item as TextContentNode;

    if (node.type === "text" || node.type === "inlineCode") {
      if (typeof node.value === "string") output += node.value;
      continue;
    }

    if (node.type === "break") {
      output += " ";
      continue;
    }

    if (Array.isArray(node.children)) {
      output += textContent(node.children);
    }
  }

  return output;
}
