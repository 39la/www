import { mdxToMdast, markdownToMdast } from "satteri";
import { sameUrl } from "./url";

export type LinkEdgeKind = "wiki" | "markdown" | "cosense";

export interface LinkEdge {
  kind: LinkEdgeKind;
  /** wiki / cosense の target、または href。 */
  target: string;
  /** 通常のリンクの href。wiki では undefined。 */
  href?: string;
  label?: string;
}

export interface LinkIssue {
  kind: "dynamic-jsx" | "raw-html";
  target: string;
}

export interface ExtractedLinks {
  edges: LinkEdge[];
  /** URL だけの段落。prefetch 用に出現順で持つ。 */
  urlBlocks: string[][];
  issues: LinkIssue[];
}

interface MdNode {
  type: string;
  url?: string;
  value?: string;
  name?: string;
  attributes?: { name?: string; value?: unknown }[];
  children?: MdNode[];
  position?: { start?: { offset?: number } };
}

interface WalkContext {
  source: string;
  edges: LinkEdge[];
  urlBlocks: string[][];
  issues: LinkIssue[];
  urlBlockKeys: Set<string>;
}

/**
 * Markdown / MDX のリンクを、描画と同じ Sätteri の mdast から抽出する。
 *
 * - wiki link は source の `[[` で判別する（Sätteri は通常の link ノードにする）。
 * - MDX の静的 `<a href="...">` は markdown として扱い、動的 href は issue にする。
 * - 生 HTML の `<a>` は issue にする（描画側でも属性を付けない方針）。
 */
export function extractMarkdownLinks(source: string, format: "markdown" | "mdx"): ExtractedLinks {
  const result: ExtractedLinks = { edges: [], urlBlocks: [], issues: [] };
  const tree =
    format === "mdx"
      ? mdxToMdast(source, { features: { wikilinks: true, directive: true } })
      : markdownToMdast(source, { features: { wikilinks: true, directive: true } });

  walk(
    tree as unknown as MdNode,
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
  node: MdNode,
  parent: MdNode | undefined,
  context: WalkContext,
  skipUrlBlocks: boolean,
): void {
  const nextSkip =
    skipUrlBlocks || node.type === "blockquote" || node.type === "footnoteDefinition";

  if (node.type === "link") {
    collectLink(node, parent, context, nextSkip);
  } else if (node.type === "html") {
    collectRawHtml(node, context);
  } else if (
    (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") &&
    node.name === "a"
  ) {
    collectJsxAnchor(node, parent, context);
  }

  for (const child of node.children ?? []) walk(child, node, context, nextSkip);
}

function collectLink(
  node: MdNode,
  parent: MdNode | undefined,
  context: WalkContext,
  skipUrlBlocks: boolean,
): void {
  const href = node.url;
  if (!href) return;

  const isWiki = isWikiLink(node, context.source);
  context.edges.push({
    kind: isWiki ? "wiki" : "markdown",
    target: href,
    ...(isWiki ? {} : { href }),
    label: textOf(node),
  });

  if (!isWiki && !skipUrlBlocks && isHttpUrl(href) && parent?.type === "paragraph") {
    collectUrlBlock(parent, context);
  }
}

function collectJsxAnchor(node: MdNode, parent: MdNode | undefined, context: WalkContext): void {
  const href = attributeValue(node, "href");
  const label = textOf(node);

  if (typeof href !== "string") {
    context.issues.push({ kind: "dynamic-jsx", target: href === undefined ? "" : "expression" });
    return;
  }

  context.edges.push({ kind: "markdown", target: href, href, label });

  if (isHttpUrl(href) && parent?.type === "paragraph") {
    collectUrlBlock(parent, context);
  }
}

function collectRawHtml(node: MdNode, context: WalkContext): void {
  if (!node.value || !/<a\b/i.test(node.value)) return;

  for (const match of node.value.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/giu)) {
    const href = match[1];
    if (href) context.issues.push({ kind: "raw-html", target: href });
  }
}

function collectUrlBlock(paragraph: MdNode, context: WalkContext): void {
  const key = String(paragraph.position?.start?.offset ?? "");
  if (context.urlBlockKeys.has(key)) return;

  const hrefs: string[] = [];

  for (const child of paragraph.children ?? []) {
    if (child.type === "text") {
      if (child.value?.trim()) return;
      continue;
    }
    if (child.type === "break" || child.type === "br") continue;

    if (child.type === "link") {
      const href = child.url;
      if (!href || !isHttpUrl(href) || !sameUrl(textOf(child).trim(), href)) return;
      hrefs.push(href);
      continue;
    }

    if (child.type === "mdxJsxTextElement" && child.name === "a") {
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

function isWikiLink(node: MdNode, source: string): boolean {
  const offset = node.position?.start?.offset;
  return typeof offset === "number" && source.startsWith("[[", offset);
}

function attributeValue(node: MdNode, name: string): unknown {
  return node.attributes?.find((attribute) => attribute.name === name)?.value;
}

function textOf(node: MdNode): string {
  if (typeof node.value === "string") return node.value;
  return (node.children ?? []).map(textOf).join("");
}
