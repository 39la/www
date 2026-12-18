import { pathToFileURL } from "node:url";
import { parseInner } from "@osdlc/markdown-link";
import { createOxContentMarkdownRenderer } from "@ox-content/vite-plugin/markdown";
import type { Page, PageCatalog } from "@saqula/app-core";
import { searchHref } from "@saqula/content";
import { DEFAULT_CALLOUT_TITLES, type CalloutKind } from "@saqula/dialects/core";
import type { OxContentCustomHostMarkdownRenderer } from "@ox-content/vite-plugin/custom-host";
import rehypeSlug from "rehype-slug";
import rehypeStringify from "rehype-stringify";
import { unified } from "unified";
import { getContentImages } from "../content";
import { oxBaseOptions } from "./ox-options";
import { normalizeFootnoteDefinitions } from "./dialects";
import { rehypeFigures } from "./figures";
import { rehypeShiki } from "./highlight";
import type { TocEntry } from "./layout";
import { rehypeLinks } from "./rehype-links";

type HastNode = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  value?: string;
};

const TYPED_REF = /^[a-z][a-z0-9+.-]*:/iu;
const MISSING_PREFIX = "/__ox_missing__/";
const CALLOUT_MARKER = /^[ \t]*\[!([A-Za-z][\w-]*)\]([-+]?)[ \t]?/u;

const GITHUB_ALERTS: Record<string, CalloutKind | undefined> = {
  NOTE: "note",
  TIP: "tip",
  IMPORTANT: "important",
  WARNING: "warning",
  CAUTION: "caution",
};

const OBSIDIAN_CALLOUTS: Record<string, CalloutKind | undefined> = {
  note: "note",
  abstract: "abstract",
  summary: "abstract",
  tldr: "abstract",
  info: "info",
  todo: "todo",
  tip: "tip",
  hint: "tip",
  important: "tip",
  success: "success",
  check: "success",
  done: "success",
  question: "question",
  help: "question",
  faq: "question",
  warning: "warning",
  caution: "warning",
  attention: "warning",
  failure: "failure",
  fail: "failure",
  missing: "failure",
  danger: "danger",
  error: "danger",
  bug: "bug",
  example: "example",
  quote: "quote",
  cite: "quote",
};

const WIKI_LINK_SKIP = new Set([
  "code",
  "inlineCode",
  "html",
  "mdxjsEsm",
  "mdxFlowExpression",
  "mdxTextExpression",
  "mdxJsxFlowElement",
  "mdxJsxTextElement",
]);

const INLINE_FOOTNOTE_SKIP = new Set([
  "code",
  "inlineCode",
  "heading",
  "html",
  "mdxjsEsm",
  "mdxFlowExpression",
  "mdxTextExpression",
  "mdxJsxFlowElement",
  "mdxJsxTextElement",
  "footnoteDefinition",
]);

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

type MarkdownNode = {
  type: string;
  children?: MarkdownNode[];
  value?: string;
  identifier?: string;
  label?: string;
  url?: string;
  [key: string]: unknown;
};

function typedLabel(target: string): string {
  return target.split(":")[0] ?? target;
}

