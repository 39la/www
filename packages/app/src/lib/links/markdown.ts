/**
 * Markdown / MDX 側のリンク処理。Sätteri の hast プラグインとして動く。
 *
 * - すべての `<a>` に、サイト共通の外部リンク属性を付ける
 * - URL だけの段落を、Cosense と同じカード／埋め込みに置き換える
 *
 * Cosense のレンダラは `renderUrlBlockSync` を直接呼ぶ。判定と HTML は共通で、
 * 構文木から「URL だけのブロック」を拾う部分だけが形式ごとに違う。
 */

import type {
  HastNode,
  HastPluginDefinition,
  HastVisitorContext,
  MdastPluginDefinition,
  MdastVisitorContext,
  MdxJsxFlowElement,
  MdxJsxTextElement,
} from "satteri";
import { urlBlockHast } from "./render";
import { linkAttributes, sameUrl } from "./url";

type HastElement = Extract<HastNode, { type: "element" }>;

/** `astro.config.mjs` の `hastPlugins` に渡す。 */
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

        const nodes = await urlBlockHast(hrefs, siteUrl);
        if (nodes) ctx.replaceNode(node, nodes);
      },
    },
  };

  return [anchor, block];
}

/** 段落が URL だけなら、その URL を出現順に返す。 */
export function urlOnlyParagraph(node: Readonly<HastElement>): string[] | null {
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

/** `<a>` の中がテキストだけなら、その連結を返す。装飾が入っていたら null。 */
function linkText(node: Readonly<HastElement>): string | null {
  let text = "";
  for (const child of node.children) {
    if (child.type !== "text") return null;
    text += child.value;
  }
  return text;
}

/**
 * 脚注と引用の中の URL はリンクのままにする。
 * 脚注はカードにすると読めなくなり、引用は Cosense の `>` 行と揃えるため。
 */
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

/**
 * MDX の静的 `<a href="...">` を通常の link ノードに戻す。
 *
 * JSX のままでは hast の `<a>` にならず、外部リンク属性も URL ブロックも
 * 適用されない。静的に href が決まるものだけを対象にし、`href={...}` は
 * そのまま残して監査に回す。
 */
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
