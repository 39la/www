import { pathToFileURL } from "node:url";
import { parseInner } from "@osdlc/markdown-link";
import * as unplugin from "@ox-content/unplugin";
import { splitFrontmatter } from "@saqula/content/frontmatter";
import rehypeSlug from "rehype-slug";
import rehypeStringify from "rehype-stringify";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { transformCallout } from "../../../satteri-dialects/src/core/callouts";
import { transformContainer } from "../../../satteri-dialects/src/core/containers";
import {
  resolveCalloutOptions,
  resolveContainerOptions,
} from "../../../satteri-dialects/src/options";
import { getContentImages } from "../content/images";
import { rehypeShiki } from "./highlight";
import { rehypeFigures } from "./figures";
import type { Page } from "@saqula/app-core/content/loader";
import { rehypeLinks } from "./rehype-links";
import { createVisitor, type Node } from "./visitor";

const TYPED_REF = /^[a-z][a-z0-9+.-]*:/iu;
const SOFT_BREAK_SKIP = new Set([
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

function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  if (!Array.isArray(node.children)) return;
  for (const child of node.children) walk(child, visit);
}

function normalizeKey(value: string): string {
  return value.normalize("NFC").trim().toLowerCase();
}

function createWikiIndex(pages: readonly Page[]): Map<string, Page> {
  const index = new Map<string, Page>();

  for (const page of pages) {
    const stem = page.relativePath
      .split("/")
      .at(-1)
      ?.replace(/\.[^.]+$/u, "");
    for (const key of [page.slug, page.title, page.relativePath.replace(/\.[^.]+$/u, ""), stem]) {
      if (!key) continue;
      const normalized = normalizeKey(key);
      if (normalized && !index.has(normalized)) index.set(normalized, page);
    }
  }

  return index;
}

function typedLabel(target: string): string {
  return target.split(":")[0] ?? target;
}

function resolveWikiLink(
  node: Node,
  context: ReturnType<typeof createVisitor>["visitor"],
  index: Map<string, Page>,
): void {
  const start = node.position?.start.offset;
  if (typeof start !== "number") return;

  const marker = context.source.lastIndexOf("[[", start);
  if (marker < 0 || start - marker > 2) return;

  const close = context.source.indexOf("]]", marker + 2);
  if (close < 0 || close < start) return;

  const parsed = parseInner(context.source.slice(marker + 2, close), false);
  if (!parsed) return;

  if (TYPED_REF.test(parsed.target)) {
    context.replaceNode(node, {
      type: "text",
      value: parsed.alias || typedLabel(parsed.target),
    });
    return;
  }

  const page = index.get(normalizeKey(parsed.target));

  if (page) {
    const fragment = parsed.heading
      ? `#${parsed.heading}`
      : parsed.block
        ? `#^${parsed.block}`
        : "";
    context.setField(node, "url", `${page.path}${fragment}`);
    return;
  }

  context.setField(node, "url", `/?q=${encodeURIComponent(parsed.target)}`);

  const data =
    node.data && typeof node.data === "object" && !Array.isArray(node.data) ? node.data : {};
  const properties =
    "hProperties" in data &&
    data.hProperties &&
    typeof data.hProperties === "object" &&
    !Array.isArray(data.hProperties)
      ? data.hProperties
      : {};
  const className =
    "className" in properties
      ? Array.isArray(properties.className)
        ? properties.className
        : typeof properties.className === "string"
          ? [properties.className]
          : []
      : [];

  context.setField(node, "data", {
    ...data,
    hProperties: { ...properties, className: [...className, "is-missing"] },
  });
}

function applyWikiLinks(
  root: Node,
  context: ReturnType<typeof createVisitor>["visitor"],
  pages: readonly Page[],
): void {
  const index = createWikiIndex(pages);
  const links: Node[] = [];

  walk(root, (node) => {
    if (node.type === "link") links.push(node);
  });

  for (const node of links) {
    if (node.type === "link") resolveWikiLink(node, context, index);
  }
}

function applyCallouts(root: Node, context: ReturnType<typeof createVisitor>["visitor"]): void {
  const options = resolveCalloutOptions(true);
  if (!options) return;

  const blockquotes: Node[] = [];
  walk(root, (node) => {
    if (node.type === "blockquote") blockquotes.push(node);
  });

  for (const node of blockquotes.reverse()) {
    if (node.type === "blockquote") transformCallout(node as never, context as never, options);
  }
}

interface ContainerRange {
  name: string;
  rest: string;
  openLine: number;
  closeLine: number;
}

export function normalizeFootnoteDefinitions(source: string): string {
  const lines = source.split("\n");
  const output: string[] = [];
  let fence: { char: string; length: number } | undefined;

  for (const line of lines) {
    if (fence) {
      output.push(line);
      const closing = new RegExp(`^\\s*${fence.char}{${fence.length},}\\s*$`, "u").test(line);
      if (closing) fence = undefined;
      continue;
    }

    const opening = /^\s*(`{3,}|~{3,})/u.exec(line);
    if (opening?.[1]) {
      const mark = opening[1];
      fence = { char: mark[0] ?? "`", length: mark.length };
      output.push(line);
      continue;
    }

    if (/^\[\^[^\]]+\]:/u.test(line)) {
      const previous = output.at(-1);
      if (previous !== undefined && previous.trim() !== "" && !/^\[\^[^\]]+\]:/u.test(previous)) {
        output.push("");
      }
    }

    output.push(line);
  }

  return output.join("\n");
}