function applyWikiLinks(root: MarkdownNode, catalog: PageCatalog<Page>): void {
  const replace = (node: MarkdownNode, ancestors: readonly MarkdownNode[]): void => {
    if (node.type !== "text" || typeof node.value !== "string") {
      for (const child of node.children ?? []) replace(child, [...ancestors, node]);
      return;
    }

    if (
      ancestors.some((ancestor) => WIKI_LINK_SKIP.has(ancestor.type) || ancestor.type === "link")
    ) {
      return;
    }

    const matches = [...node.value.matchAll(/\[\[([^\]\n]+)\]\]/gu)];
    if (matches.length === 0) return;

    const replacement: MarkdownNode[] = [];
    let cursor = 0;

    for (const match of matches) {
      const index = match.index ?? 0;
      const before = node.value.slice(cursor, index);
      if (before) replacement.push({ type: "text", value: before });

      const parsed = parseInner(match[1] ?? "", false);
      if (!parsed) {
        replacement.push({ type: "text", value: match[0] });
        cursor = index + match[0].length;
        continue;
      }

      const label = parsed.alias || parsed.target;

      if (TYPED_REF.test(parsed.target)) {
        replacement.push({ type: "text", value: parsed.alias || typedLabel(parsed.target) });
        cursor = index + match[0].length;
        continue;
      }

      const resolution = catalog.resolve(parsed.target, "wiki");

      if (resolution.kind === "text") {
        replacement.push({ type: "text", value: label });
      } else if (resolution.kind === "page") {
        const fragment = parsed.heading
          ? `#${parsed.heading}`
          : parsed.block
            ? `#^${parsed.block}`
            : "";
        replacement.push({
          type: "link",
          url: `${resolution.page.path}${fragment}`,
          children: [{ type: "text", value: label }],
        });
      } else {
        replacement.push({
          type: "link",
          url: `${MISSING_PREFIX}${searchHref(parsed.target).slice(1)}`,
          children: [{ type: "text", value: label }],
        });
      }

      cursor = index + match[0].length;
    }

    const after = node.value.slice(cursor);
    if (after) replacement.push({ type: "text", value: after });

    const parent = ancestors.at(-1);
    const position = parent?.children?.indexOf(node) ?? -1;
    if (parent?.children && position !== -1) {
      parent.children.splice(position, 1, ...replacement);
    }
  };

  replace(root, []);
}

function splitCalloutTitleAndBody(inline: MarkdownNode[]): {
  title: MarkdownNode[];
  body: MarkdownNode[];
} {
  const index = inline.findIndex(
    (child) =>
      child.type === "text" && typeof child.value === "string" && child.value.includes("\n"),
  );
  if (index === -1) return { title: inline, body: [] };

  const split = inline[index];
  if (!split || typeof split.value !== "string") return { title: inline, body: [] };

  const newline = split.value.indexOf("\n");
  const before = split.value.slice(0, newline);
  const after = split.value.slice(newline + 1);

  return {
    title: [...inline.slice(0, index), ...(before !== "" ? [{ type: "text", value: before }] : [])],
    body: [...(after !== "" ? [{ type: "text", value: after }] : []), ...inline.slice(index + 1)],
  };
}

function trimCalloutTitle(children: MarkdownNode[]): MarkdownNode[] {
  const trimmed = [...children];
  const first = trimmed[0];

  if (first && first.type === "text" && typeof first.value === "string") {
    const value = first.value.trimStart();
    if (value === "") trimmed.shift();
    else trimmed[0] = { ...first, value };
  }

  const last = trimmed.at(-1);
  if (last && last.type === "text" && typeof last.value === "string") {
    const value = last.value.trimEnd();
    if (value === "") trimmed.pop();
    else trimmed[trimmed.length - 1] = { ...last, value };
  }

  return trimmed;
}

function trimCalloutBody(children: MarkdownNode[]): MarkdownNode[] {
  const body = [...children];

  while (body.length > 0) {
    const first = body[0];
    if (!first || first.type !== "text" || typeof first.value !== "string") break;

    const value = first.value.trimStart();
    if (value === "") {
      body.shift();
      continue;
    }

    body[0] = { ...first, value };
    break;
  }

  return body;
}

