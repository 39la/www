import { pathToFileURL } from "node:url";
import { parseInner } from "@osdlc/markdown-link";
import type { Element } from "hast";
import type { Image as MdastImage } from "mdast";
import {
  decideWikiEmbed,
  decideWikiLink,
  resolveCalloutOptions,
  resolveContainerOptions,
  resolveFigureOptions,
  resolveInlineFootnotes,
  resolveWikiLinksOptions,
  transformCallout,
  transformFigureHast,
  transformLocalImage,
  transformSoftBreaks,
  resolveContainer,
  type DialectContext,
  type DialectDiagnostic,
  type LocalImagesOptions,
  type SatteriDialectsOptions,
} from "../core";

export type OxMarkdownNode = {
  type: string;
  name?: string | null;
  children?: OxMarkdownNode[];
  value?: unknown;
  url?: unknown;
  alt?: unknown;
  data?: Record<string, unknown>;
  position?: {
    start: { line: number; column: number; offset?: number };
    end: { line: number; column: number; offset?: number };
  };
  [key: string]: unknown;
};

export interface OxTransformContext {
  filePath?: string;
}

export interface OxMarkdownTransformer {
  name: string;
  transform(ast: OxMarkdownNode, context?: OxTransformContext): OxMarkdownNode;
}

export interface OxPreparedSource {
  source: string;
  warnings: string[];
}

const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i;
const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const WIKI_SCAN = /(!?)\[\[([^\]\n]+)\]\]/gu;

function asOxNode(value: unknown): OxMarkdownNode {
  return value as OxMarkdownNode;
}

function childrenOf(node: OxMarkdownNode): OxMarkdownNode[] {
  return Array.isArray(node.children) ? node.children : [];
}

function mergeAdjacentText(node: OxMarkdownNode): void {
  const children = node.children;
  if (!Array.isArray(children)) return;

  const merged: OxMarkdownNode[] = [];
  for (const child of children) {
    const last = merged.at(-1);
    if (
      last &&
      last.type === "text" &&
      child.type === "text" &&
      typeof last.value === "string" &&
      typeof child.value === "string"
    ) {
      last.value += child.value;
      continue;
    }
    merged.push(child);
  }

  node.children = merged;
  for (const child of merged) mergeAdjacentText(child);
}

function createOxContext(root: OxMarkdownNode): DialectContext {
  const parents = new WeakMap<OxMarkdownNode, OxMarkdownNode>();
  const diagnostics: DialectDiagnostic[] = [];

  const index = (node: OxMarkdownNode, parent?: OxMarkdownNode): void => {
    if (parent) parents.set(node, parent);
    for (const child of childrenOf(node)) index(child, node);
  };

  index(root);

  const replaceNode = (
    node: OxMarkdownNode,
    replacement: OxMarkdownNode | OxMarkdownNode[],
  ): void => {
    const parent = parents.get(node);
    if (!parent?.children) return;
    const position = parent.children.indexOf(node);
    if (position === -1) return;
    const next = Array.isArray(replacement) ? replacement : [replacement];
    parent.children.splice(position, 1, ...next);
    for (const child of next) index(child, parent);
  };

  return {
    source: "",
    replaceNode(node, replacement) {
      replaceNode(asOxNode(node), asOxNode(replacement));
    },
    removeNode(node) {
      replaceNode(asOxNode(node), []);
    },
    appendChild(node, child) {
      const parent = asOxNode(node);
      if (!parent.children) parent.children = [];
      const next = (Array.isArray(child) ? child : [child]).map(asOxNode);
      parent.children.push(...next);
      for (const item of next) index(item, parent);
    },
    setUrl(node, value) {
      asOxNode(node).url = value;
    },
    setAlt(node, value) {
      asOxNode(node).alt = value;
    },
    setData(node, value) {
      asOxNode(node).data = value;
    },
    setChildren(node, children) {
      const parent = asOxNode(node);
      parent.children = children.map(asOxNode);
      for (const child of parent.children) index(child, parent);
    },
    report(diagnostic) {
      diagnostics.push(diagnostic);
    },
  };
}

