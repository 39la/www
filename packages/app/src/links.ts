import { urlOnlyParagraph } from "./lib/links/markdown";
import { urlBlockHast } from "./lib/links/render";
import { linkAttributes } from "./lib/links/url";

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