function applyCallouts(root: MarkdownNode): WeakSet<object> {
  const calloutContent = new WeakSet<object>();

  const convert = (node: MarkdownNode): MarkdownNode[] | undefined => {
    const first = node.children?.[0];
    if (!first || first.type !== "paragraph") return undefined;

    const inline = [...(first.children ?? [])];
    const marker = inline[0];
    if (!marker || marker.type !== "text" || typeof marker.value !== "string") return undefined;

    const match = CALLOUT_MARKER.exec(marker.value);
    if (!match) return undefined;

    const rawType = match[1];
    if (!rawType) return undefined;
    const fold = match[2] ?? "";
    const lowerType = rawType.toLowerCase();
    const githubKind =
      rawType === rawType.toUpperCase() && Object.hasOwn(GITHUB_ALERTS, rawType)
        ? GITHUB_ALERTS[rawType]
        : undefined;
    const github = githubKind !== undefined && fold === "";
    const obsidianKind = Object.hasOwn(OBSIDIAN_CALLOUTS, lowerType)
      ? OBSIDIAN_CALLOUTS[lowerType]
      : undefined;
    const kind = github ? githubKind : obsidianKind;
    if (!kind) return undefined;

    const remainder = marker.value.slice(match[0].length);
    if (remainder !== "") inline[0] = { type: "text", value: remainder };
    else inline.shift();

    let titleChildren: MarkdownNode[];
    let bodyChildren: MarkdownNode[];

    if (github) {
      titleChildren = [{ type: "text", value: DEFAULT_CALLOUT_TITLES[kind] }];
      bodyChildren = trimCalloutBody(inline);
    } else {
      const split = splitCalloutTitleAndBody(inline);
      titleChildren = trimCalloutTitle(split.title);
      if (titleChildren.length === 0) {
        titleChildren = [{ type: "text", value: DEFAULT_CALLOUT_TITLES[kind] }];
      }
      bodyChildren = trimCalloutBody(split.body);
    }

    const content: MarkdownNode[] = [];
    if (bodyChildren.length > 0) content.push({ type: "paragraph", children: bodyChildren });
    content.push(...(node.children ?? []).slice(1));

    for (const child of content) calloutContent.add(child);

    const folded = fold === "-" || fold === "+";
    const tag = folded ? "details" : "aside";
    const titleTag = folded ? "summary" : "p";
    const open = fold === "+" ? " open" : "";
    const hasContent = content.length > 0;

    return [
      {
        type: "html",
        value: `<${tag} class="callout callout-${kind}"${open}><${titleTag} class="callout-title">`,
      },
      ...titleChildren,
      {
        type: "html",
        value: `</${titleTag}>${hasContent ? '<div class="callout-content">' : ""}`,
      },
      ...content,
      {
        type: "html",
        value: `${hasContent ? "</div>" : ""}</${tag}>`,
      },
    ];
  };

  const visit = (parent: MarkdownNode): void => {
    const children = parent.children;
    if (!Array.isArray(children)) return;

    for (let index = 0; index < children.length; index += 1) {
      const child = children[index];
      if (!child) continue;

      if (child.type === "blockquote") {
        visit(child);
        const replacement = convert(child);
        if (replacement) {
          children.splice(index, 1, ...replacement);
          index += replacement.length - 1;
        }
        continue;
      }

      visit(child);
    }
  };

  visit(root);
  return calloutContent;
}

function mergeAdjacentText(parent: MarkdownNode): void {
  const children = parent.children;
  if (!Array.isArray(children)) return;

  const merged: MarkdownNode[] = [];
  for (const child of children) {
    const last = merged.at(-1);
    if (
      child.type === "text" &&
      last?.type === "text" &&
      typeof last.value === "string" &&
      typeof child.value === "string"
    ) {
      last.value += child.value;
      continue;
    }
    merged.push(child);
  }

  parent.children = merged;
  for (const child of merged) mergeAdjacentText(child);
}

function applyInlineFootnotes(root: MarkdownNode): void {
  const definitions: MarkdownNode[] = [];
  let count = 0;

  const replace = (node: MarkdownNode, ancestors: readonly MarkdownNode[]): void => {
    if (node.type !== "text" || typeof node.value !== "string") {
      for (const child of node.children ?? []) replace(child, [...ancestors, node]);
      return;
    }

    if (
      ancestors.some(
        (ancestor) =>
          INLINE_FOOTNOTE_SKIP.has(ancestor.type) ||
          ancestor.type === "link" ||
          ancestor.type === "footnoteDefinition",
      )
    ) {
      return;
    }

    const matches = [...node.value.matchAll(/\^\[([^\]\n]*)\]/gu)];
    if (matches.length === 0) return;

    const replacement: MarkdownNode[] = [];
    let cursor = 0;

    for (const match of matches) {
      const index = match.index ?? 0;
      const before = node.value.slice(cursor, index);
      if (before) replacement.push({ type: "text", value: before });

      const identifier = `inline-${++count}`;
      replacement.push({ type: "footnoteReference", identifier, label: identifier });
      definitions.push({
        type: "footnoteDefinition",
        identifier,
        label: identifier,
        children: [{ type: "paragraph", children: [{ type: "text", value: match[1] ?? "" }] }],
      });

      cursor = index + match[0].length;
    }

    const after = node.value.slice(cursor);
    if (after) replacement.push({ type: "text", value: after });

    const parent = ancestors.at(-1);
    if (!parent?.children) return;

    const position = parent.children.indexOf(node);
    if (position === -1) return;
    parent.children.splice(position, 1, ...replacement);
  };

  replace(root, []);

  if (definitions.length > 0) {
    root.children ??= [];
    root.children.push(...definitions);
  }
}