function collectByType(root: OxMarkdownNode, type: string): OxMarkdownNode[] {
  const found: OxMarkdownNode[] = [];
  const walk = (node: OxMarkdownNode): void => {
    if (node.type === type) found.push(node);
    for (const child of childrenOf(node)) walk(child);
  };
  walk(root);
  return found;
}

const SKIP_INLINE = new Set([
  "code",
  "inlineCode",
  "html",
  "mdxjsEsm",
  "mdxFlowExpression",
  "mdxTextExpression",
  "mdxJsxFlowElement",
  "mdxJsxTextElement",
]);

const WIKI_SKIP = new Set([...SKIP_INLINE, "link", "linkReference"]);

function applyWikiLinks(
  root: OxMarkdownNode,
  context: DialectContext,
  options: NonNullable<ReturnType<typeof resolveWikiLinksOptions>>,
  fileURL: URL | undefined,
): void {
  const walk = (node: OxMarkdownNode, skip: boolean): void => {
    const blocked = skip || WIKI_SKIP.has(node.type);

    if (
      !blocked &&
      node.type === "text" &&
      typeof node.value === "string" &&
      node.value.includes("[[")
    ) {
      const replacement = scanWikiText(node.value, options, fileURL);
      if (replacement) {
        context.replaceNode(node as never, replacement as never);
        return;
      }
    }

    for (const child of childrenOf(node)) walk(child, blocked);
  };
  walk(root, false);
}

function scanWikiText(
  value: string,
  options: NonNullable<ReturnType<typeof resolveWikiLinksOptions>>,
  fileURL: URL | undefined,
): OxMarkdownNode[] | null {
  const matches = [...value.matchAll(WIKI_SCAN)];
  if (matches.length === 0) return null;

  const nodes: OxMarkdownNode[] = [];
  let cursor = 0;

  for (const match of matches) {
    const index = match.index ?? 0;
    const before = value.slice(cursor, index);
    if (before) nodes.push({ type: "text", value: before });

    const embed = match[1] === "!";
    const inner = match[2] ?? "";
    const parsed = parseInner(inner, embed);
    if (!parsed) {
      nodes.push({ type: "text", value: match[0] });
      cursor = index + match[0].length;
      continue;
    }

    if (embed) {
      const decision = decideWikiEmbed(parsed, options, { fileURL });
      if (decision.kind === "text") {
        nodes.push({ type: "text", value: decision.value });
      } else if (decision.kind === "link") {
        nodes.push({
          type: "link",
          url: decision.href,
          children: [{ type: "text", value: decision.label }],
        });
      } else {
        const properties: Record<string, unknown> = {};
        if (decision.width !== null) properties.width = decision.width;
        if (decision.height !== null) properties.height = decision.height;
        const image: OxMarkdownNode = { type: "image", url: decision.href, alt: decision.alt };
        if (Object.keys(properties).length > 0) image.data = { hProperties: properties };
        nodes.push(image);
      }
    } else {
      const decision = decideWikiLink(parsed, options, { fileURL });
      if (decision.kind === "text") {
        nodes.push({ type: "text", value: decision.value });
      } else {
        const link: OxMarkdownNode = {
          type: "link",
          url: decision.href,
          children: [{ type: "text", value: parsed.alias || parsed.target }],
        };
        if (decision.missing) link.data = { hProperties: { className: ["is-missing"] } };
        nodes.push(link);
      }
    }

    cursor = index + match[0].length;
  }

  const after = value.slice(cursor);
  if (after) nodes.push({ type: "text", value: after });
  return nodes;
}

function applyLocalImages(
  root: OxMarkdownNode,
  context: DialectContext,
  options: LocalImagesOptions,
  fileURL: URL | undefined,
): void {
  const walk = (node: OxMarkdownNode): void => {
    if (
      node.type === "image" &&
      typeof node.url === "string" &&
      node.url &&
      !ABSOLUTE.test(node.url)
    ) {
      transformLocalImage(node as never as MdastImage, context as never, options, fileURL);
    }
    for (const child of childrenOf(node)) walk(child);
  };
  walk(root);
}

const FOOTNOTE_PHRASING = new Set([
  "text",
  "emphasis",
  "strong",
  "delete",
  "html",
  "inlineCode",
  "break",
  "link",
  "image",
  "linkReference",
  "imageReference",
  "footnoteReference",
  "inlineMath",
  "superscript",
  "subscript",
  "mdxJsxTextElement",
  "mdxTextExpression",
]);

