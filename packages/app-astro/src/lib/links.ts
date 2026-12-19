import type {
  HastNode,
  HastPluginDefinition,
  HastVisitorContext,
  MdastPluginDefinition,
  MdastVisitorContext,
  MdxJsxFlowElement,
  MdxJsxTextElement,
} from "satteri";
import { createLinkCards, linkAttributes, sameUrl } from "@saqula/link-cards";

export { linkAttributes } from "@saqula/link-cards";

const cards = createLinkCards();

export function renderUrlBlockSync(hrefs: readonly string[], siteUrl: string): string | undefined {
  return cards.renderUrlBlockSync(hrefs, siteUrl);
}

type HastElement = Extract<HastNode, { type: "element" }>;

export async function prefetchLinks(urls: readonly string[], siteUrl: string): Promise<void> {
  await Promise.all(urls.map((url) => cards.resolve(url, siteUrl).catch(() => undefined)));
}

export function linkHandlingPlugins(siteUrl: string): HastPluginDefinition[] {
  const anchor: HastPluginDefinition = {
    name: "@saqula/links/anchor",
    element: {
      filter: ["a"],
      visit(node, ctx) {
        const href = node.properties?.href;
        if (typeof href !== "string") return;

        for (const [key, value] of Object.entries(linkAttributes(href, siteUrl))) {
          ctx.setProperty(node, key, value);
        }
      },
    },
  };

  const block: HastPluginDefinition = {
    name: "@saqula/links/block",
    element: {
      filter: ["p"],
      async visit(node, ctx) {
        const hrefs = urlOnlyParagraph(node);
        if (!hrefs || shouldSkipParagraph(node, ctx)) return;

        const nodes = await cards.urlBlockHast(hrefs, siteUrl);
        if (nodes) ctx.replaceNode(node, nodes);
      },
    },
  };

  return [anchor, block];
}

function urlOnlyParagraph(node: Readonly<HastElement>): string[] | null {
  const hrefs: string[] = [];

  for (const child of node.children) {
    if (child.type === "text") {
      if (child.value.trim()) return null;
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

function linkText(node: Readonly<HastElement>): string | null {
  let text = "";
  for (const child of node.children) {
    if (child.type !== "text") return null;
    text += child.value;
  }
  return text;
}

function shouldSkipParagraph(node: Readonly<HastElement>, ctx: HastVisitorContext): boolean {
  let current: Readonly<HastNode> = node;
  for (let depth = 0; depth < 24; depth += 1) {
    const parent: Readonly<HastNode> | undefined = ctx.parent(current);
    if (!parent) return false;

    if (parent.type === "element") {
      if (parent.tagName === "blockquote") return true;
      if (parent.tagName === "section") {
        const className = parent.properties?.className;
        const footnotes = Array.isArray(className)
          ? className.some((name) => name === "footnotes")
          : className === "footnotes";
        if (footnotes) return true;
      }
    }

    current = parent;
  }
  return false;
}

export function staticJsxAnchorsPlugin(): MdastPluginDefinition {
  const transform = (
    node: Readonly<MdxJsxFlowElement | MdxJsxTextElement>,
    context: MdastVisitorContext,
  ): void => {
    if (node.name !== "a") return;

    const href = node.attributes?.find(
      (attribute) => attribute.type === "mdxJsxAttribute" && attribute.name === "href",
    )?.value;
    if (typeof href !== "string") return;

    context.replaceNode(node, {
      type: "link",
      url: href,
      children: node.children,
    });
  };

  return {
    name: "@saqula/links/mdx-anchors",
    mdxJsxFlowElement: transform,
    mdxJsxTextElement: transform,
  };
}
