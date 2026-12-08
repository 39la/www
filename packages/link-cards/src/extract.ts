import type { Nodes as MdastNode } from "mdast";
import { isRecord } from "./json";
import { sameUrl } from "./url";

type LinkEdge =
  | { kind: "wiki"; target: string; label?: string }
  | { kind: "markdown"; target: string; href: string; label?: string };

interface LinkIssue {
  kind: "dynamic-jsx" | "raw-html";
  target: string;
}

export interface ExtractedLinks {
  edges: LinkEdge[];
  /** URL だけの段落。prefetch 用に出現順で持つ。 */
  urlBlocks: string[][];
  issues: LinkIssue[];
}

interface JsxAttribute {
  type: string;
  name?: string;
  value?: unknown;
}

interface JsxElement {
  type: "mdxJsxFlowElement" | "mdxJsxTextElement";
  name?: string | null;
  attributes?: readonly JsxAttribute[];
  children?: Node[];
  position?: MdastNode["position"];
}

export type Node = MdastNode | JsxElement;

type LinkNode = Extract<MdastNode, { type: "link" }>;
type HtmlNode = Extract<MdastNode, { type: "html" }>;
type ParagraphNode = Extract<MdastNode, { type: "paragraph" }>;
type JsxNode = JsxElement;

interface WalkContext {
  source: string;
  edges: LinkEdge[];
  urlBlocks: string[][];
  issues: LinkIssue[];
  urlBlockKeys: Set<string>;
}

/**
 * Markdown / MDX の mdast からリンクを抽出する。
 *
 * - wiki link は source の `[[` で判別する（パーサは通常の link ノードにする）。
 * - MDX の静的 `<a href="...">` は markdown として扱い、動的 href は issue にする。
 * - 生 HTML の `<a>` は issue にする（描画側でも属性を付けない方針）。
 */
export function extractMarkdownLinksFromTree(tree: Node, source: string): ExtractedLinks {
  const result: ExtractedLinks = { edges: [], urlBlocks: [], issues: [] };

  walk(
    tree,
    undefined,
    {
      source,
      edges: result.edges,
      urlBlocks: result.urlBlocks,
      issues: result.issues,
      urlBlockKeys: new Set(),
    },
    false,
  );

  return result;
}

function walk(
  node: Node,
  parent: Node | undefined,
  context: WalkContext,
  skipUrlBlocks: boolean,
): void {
  const nextSkip =
    skipUrlBlocks || node.type === "blockquote" || node.type === "footnoteDefinition";

  if (isLinkNode(node)) {
    collectLink(node, parent, context, nextSkip);
  } else if (isHtmlNode(node)) {
    collectRawHtml(node, context);
  } else if (isJsxAnchor(node)) {
    collectJsxAnchor(node, parent, context);
  }

  for (const child of childrenOf(node)) walk(child, node, context, nextSkip);
}

function collectLink(
  node: LinkNode,
  parent: Node | undefined,
  context: WalkContext,
  skipUrlBlocks: boolean,
): void {
  const href = node.url;
  if (!href) return;

  const isWiki = isWikiLink(node, context.source);
  if (isWiki) {
    context.edges.push({ kind: "wiki", target: href, label: textOf(node) });
  } else {
    context.edges.push({ kind: "markdown", target: href, href, label: textOf(node) });
  }

  if (!isWiki && !skipUrlBlocks && isHttpUrl(href) && isParagraph(parent)) {
    collectUrlBlock(parent, context);
  }
}

function collectJsxAnchor(node: JsxNode, parent: Node | undefined, context: WalkContext): void {
  const href = attributeValue(node, "href");
  const label = textOf(node);

  if (typeof href !== "string") {
    context.issues.push({ kind: "dynamic-jsx", target: href === undefined ? "" : "expression" });
    return;
  }

  context.edges.push({ kind: "markdown", target: href, href, label });

  if (isHttpUrl(href) && isParagraph(parent)) {
    collectUrlBlock(parent, context);
  }
}

function collectRawHtml(node: HtmlNode, context: WalkContext): void {
  if (!node.value || !/<a\b/i.test(node.value)) return;

  for (const match of node.value.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/giu)) {
    const href = match[1];
    if (href) context.issues.push({ kind: "raw-html", target: href });
  }
}

function collectUrlBlock(paragraph: ParagraphNode, context: WalkContext): void {
  const key = String(paragraph.position?.start.offset ?? "");
  if (context.urlBlockKeys.has(key)) return;

  const hrefs: string[] = [];

  for (const child of paragraph.children) {
    if (child.type === "text") {
      if (child.value.trim()) return;
      continue;
    }
    if (child.type === "break") continue;

    if (child.type === "link") {
      const href = child.url;
      if (!href || !isHttpUrl(href) || !sameUrl(textOf(child).trim(), href)) return;
      hrefs.push(href);
      continue;
    }

    if (isJsxAnchor(child)) {
      const href = attributeValue(child, "href");
      if (typeof href !== "string" || !isHttpUrl(href) || !sameUrl(textOf(child).trim(), href)) {
        return;
      }
      hrefs.push(href);
      continue;
    }

    return;
  }

  if (hrefs.length > 0) {
    context.urlBlockKeys.add(key);
    context.urlBlocks.push(hrefs);
  }
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//iu.test(value.trim()) || value.trim().startsWith("//");
}

function isWikiLink(node: LinkNode, source: string): boolean {
  const offset = node.position?.start.offset;
  return typeof offset === "number" && source.startsWith("[[", offset);
}

function attributeValue(node: JsxNode, name: string): unknown {
  return node.attributes?.find(
    (attribute) => attribute.type === "mdxJsxAttribute" && attribute.name === name,
  )?.value;
}

function textOf(node: Node): string {
  if ("value" in node && typeof node.value === "string") return node.value;
  return childrenOf(node).map(textOf).join("");
}

function childrenOf(node: Node): readonly Node[] {
  return "children" in node && Array.isArray(node.children) ? node.children.filter(isNode) : [];
}

function isNode(value: unknown): value is Node {
  return isRecord(value) && typeof value.type === "string";
}

function isLinkNode(node: Node): node is LinkNode {
  return node.type === "link" && "url" in node;
}

function isHtmlNode(node: Node): node is HtmlNode {
  return node.type === "html" && "value" in node;
}

function isParagraph(node: Node | undefined): node is ParagraphNode {
  return node?.type === "paragraph" && "children" in node;
}

function isJsxAnchor(node: Node): node is JsxNode {
  return (
    (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") &&
    "name" in node &&
    node.name === "a"
  );
}