const FOOTNOTE_SKIP = new Set([
  "code",
  "inlineCode",
  "heading",
  "html",
  "mdxjsEsm",
  "mdxFlowExpression",
  "mdxTextExpression",
  "mdxJsxFlowElement",
  "mdxJsxTextElement",
  "link",
  "linkReference",
  "footnoteDefinition",
]);

function isEscapedAt(value: string, index: number): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && value[i] === "\\"; i -= 1) count += 1;
  return count % 2 === 1;
}

function findOpen(value: string, from = 0): number {
  for (let i = from; i + 1 < value.length; i += 1) {
    if (value[i] === "^" && value[i + 1] === "[" && !isEscapedAt(value, i)) return i;
  }
  return -1;
}

interface FootnoteHit {
  firstIndex: number;
  lastIndex: number;
  open: number;
  close: number;
  inner: OxMarkdownNode[];
}

function findFootnote(children: readonly OxMarkdownNode[]): FootnoteHit | null {
  for (let firstIndex = 0; firstIndex < children.length; firstIndex += 1) {
    const first = children[firstIndex];
    if (!first || first.type !== "text" || typeof first.value !== "string") continue;

    let searchFrom = 0;
    while (searchFrom < first.value.length) {
      const open = findOpen(first.value, searchFrom);
      if (open < 0) break;

      let depth = 1;
      let found: { index: number; at: number } | undefined;

      for (let index = firstIndex; index < children.length && !found; index += 1) {
        const candidate = children[index];
        if (!candidate || candidate.type !== "text" || typeof candidate.value !== "string")
          continue;
        const start = index === firstIndex ? open + 2 : 0;
        for (let at = start; at < candidate.value.length; at += 1) {
          const char = candidate.value[at];
          if (char === "\\") {
            at += 1;
            continue;
          }
          if (char === "[") depth += 1;
          else if (char === "]") {
            depth -= 1;
            if (depth === 0) {
              found = { index, at };
              break;
            }
          }
        }
      }

      if (!found) {
        searchFrom = open + 2;
        continue;
      }

      const inner: OxMarkdownNode[] = [];
      const head = first.value.slice(open + 2, found.index === firstIndex ? found.at : undefined);
      if (head) inner.push({ type: "text", value: head });

      for (let index = firstIndex + 1; index < found.index; index += 1) {
        const sibling = children[index];
        if (sibling && FOOTNOTE_PHRASING.has(sibling.type)) inner.push(sibling);
      }

      if (found.index !== firstIndex) {
        const last = children[found.index];
        if (last && last.type === "text" && typeof last.value === "string") {
          const tail = last.value.slice(0, found.at);
          if (tail) inner.push({ type: "text", value: tail });
        }
      }

      if (
        inner.some(
          (node) =>
            node.type !== "text" || (typeof node.value === "string" && node.value.trim() !== ""),
        )
      ) {
        return { firstIndex, lastIndex: found.index, open, close: found.at, inner };
      }

      searchFrom = open + 2;
    }
  }
  return null;
}