function applySoftBreaks(root: MarkdownNode, skip: WeakSet<object>): void {
  const replace = (node: MarkdownNode, ancestors: readonly MarkdownNode[]): void => {
    if (skip.has(node)) return;

    if (node.type === "text" && typeof node.value === "string" && node.value.includes("\n")) {
      if (!ancestors.some((ancestor) => SOFT_BREAK_SKIP.has(ancestor.type))) {
        const replacement: MarkdownNode[] = [];
        node.value.split("\n").forEach((part, index) => {
          if (index > 0) replacement.push({ type: "break" });
          if (part) replacement.push({ type: "text", value: part });
        });

        const parent = ancestors.at(-1);
        const position = parent?.children?.indexOf(node) ?? -1;
        if (parent?.children && position !== -1) {
          parent.children.splice(position, 1, ...replacement);
        }
        return;
      }
    }

    for (const child of node.children ?? []) replace(child, [...ancestors, node]);
  };

  replace(root, []);
}

export function oxMarkdownOptions(catalog: PageCatalog<Page>) {
  return {
    ...oxBaseOptions,
    transformers: [
      {
        name: "@saqula/ox/wiki-links",
        transform(tree: MarkdownNode) {
          mergeAdjacentText(tree);
          applyWikiLinks(tree, catalog);
          const calloutContent = applyCallouts(tree);
          applyInlineFootnotes(tree);
          applySoftBreaks(tree, calloutContent);
          return tree;
        },
      },
    ],
  };
}

function classNameOf(node: HastNode): string[] {
  const value = node.properties?.className;
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string") return value.split(/\s+/u).filter(Boolean);
  return [];
}

function setClassName(node: HastNode, values: string[]): void {
  node.properties ??= {};
  node.properties.className = [...new Set(values)];
}

function hasClass(node: HastNode, name: string): boolean {
  return classNameOf(node).includes(name);
}

function findClass(node: HastNode, predicate: (name: string) => boolean): string | undefined {
  return classNameOf(node).find(predicate);
}

function headingDepth(node: HastNode): number | undefined {
  if (node.type !== "element" || !node.tagName) return undefined;
  const match = /^h([1-6])$/u.exec(node.tagName);
  return match?.[1] ? Number(match[1]) : undefined;
}

function headingText(node: HastNode): string {
  const parts: string[] = [];
  const walk = (child: HastNode): void => {
    if (child.type === "element" && hasClass(child, "header-anchor")) return;
    if (child.type === "text") {
      parts.push(child.value ?? "");
      return;
    }
    for (const grandchild of child.children ?? []) walk(grandchild);
  };
  for (const child of node.children ?? []) walk(child);
  return parts.join("").trim();
}

function rehypeStripHeadingState() {
  return () =>
    (tree: HastNode): void => {
      const walk = (node: HastNode): void => {
        if (headingDepth(node)) {
          node.properties ??= {};
          delete node.properties.id;
          node.children = (node.children ?? []).filter(
            (child) => !(child.type === "element" && hasClass(child, "header-anchor")),
          );
        }
        for (const child of node.children ?? []) walk(child);
      };
      walk(tree);
    };
}