function findContainerRanges(source: string): ContainerRange[] {
  const lines = source.split("\n");
  const stack: { name: string; rest: string; openLine: number }[] = [];
  const ranges: ContainerRange[] = [];
  let fence: { char: string; length: number } | undefined;

  for (const [index, line = ""] of lines.entries()) {
    if (fence) {
      const closing = new RegExp(`^\\s*${fence.char}{${fence.length},}\\s*$`, "u").test(line);
      if (closing) fence = undefined;
      continue;
    }

    const openingFence = /^\s*(`{3,}|~{3,})/u.exec(line);
    if (openingFence?.[1]) {
      const mark = openingFence[1];
      fence = { char: mark[0] ?? "`", length: mark.length };
      continue;
    }

    const opening = /^ {0,3}(:{3,})\s*([A-Za-z][\w-]*)(.*)$/u.exec(line);
    if (opening?.[2]) {
      stack.push({ name: opening[2], rest: opening[3] ?? "", openLine: index + 1 });
      continue;
    }

    if (/^ {0,3}:{3,}\s*$/u.test(line)) {
      const item = stack.pop();
      if (item) ranges.push({ ...item, closeLine: index + 1 });
    }
  }

  return ranges.sort((a, b) => b.openLine - a.openLine);
}

function collectTexts(node: Node, texts: Node[] = []): Node[] {
  if (node.type === "text") texts.push(node);
  if (!Array.isArray(node.children)) return texts;
  for (const child of node.children) collectTexts(child, texts);
  return texts;
}

function parseHeader(rest: string): { title: string; attributes: Record<string, string> } {
  const matched = /\{([^}]*)\}\s*$/u.exec(rest);
  const attributes: Record<string, string> = {};

  if (matched?.[1]) {
    for (const token of matched[1].split(/\s+/u)) {
      const [key, value] = token.split("=");
      if (key) attributes[key] = value ?? "true";
    }
  }

  return {
    title: rest.slice(0, matched?.index).trim(),
    attributes,
  };
}

function stripOpening(content: Node[], context: ReturnType<typeof createVisitor>["visitor"]): void {
  for (const text of collectTexts({ type: "root", children: content })) {
    if (typeof text.value !== "string") continue;
    const matched = /^ {0,3}:{3,}\s*[A-Za-z][\w-]*[^\n]*(?:\n|$)/u.exec(text.value);
    if (!matched) continue;
    text.value = text.value.slice(matched[0].length);
    if (text.value === "") context.removeNode(text);
    return;
  }
}

function stripClosing(content: Node[], context: ReturnType<typeof createVisitor>["visitor"]): void {
  const texts = collectTexts({ type: "root", children: content });

  for (let index = texts.length - 1; index >= 0; index -= 1) {
    const text = texts[index];
    if (!text || typeof text.value !== "string") continue;
    const matched = /\n?\s*:{3,}\s*$/u.exec(text.value);
    if (!matched || matched.index === undefined) continue;
    text.value = text.value.slice(0, matched.index);
    if (text.value === "") context.removeNode(text);
    return;
  }
}

function isEmptyParagraph(node: Node): boolean {
  return node.type === "paragraph" && (!node.children || node.children.length === 0);
}

function applyContainers(root: Node, context: ReturnType<typeof createVisitor>["visitor"]): void {
  const options = resolveContainerOptions(true);
  if (!options) return;

  for (const range of findContainerRanges(context.source)) {
    const children = root.children ?? [];
    let start = -1;

    for (const [index, child] of children.entries()) {
      const position = child.position;
      if (position && position.start.line >= range.openLine) {
        start = index;
        break;
      }
    }

    if (start === -1) continue;
    const first = children[start];
    if (!first?.position || first.position.start.line !== range.openLine) continue;

    let end = -1;
    for (let index = children.length - 1; index >= start; index -= 1) {
      const position = children[index]?.position;
      if (position && position.start.line <= range.closeLine) {
        end = index;
        break;
      }
    }

    if (end < start) continue;

    const content = children.slice(start, end + 1);
    stripOpening(content, context);
    stripClosing(content, context);

    const { title, attributes } = parseHeader(range.rest);
    const directiveChildren: Node[] = [];

    if (title) {
      directiveChildren.push({
        type: "paragraph",
        data: { directiveLabel: true },
        children: [{ type: "text", value: title }],
      });
    }

    directiveChildren.push(...content.filter((node) => !isEmptyParagraph(node)));

    const directive: Node = {
      type: "containerDirective",
      name: range.name,
      attributes,
      children: directiveChildren,
    };

    root.children?.splice(start, end - start + 1, directive);
    context.reindex();
    transformContainer(directive as never, context as never, options);
  }
}