function applyInlineFootnotes(root: OxMarkdownNode, context: DialectContext, source: string): void {
  const used = new Set<string>();
  const collectUsed = (node: OxMarkdownNode): void => {
    if (node.type === "footnoteReference" || node.type === "footnoteDefinition") {
      const id = node.identifier ?? node.label;
      if (typeof id === "string") used.add(id);
    }
    for (const child of childrenOf(node)) collectUsed(child);
  };
  collectUsed(root);

  for (const match of source.matchAll(/\[\^([^\]\s]+)\]/gu)) {
    const id = match[1];
    if (id) used.add(id);
  }

  let counter = 0;
  const nextId = (): string => {
    let id: string;
    do {
      counter += 1;
      id = `inline-${counter}`;
    } while (used.has(id));
    used.add(id);
    return id;
  };

  const definitions: OxMarkdownNode[] = [];

  const processChildren = (parent: OxMarkdownNode): void => {
    if (!Array.isArray(parent.children)) return;
    let guard = 0;

    while (guard < 1000) {
      guard += 1;
      const hit = findFootnote(parent.children);
      if (!hit) break;

      const children = parent.children;
      const first = children[hit.firstIndex];
      const last = children[hit.lastIndex];
      if (!first || !last || first.type !== "text" || last.type !== "text") break;
      const firstValue = typeof first.value === "string" ? first.value : "";
      const lastValue = typeof last.value === "string" ? last.value : "";

      const identifier = nextId();
      definitions.push({
        type: "footnoteDefinition",
        identifier,
        label: identifier,
        children: [{ type: "paragraph", children: hit.inner }],
      });

      const before = firstValue.slice(0, hit.open);
      const after = lastValue.slice(hit.close + 1);
      const replacement: OxMarkdownNode[] = [];
      if (before) replacement.push({ type: "text", value: before });
      replacement.push({ type: "footnoteReference", identifier, label: identifier });
      if (after) replacement.push({ type: "text", value: after });
      replacement.push(...children.slice(hit.lastIndex + 1));
      context.setChildren(parent as never, replacement as never);
    }
  };

  const walk = (node: OxMarkdownNode): void => {
    if (FOOTNOTE_SKIP.has(node.type)) return;
    if (Array.isArray(node.children)) {
      processChildren(node);
      const nextChildren = node.children;
      if (nextChildren) for (const child of nextChildren) walk(child);
    }
  };

  walk(root);

  for (const definition of definitions) context.appendChild(root as never, definition as never);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function classNames(properties: Record<string, unknown>): string | undefined {
  const value = properties.className;
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string").join(" ");
  if (typeof value === "string") return value;
  return undefined;
}

function attributesFromProperties(properties: Record<string, unknown>): string {
  let output = "";
  for (const [key, value] of Object.entries(properties)) {
    if (value === null || value === undefined || value === false) continue;
    const name = key === "className" ? "class" : key;
    if (value === true) {
      output += ` ${name}`;
      continue;
    }
    if (key === "className") {
      const joined = classNames(properties);
      if (joined) output += ` ${name}="${escapeHtml(joined)}"`;
      continue;
    }
    if (Array.isArray(value)) {
      output += ` ${name}="${escapeHtml(value.join(" "))}"`;
      continue;
    }
    output += ` ${name}="${escapeHtml(String(value))}"`;
  }
  return output;
}

function flattenNode(node: OxMarkdownNode): OxMarkdownNode[] {
  const data = node.data;
  const hName = data && typeof data.hName === "string" ? data.hName : undefined;
  const hProperties =
    data && typeof data.hProperties === "object" && data.hProperties !== null
      ? (data.hProperties as Record<string, unknown>)
      : undefined;

  if (hName) {
    const properties =
      data?.hProperties && typeof data.hProperties === "object"
        ? (data.hProperties as Record<string, unknown>)
        : {};
    const inner = childrenOf(node).flatMap(flattenNode);
    if (VOID_TAGS.has(hName)) {
      return [{ type: "html", value: `<${hName}${attributesFromProperties(properties)}>` }];
    }
    return [
      { type: "html", value: `<${hName}${attributesFromProperties(properties)}>` },
      ...inner,
      { type: "html", value: `</${hName}>` },
    ];
  }

  if (node.type === "link" && hProperties && Object.keys(hProperties).length > 0) {
    const properties: Record<string, unknown> = { href: node.url, ...hProperties };
    const href = typeof properties.href === "string" ? properties.href : "";
    properties.href = href;
    return [
      { type: "html", value: `<a${attributesFromProperties(properties)}>` },
      ...childrenOf(node).flatMap(flattenNode),
      { type: "html", value: "</a>" },
    ];
  }

  if (node.type === "image" && hProperties && Object.keys(hProperties).length > 0) {
    const properties: Record<string, unknown> = {
      src: node.url,
      alt: node.alt ?? "",
      ...hProperties,
    };
    return [{ type: "html", value: `<img${attributesFromProperties(properties)}>` }];
  }

  if (Array.isArray(node.children)) {
    node.children = node.children.flatMap(flattenNode);
  }
  return [node];
}