function rehypeOxHeadingAnchors() {
  return () =>
    (tree: HastNode): void => {
      const walk = (node: HastNode): void => {
        const depth = headingDepth(node);
        if (depth) {
          const id = node.properties?.id;
          if (typeof id === "string" && id) {
            node.children ??= [];
            node.children.push({
              type: "element",
              tagName: "a",
              properties: {
                className: ["header-anchor"],
                href: `#${id}`,
                "aria-label": `Permalink to ${headingText(node)}`,
              },
              children: [{ type: "text", value: "#" }],
            });
          }
        }
        for (const child of node.children ?? []) walk(child);
      };
      walk(tree);
    };
}

function tocFromTree(tree: HastNode): TocEntry[] {
  const headings: { depth: number; slug: string; text: string }[] = [];

  const walk = (node: HastNode): void => {
    const depth = headingDepth(node);
    if (depth && depth <= 3) {
      const id = node.properties?.id;
      if (typeof id === "string" && id) {
        headings.push({ depth, slug: id, text: headingText(node) });
      }
    }
    for (const child of node.children ?? []) walk(child);
  };

  walk(tree);

  const roots: TocEntry[] = [];
  const stack: TocEntry[] = [];
  for (const heading of headings) {
    const entry: TocEntry = { ...heading, children: [] };
    while (stack.length > 0 && (stack.at(-1)?.depth ?? 0) >= entry.depth) stack.pop();
    if (stack.length > 0) stack.at(-1)?.children.push(entry);
    else roots.push(entry);
    stack.push(entry);
  }
  return roots;
}

function rehypeOxMissingLinks() {
  return () =>
    (tree: HastNode): void => {
      const walk = (node: HastNode): void => {
        if (node.type === "element" && node.tagName === "a") {
          const href = node.properties?.href;
          if (typeof href === "string" && href.startsWith(MISSING_PREFIX)) {
            node.properties ??= {};
            node.properties.href = `/${href.slice(MISSING_PREFIX.length)}`;
            setClassName(node, [...classNameOf(node), "is-missing"]);
          }
        }
        for (const child of node.children ?? []) walk(child);
      };
      walk(tree);
    };
}

function encodeUrl(value: string): string {
  return value
    .replace(/[^\x20-\x7E]/gu, (character) => encodeURIComponent(character))
    .replaceAll(" ", "%20");
}

function rehypeEncodeUrls() {
  return () =>
    (tree: HastNode): void => {
      const walk = (node: HastNode): void => {
        if (node.type === "element") {
          for (const key of ["href", "src"] as const) {
            const value = node.properties?.[key];
            if (typeof value !== "string" || value === "") continue;
            if (key === "href" && value.startsWith("#")) continue;
            node.properties ??= {};
            node.properties[key] = encodeUrl(value);
          }
        }
        for (const child of node.children ?? []) walk(child);
      };
      walk(tree);
    };
}

