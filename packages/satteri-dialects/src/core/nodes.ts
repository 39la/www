import type { Nodes as MdastNode, Paragraph, PhrasingContent, Text } from "mdast";

/** mdast に足す、`data.hName` / `data.hProperties` 付きの custom ノード。 */
export interface Custom {
  type: string;
  children?: Node[];
  value?: string;
  data?: Record<string, unknown>;
  position?: MdastNode["position"];
}

/** このパッケージが扱う mdast ノード。 */
export type Node = MdastNode | Custom;

/** `:::` で書く directive。Sätteri の directive 型と同じ形。 */
export interface Directive {
  type: "containerDirective" | "leafDirective" | "textDirective";
  name: string;
  attributes?: Record<string, string | null | undefined> | null;
  children: Node[];
  position?: MdastNode["position"];
}

export type ElementProperties = Record<
  string,
  string | number | boolean | (string | number)[] | null
>;

/**
 * `data.hName` / `data.hProperties` で HTML 要素になる custom node を作る。
 *
 * Sätteri は custom node の parent を `hName`（既定 `<div>`）で描画し、
 * `hProperties` をマージして children を描画する。
 */
export function element(
  tag: string,
  properties: ElementProperties = {},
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

/** mdast-util-to-string 相当。directive の label などから本文を取り出す。 */
export function textContent(nodes: readonly unknown[]): string {
  let output = "";

  for (const item of nodes) {
    if (!isRecord(item) || typeof item.type !== "string") continue;

    if (item.type === "text" || item.type === "inlineCode") {
      if (typeof item.value === "string") output += item.value;
      continue;
    }

    if (item.type === "break") {
      output += " ";
      continue;
    }

    if (Array.isArray(item.children)) {
      output += textContent(item.children);
    }
  }

  return output;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