function flattenTree(root: OxMarkdownNode): OxMarkdownNode {
  if (Array.isArray(root.children)) root.children = root.children.flatMap(flattenNode);
  return root;
}

export function transformOxDialects(
  ast: OxMarkdownNode,
  options: SatteriDialectsOptions = {},
  context: OxTransformContext = {},
): OxMarkdownNode {
  mergeAdjacentText(ast);
  const mdastContext = createOxContext(ast);
  const fileURL = context.filePath
    ? (pathToFileURL(context.filePath) as unknown as URL)
    : undefined;

  const callouts = resolveCalloutOptions(options.callouts);
  if (callouts) {
    const blockquotes = collectByType(ast, "blockquote").reverse();
    for (const node of blockquotes) {
      transformCallout(node as never, mdastContext, callouts);
    }
  }

  if (resolveInlineFootnotes(options.footnotes)) {
    applyInlineFootnotes(ast, mdastContext, "");
  }

  const wikiLinks = resolveWikiLinksOptions(options.wikiLinks);
  if (wikiLinks) {
    applyWikiLinks(ast, mdastContext, wikiLinks, fileURL);
  }

  if (options.localImages) {
    applyLocalImages(ast, mdastContext, options.localImages, fileURL);
  }

  transformSoftBreaks(ast as never, mdastContext);
  return flattenTree(ast);
}

export function oxDialects(options: SatteriDialectsOptions = {}): OxMarkdownTransformer {
  return {
    name: "@saqula/dialects/ox",
    transform(ast, context) {
      return transformOxDialects(ast, options, context ?? {});
    },
  };
}

const CONTAINER_OPEN = /^ {0,3}(:{3,})\s*([A-Za-z][\w-]*)(.*)$/u;
const CONTAINER_CLOSE = /^ {0,3}:{3,}\s*$/u;
const FENCE_OPEN = /^\s*(`{3,}|~{3,})/u;

function normalizeFootnoteDefinitions(source: string): string {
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

    const opening = FENCE_OPEN.exec(line);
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

interface ParsedContainerLine {
  name: string;
  rest: string;
  attributes: Record<string, string>;
}

function parseContainerLine(raw: string): ParsedContainerLine | null {
  const match = CONTAINER_OPEN.exec(raw);
  if (!match?.[2]) return null;

  let rest = match[3] ?? "";
  const attributes: Record<string, string> = {};
  const trailing = /\s*\{([^}]*)\}\s*$/u.exec(rest);
  if (trailing) {
    for (const token of (trailing[1] ?? "").split(/\s+/u)) {
      if (!token) continue;
      const [key, value] = token.split("=");
      if (key) attributes[key] = value ?? "true";
    }
    rest = rest.slice(0, trailing.index);
  }

  rest = rest.trim();
  const bracket = /^\[([^\]]*)\]\s*(.*)$/u.exec(rest);
  if (bracket)
    rest = [bracket[1], bracket[2]]
      .filter((part) => part && part !== "")
      .join(" ")
      .trim();

  return { name: match[2], rest: rest.trim(), attributes };
}

function startTag(plan: Extract<ReturnType<typeof resolveContainer>, { kind: "element" }>): string {
  return `<${plan.tag}${attributesFromProperties(plan.properties)}>`;
}

function closeTag(plan: Extract<ReturnType<typeof resolveContainer>, { kind: "element" }>): string {
  return `</${plan.tag}>`;
}

export function prepareOxSource(
  source: string,
  options: SatteriDialectsOptions = {},
): OxPreparedSource {
  const normalized = normalizeFootnoteDefinitions(source);
  const containerOptions = resolveContainerOptions(options.containers);
  const warnings: string[] = [];
  const lines = normalized.split("\n");
  const output: string[] = [];
  const stack: {
    plan: ReturnType<typeof resolveContainer>;
    dropped: boolean;
    wrapperOpen: boolean;
    openLine: string;
  }[] = [];
  let fence: { char: string; length: number } | undefined;

  const dropped = (): boolean => stack.some((entry) => entry.dropped);
  const ensureWrappers = (): void => {
    for (const entry of stack) {
      if (
        entry.dropped ||
        entry.plan.kind !== "element" ||
        !entry.plan.wrapContent ||
        entry.wrapperOpen
      )
        continue;
      output.push("", '<div class="details-content">', "");
      entry.wrapperOpen = true;
    }
  };

  const emitContent = (line: string): void => {
    if (dropped()) return;
    ensureWrappers();
    output.push(line);
  };

  for (const line of lines) {
    if (fence) {
      if (!dropped()) emitContent(line);
      const closing = new RegExp(`^\\s*${fence.char}{${fence.length},}\\s*$`, "u").test(line);
      if (closing) fence = undefined;
      continue;
    }

    const openingFence = FENCE_OPEN.exec(line);
    if (openingFence?.[1] && !dropped()) {
      const mark = openingFence[1];
      fence = { char: mark[0] ?? "`", length: mark.length };
      emitContent(line);
      continue;
    }

    if (CONTAINER_CLOSE.test(line) && stack.length > 0) {
      const entry = stack.pop();
      if (entry && !entry.dropped && entry.plan.kind === "element") {
        if (entry.wrapperOpen) output.push("", "</div>", "");
        output.push("", closeTag(entry.plan), "");
      }
      continue;
    }

    const parsed = CONTAINER_OPEN.exec(line) ? parseContainerLine(line) : null;
    if (parsed) {
      const parentDropped = dropped();
      if (parentDropped) {
        stack.push({ plan: { kind: "drop" }, dropped: true, wrapperOpen: false, openLine: "" });
        continue;
      }

      const plan = resolveContainer(parsed.name, parsed.rest, parsed.attributes, containerOptions);
      if (plan.kind === "drop") {
        stack.push({ plan, dropped: true, wrapperOpen: false, openLine: "" });
        continue;
      }
      if (plan.kind === "unwrap") {
        stack.push({ plan, dropped: false, wrapperOpen: false, openLine: "" });
        continue;
      }

      if (plan.warning) warnings.push(plan.warning);
      ensureWrappers();

      let opening = startTag(plan);
      if (plan.tag === "details") opening += `<summary>${escapeHtml(plan.title ?? "")}</summary>`;
      output.push("", opening, "");
      stack.push({ plan, dropped: false, wrapperOpen: false, openLine: opening });
      continue;
    }

    if (dropped()) continue;
    emitContent(line);
  }

  while (stack.length > 0) {
    const entry = stack.pop();
    if (!entry || entry.dropped || entry.plan.kind !== "element") continue;
    if (entry.wrapperOpen) output.push("", "</div>", "");
    output.push("", closeTag(entry.plan), "");
  }

  return { source: output.join("\n"), warnings };
}