function rehypeOxContainers() {
  return () =>
    (tree: HastNode): void => {
      const walk = (node: HastNode): void => {
        if (node.type === "element") {
          if (hasClass(node, "callout-title") || hasClass(node, "ox-callout-title")) {
            const first = node.children?.[0];
            if (first?.type === "text" && typeof first.value === "string") {
              first.value = first.value.trimStart();
            }
            const last = node.children?.at(-1);
            if (last?.type === "text" && typeof last.value === "string") {
              last.value = last.value.trimEnd();
            }
          }

          const container = findClass(node, (name) => name.startsWith("ox-container--"));
          const callout = findClass(node, (name) => name.startsWith("ox-callout--"));

          if (container) {
            const type = container.slice("ox-container--".length);
            const title = (node.children ?? []).find(
              (child) => child.type === "element" && hasClass(child, "ox-container-title"),
            );
            const titleText = title ? textContentHast(title).trim().toLowerCase() : "";

            if (type === "message") {
              node.tagName = "aside";
              const classes = ["message"];
              if (titleText === "alert") classes.push("message-alert");
              setClassName(node, [...classNameOf(node), ...classes]);
              if (title?.type === "element") {
                node.children?.splice(node.children.indexOf(title), 1);
              }
            } else if (type === "note") {
              node.tagName = "aside";
              const classes = ["note"];
              if (titleText === "warn" || titleText === "warning") classes.push("note-warn");
              else if (titleText === "alert") classes.push("note-alert");
              else classes.push("note-info");
              setClassName(node, [...classNameOf(node), ...classes]);
              if (title?.type === "element") {
                node.children?.splice(node.children.indexOf(title), 1);
              }
            } else if (type === "details") {
              setClassName(node, [...classNameOf(node), "details"]);
              const children = node.children ?? [];
              const summaryIndex = children.findIndex(
                (child) => child.type === "element" && child.tagName === "summary",
              );
              if (summaryIndex !== -1) {
                const content = children.slice(summaryIndex + 1);
                const hasContent = content.some(
                  (child) => child.type !== "text" || (child.value ?? "").trim() !== "",
                );
                if (hasContent) {
                  node.children = [
                    ...children.slice(0, summaryIndex + 1),
                    {
                      type: "element",
                      tagName: "div",
                      properties: { className: ["details-content"] },
                      children: content,
                    },
                  ];
                }
              }
            } else {
              setClassName(node, [...classNameOf(node), "callout", `callout-${type}`]);
              if (title?.type === "element") {
                setClassName(title, [...classNameOf(title), "callout-title"]);
              }
            }
          }

          if (callout) {
            const type = callout.slice("ox-callout--".length);
            setClassName(node, [...classNameOf(node), "callout", `callout-${type}`]);
            for (const child of node.children ?? []) {
              if (child.type === "element" && hasClass(child, "ox-callout-title")) {
                setClassName(child, [...classNameOf(child), "callout-title"]);
              }
            }
          }
        }

        for (const child of node.children ?? []) walk(child);
      };

      walk(tree);
    };
}

function rehypeOxFootnotes() {
  return () =>
    (tree: HastNode): void => {
      const walk = (node: HastNode): void => {
        if (node.type === "element" && node.tagName === "li") {
          const children = node.children ?? [];
          let paragraph: HastNode | undefined;
          for (let index = 0; index < children.length;) {
            const child = children[index];
            if (!child) {
              index += 1;
              continue;
            }
            if (child.type === "text" && (child.value ?? "").trim() === "") {
              index += 1;
              continue;
            }
            const href = child.type === "element" ? child.properties?.href : undefined;
            const isBackref =
              child.type === "element" &&
              child.tagName === "a" &&
              typeof href === "string" &&
              href.startsWith("#fnref-");

            if (isBackref && paragraph) {
              paragraph.children ??= [];
              paragraph.children.push({ type: "text", value: " " }, child);
              children.splice(index, 1);
              continue;
            }

            paragraph = child.type === "element" && child.tagName === "p" ? child : undefined;
            index += 1;
          }
        }

        for (const child of node.children ?? []) walk(child);
      };

      walk(tree);
    };
}

function rehypeOxTaskLists() {
  return () =>
    (tree: HastNode): void => {
      const isWhitespace = (node: HastNode): boolean =>
        node.type === "text" && (node.value ?? "").trim() === "";
      const firstMeaningful = (nodes: HastNode[]): HastNode | undefined =>
        nodes.find((child) => !isWhitespace(child));
      const isTaskInput = (node: HastNode | undefined): boolean =>
        node?.type === "element" &&
        node.tagName === "input" &&
        node.properties?.type === "checkbox";
      const isTaskItem = (node: HastNode): boolean => {
        const first = firstMeaningful(node.children ?? []);
        if (!first || first.type !== "element") return false;
        if (isTaskInput(first)) return true;
        if (first.tagName !== "p") return false;
        return isTaskInput(firstMeaningful(first.children ?? []));
      };

      const walk = (node: HastNode): void => {
        if (node.type === "element" && (node.tagName === "ul" || node.tagName === "ol")) {
          const items = (node.children ?? []).filter(
            (child): child is HastNode => child.type === "element" && child.tagName === "li",
          );
          const tasks = items.filter(isTaskItem);
          if (tasks.length > 0) {
            setClassName(node, [...classNameOf(node), "contains-task-list"]);
            for (const item of tasks) {
              setClassName(item, [...classNameOf(item), "task-list-item"]);
            }
          }
        }

        for (const child of node.children ?? []) walk(child);
      };

      walk(tree);
    };
}

