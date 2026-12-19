import { pathToFileURL } from "node:url";
import { createOxContentMarkdownRenderer } from "@ox-content/vite-plugin/markdown";
import type { OxContentCustomHostMarkdownRenderer } from "@ox-content/vite-plugin/custom-host";
import type { Page, PageCatalog } from "@saqula/app-core";
import { oxDialects, oxDialectsHast, prepareOxSource } from "@saqula/dialects/ox";
import rehypeSlug from "rehype-slug";
import rehypeStringify from "rehype-stringify";
import { unified } from "unified";
import { getContentImages } from "../content";
import { oxBaseOptions } from "./ox-options";
import { rehypeShiki } from "./highlight";
import type { TocEntry } from "./layout";
import { rehypeLinks } from "./rehype-links";
import type { LinkCards } from "@saqula/link-cards";

type HastNode = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  value?: string;
};

type ContentImages = Awaited<ReturnType<typeof getContentImages>>;

export function oxMarkdownOptions(catalog: PageCatalog<Page>, images?: ContentImages) {
  return {
    ...oxBaseOptions,
    transformers: [
      oxDialects({
        wikiLinks: {
          resolve(target, context) {
            const attachment = context.isEmbed
              ? images?.resolveAttachment(target, context.fileURL)
              : undefined;
            if (attachment) return { href: attachment, kind: "attachment" };
            const resolution = catalog.resolve(target, "wiki");
            if (resolution.kind === "page") return { href: resolution.page.path, kind: "note" };
            if (resolution.kind === "text") return { text: true };
            return undefined;
          },
        },
      }) as never,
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
  diagnostics: { message: string; severity: string }[];
}

function prepare(source: string): ReturnType<typeof prepareOxSource> {
  return prepareOxSource(source, {});
}

const renderers = new WeakMap<PageCatalog<Page>, OxContentCustomHostMarkdownRenderer>();

function rendererFor(
  root: string,
  catalog: PageCatalog<Page>,
  images: ContentImages,
): OxContentCustomHostMarkdownRenderer {
  let renderer = renderers.get(catalog);
  if (!renderer) {
    renderer = createOxContentMarkdownRenderer({
      root,
      oxContent: oxMarkdownOptions(catalog, images),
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
  links: LinkCards,
): Promise<RenderedOx> {
  const images = await getContentImages();
  const markdown = rendererFor(root, catalog, images);
  const fileURL = pathToFileURL(filePath) as unknown as URL;
  const prepared = prepare(source);
  let toc: TocEntry[] = [];

  const result = await markdown.render({
    source: prepared.source,
    documentPath: filePath,
    convertMdLinks: false,
    renderHtml(context) {
      const tree = context.parseHtml() as unknown as HastNode;
      const processor = unified()
        .use(rehypeStripHeadingState() as never)
        .use(rehypeSlug as never)
        .use(rehypeOxHeadingAnchors() as never)
        .use(rehypeLocalImages(images, fileURL) as never)
        .use(rehypeOxFootnotes() as never)
        .use(rehypeOxTaskLists() as never)
        .use(oxDialectsHast() as never)
        .use(rehypeLinks(siteUrl, links) as never)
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
    diagnostics: prepared.warnings.map((message) => ({ message, severity: "warning" })),
  };
}