function applyInlineFootnotes(
  root: Node,
  context: ReturnType<typeof createVisitor>["visitor"],
): void {
  const texts: Node[] = [];

  walk(root, (node) => {
    if (
      node.type === "text" &&
      typeof node.value === "string" &&
      /\^\[[^\]\n]*\]/u.test(node.value)
    ) {
      texts.push(node);
    }
  });

  let count = 0;

  for (const node of texts) {
    if (node.type !== "text" || typeof node.value !== "string") continue;

    let parent = context.parent(node);
    let skip = false;
    while (parent) {
      if (
        SOFT_BREAK_SKIP.has(parent.type) ||
        parent.type === "link" ||
        parent.type === "footnoteDefinition"
      ) {
        skip = true;
        break;
      }
      parent = context.parent(parent);
    }
    if (skip) continue;

    const match = /\^\[([^\]\n]*)\]/u.exec(node.value);
    if (!match || match.index === undefined) continue;

    const before = node.value.slice(0, match.index);
    const after = node.value.slice(match.index + match[0].length);
    const identifier = `inline-${++count}`;
    const replacement: Node[] = [];

    if (before) replacement.push({ type: "text", value: before });
    replacement.push({ type: "footnoteReference", identifier, label: identifier });
    if (after) replacement.push({ type: "text", value: after });

    context.replaceNode(node, replacement);
    context.appendChild(root, {
      type: "footnoteDefinition",
      identifier,
      label: identifier,
      children: [{ type: "paragraph", children: [{ type: "text", value: match[1] ?? "" }] }],
    });
  }
}

function applySoftBreaks(root: Node, context: ReturnType<typeof createVisitor>["visitor"]): void {
  const texts: Node[] = [];

  walk(root, (node) => {
    if (node.type === "text" && typeof node.value === "string" && node.value.includes("\n")) {
      texts.push(node);
    }
  });

  for (const node of texts) {
    if (node.type !== "text" || typeof node.value !== "string") continue;

    let parent = context.parent(node);
    let skip = false;
    while (parent) {
      if (SOFT_BREAK_SKIP.has(parent.type)) {
        skip = true;
        break;
      }
      parent = context.parent(parent);
    }
    if (skip) continue;

    const replacement: Node[] = [];

    node.value.split("\n").forEach((part, index) => {
      if (index > 0) replacement.push({ type: "break" });
      if (part) replacement.push({ type: "text", value: part });
    });

    context.replaceNode(node, replacement);
  }
}

export interface RenderedDialects {
  html: string;
  toc: ReturnType<typeof unplugin.extractTocFromMdast>;
  diagnostics: ReturnType<typeof createVisitor>["diagnostics"];
}

export async function renderDialects(
  source: string,
  filePath: string,
  pages: readonly Page[],
  siteUrl: string,
): Promise<RenderedDialects> {
  const { body } = splitFrontmatter(source, filePath);
  const normalized = normalizeFootnoteDefinitions(body);
  const tree = unplugin.parseMarkdownToMdast(normalized, {
    gfm: true,
    footnotes: true,
    tables: true,
    taskLists: true,
    strikethrough: true,
    wikiLinks: true,
    mdx: filePath.endsWith(".mdx"),
  }) as unknown as Node;

  const context = createVisitor(tree as never, normalized);
  const images = await getContentImages();
  const fileURL = pathToFileURL(filePath) as unknown as URL;
  const imageNodes: Node[] = [];

  walk(tree, (node) => {
    if (node.type === "image") imageNodes.push(node);
  });

  for (const node of imageNodes) {
    const image = node as Node & { url?: string };
    if (typeof image.url !== "string") continue;
    const resolved = images.resolveLocal(image.url, fileURL);
    if (resolved) image.url = resolved;
  }

  applyWikiLinks(tree, context.visitor, pages);
  applyCallouts(tree, context.visitor);
  applyContainers(tree, context.visitor);
  applyInlineFootnotes(tree, context.visitor);
  applySoftBreaks(tree, context.visitor);

  const toc = unplugin.extractTocFromMdast(tree as never, 3);
  const file = await unified()
    .use(unplugin.oxContentMdast, { gfm: true })
    .use((() => () => tree) as never)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeShiki())
    .use(rehypeFigures())
    .use(rehypeLinks(siteUrl))
    .use(rehypeSlug)
    .use(rehypeStringify, { allowDangerousHtml: true })
    .process("");

  return {
    html: String(file),
    toc,
    diagnostics: context.diagnostics,
  };
}