function textContentHast(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(textContentHast).join("");
}

function rehypeLocalImages(images: Awaited<ReturnType<typeof getContentImages>>, fileURL: URL) {
  return () =>
    (tree: HastNode): void => {
      const walk = (node: HastNode): void => {
        if (node.type === "element" && node.tagName === "img") {
          const src = node.properties?.src;
          if (typeof src === "string") {
            const resolved = images.resolveLocal(src, fileURL);
            if (resolved) {
              node.properties ??= {};
              node.properties.src = resolved;
            }
          }
        }

        for (const child of node.children ?? []) walk(child);
      };

      walk(tree);
    };
}

export interface RenderedOx {
  html: string;
  toc: TocEntry[];
}

const OX_CONTAINERS = new Set(["message", "note", "details"]);
const CONTAINER_OPENING = /^ {0,3}(:{3,})\s*([A-Za-z][\w-]*)(.*)$/u;
const CONTAINER_CLOSING = /^ {0,3}:{3,}\s*$/u;

function rewriteUnknownContainers(source: string): string {
  const lines = source.split("\n");
  const replacements = new Map<number, string[]>();
  const stack: { line: number; name: string }[] = [];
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

    const opening = CONTAINER_OPENING.exec(line);
    if (opening?.[2]) {
      const name = opening[2].toLowerCase();
      stack.push({ line: index, name });
      continue;
    }

    if (CONTAINER_CLOSING.test(line)) {
      const entry = stack.pop();
      if (entry && !OX_CONTAINERS.has(entry.name)) {
        const safeName = entry.name.replace(/[^a-z0-9-]/gu, "-");
        replacements.set(entry.line, [
          "",
          `<div class="directive directive-unknown directive-${safeName}">`,
          "",
        ]);
        replacements.set(index, ["", "</div>", ""]);
      }
    }
  }

  const output: string[] = [];
  for (const [index, line = ""] of lines.entries()) {
    const replacement = replacements.get(index);
    if (replacement) output.push(...replacement);
    else output.push(line);
  }
  return output.join("\n");
}

function prepareOxSource(source: string): string {
  return rewriteUnknownContainers(normalizeFootnoteDefinitions(source));
}

const renderers = new WeakMap<PageCatalog<Page>, OxContentCustomHostMarkdownRenderer>();

function rendererFor(
  root: string,
  catalog: PageCatalog<Page>,
): OxContentCustomHostMarkdownRenderer {
  let renderer = renderers.get(catalog);
  if (!renderer) {
    renderer = createOxContentMarkdownRenderer({
      root,
      oxContent: oxMarkdownOptions(catalog),
    });
    renderers.set(catalog, renderer);
  }
  return renderer;
}

export async function renderOx(
  root: string,
  source: string,
  filePath: string,
  catalog: PageCatalog<Page>,
  siteUrl: string,
): Promise<RenderedOx> {
  const markdown = rendererFor(root, catalog);
  const images = await getContentImages();
  const fileURL = pathToFileURL(filePath) as unknown as URL;
  let toc: TocEntry[] = [];

  const result = await markdown.render({
    source: prepareOxSource(source),
    documentPath: filePath,
    convertMdLinks: false,
    renderHtml(context) {
      const tree = context.parseHtml() as unknown as HastNode;
      const processor = unified()
        .use(rehypeStripHeadingState() as never)
        .use(rehypeSlug as never)
        .use(rehypeOxHeadingAnchors() as never)
        .use(rehypeLocalImages(images, fileURL) as never)
        .use(rehypeOxMissingLinks() as never)
        .use(rehypeOxContainers() as never)
        .use(rehypeOxFootnotes() as never)
        .use(rehypeOxTaskLists() as never)
        .use(rehypeLinks(siteUrl) as never)
        .use(rehypeFigures() as never)
        .use(rehypeShiki() as never)
        .use(rehypeEncodeUrls() as never)
        .use(rehypeStringify);

      return processor.run(tree as never).then((node) => {
        toc = tocFromTree(node as unknown as HastNode);
        return processor.stringify(node as never);
      });
    },
  });

  return {
    html: result.html,
    toc,
  };
}
