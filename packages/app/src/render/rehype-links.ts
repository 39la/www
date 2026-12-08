import { urlBlockHast } from "@saqula/app-core/links/render";
import { linkAttributes, sameUrl } from "@saqula/app-core/links/url";

type Node = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
  value?: string;
};

function hasClass(node: Node, name: string): boolean {
  const value = node.properties?.className;
  return Array.isArray(value) ? value.includes(name) : value === name;
}

function shouldSkip(ancestors: readonly Node[]): boolean {
  return ancestors.some(
    (node) =>
      node.type === "element" &&
      (node.tagName === "blockquote" ||
        (node.tagName === "section" && hasClass(node, "footnotes"))),
  );
}

function linkText(node: Readonly<Node>): string | null {
  let text = "";
  for (const child of node.children ?? []) {
    if (child.type !== "text") return null;
    text += child.value ?? "";
  }
  return text;
}

function urlOnlyParagraph(node: Readonly<Node>): string[] | null {
  const hrefs: string[] = [];

  for (const child of node.children ?? []) {
    if (child.type === "text") {
      if (child.value?.trim()) return null;
      continue;
    }

    if (child.type !== "element") return null;
    if (child.tagName === "br") continue;
    if (child.tagName !== "a") return null;

    const href = child.properties?.href;
    if (typeof href !== "string" || !href) return null;

    const text = linkText(child);
    if (text === null || !sameUrl(text.trim(), href)) return null;

    hrefs.push(href);
  }

  return hrefs.length > 0 ? hrefs : null;
}

export function rehypeLinks(siteUrl: string) {
  return () =>
    async (tree: Node): Promise<void> => {
      const paragraphs: { node: Node; parent: Node; index: number }[] = [];

      const walk = (
        node: Node,
        ancestors: readonly Node[],
        parent?: Node,
        index?: number,
      ): void => {
        if (node.type === "element" && node.tagName === "a") {
          const href = node.properties?.href;
          if (typeof href === "string") {
            node.properties ??= {};
            for (const [key, value] of Object.entries(linkAttributes(href, siteUrl))) {
              node.properties[key] = value;
            }
          }
        }

        if (
          node.type === "element" &&
          node.tagName === "p" &&
          parent &&
          index !== undefined &&
          !shouldSkip(ancestors)
        ) {
          paragraphs.push({ node, parent, index });
        }

        const children = node.children;
        if (!Array.isArray(children)) return;
        for (const [childIndex, child] of children.entries()) {
          walk(child, [...ancestors, node], node, childIndex);
        }
      };

      walk(tree, []);

      for (const item of paragraphs) {
        const hrefs = urlOnlyParagraph(item.node as never);
        if (!hrefs) continue;
        const nodes = await urlBlockHast(hrefs, siteUrl);
        if (!nodes) continue;
        item.parent.children?.splice(item.index, 1, ...(nodes as Node[]));
      }
    };
}