type HastNode =
  | Element
  | {
      type: string;
      tagName?: string;
      properties?: Record<string, unknown>;
      children?: HastNode[];
      value?: string;
    };

function hasClass(node: HastNode, name: string): boolean {
  const value = node.properties?.className;
  if (Array.isArray(value)) return value.includes(name);
  return value === name;
}

function trimTextEdges(children: HastNode[]): void {
  const first = children[0];
  if (first && first.type === "text" && typeof first.value === "string") {
    first.value = first.value.trimStart();
    if (!first.value) children.shift();
  }
  const last = children.at(-1);
  if (last && last.type === "text" && typeof last.value === "string") {
    last.value = last.value.trimEnd();
    if (!last.value) children.pop();
  }
}

export function oxDialectsHast(
  options: SatteriDialectsOptions = {},
): () => (tree: unknown) => void {
  const figures = resolveFigureOptions(options.figures);

  return () =>
    (tree: unknown): void => {
      const walk = (node: HastNode): void => {
        if (node.type === "element" && Array.isArray(node.children)) {
          if (hasClass(node, "callout-title")) trimTextEdges(node.children);
          if (figures?.zenn && node.tagName === "p") {
            transformFigureHast(node as Element, {
              replaceNode(_node, replacement) {
                if (!Array.isArray(replacement) && replacement.type === "element") {
                  node.tagName = replacement.tagName;
                  node.properties = replacement.properties;
                  node.children = replacement.children as HastNode[];
                }
              },
            });
          }
        }
        if (Array.isArray(node.children)) {
          for (const child of node.children) walk(child);
        }
      };
      if (tree && typeof tree === "object") walk(tree as HastNode);
    };
}
