/**
 * Markdown / MDX 側のリンク処理。Sätteri の hast プラグインとして動く。
 *
 * - すべての `<a>` に、サイト共通の外部リンク属性を付ける
 * - URL だけの段落を、Cosense と同じカード／埋め込みに置き換える
 *
 * Cosense のレンダラは `renderUrlBlockSync` を直接呼ぶ。判定と HTML は共通で、
 * 構文木から「URL だけのブロック」を拾う部分だけが形式ごとに違う。
 */

import type { MdastPluginEntry } from "satteri";
import { urlBlockHast } from "./render";
import { linkAttributes, sameUrl } from "./url";

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

interface HastContext {
  parent?(node: HastNode): HastNode | undefined;
  setProperty(node: HastNode, key: string, value: unknown): void;
  replaceNode(node: HastNode, newNode: HastNode | HastNode[]): void;
}

interface HastPlugin {
  name: string;
  element: {
    filter: string[];
    visit(node: unknown, ctx: unknown): void | Promise<void>;
  };
}

/** `astro.config.mjs` の `hastPlugins` に渡す。 */
export function linkHandlingPlugins(siteUrl: string): HastPlugin[] {
  return [
    {
      name: "@saqula/links/anchor",
      element: {
        filter: ["a"],
        visit(rawNode, rawContext) {
          const node = rawNode as HastNode;
          const ctx = rawContext as HastContext;
          const href = node.properties?.href;
          if (typeof href !== "string") return;

          for (const [key, value] of Object.entries(linkAttributes(href, siteUrl))) {
            ctx.setProperty(node, key, value);
          }
        },
      },
    },
    {
      name: "@saqula/links/block",
      element: {
        filter: ["p"],
        async visit(rawNode, rawContext) {
          const node = rawNode as HastNode;
          const ctx = rawContext as HastContext;
          const hrefs = urlOnlyParagraph(node);
          if (!hrefs || shouldSkipParagraph(node, ctx)) return;

          const nodes = await urlBlockHast(hrefs, siteUrl);
          if (nodes) ctx.replaceNode(node, nodes);
        },
      },
    },
  ];
}

/** 段落が URL だけなら、その URL を出現順に返す。 */
export function urlOnlyParagraph(node: HastNode): string[] | null {
  const children = node.children ?? [];
  const hrefs: string[] = [];

  for (const child of children) {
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

/** `<a>` の中がテキストだけなら、その連結を返す。装飾が入っていたら null。 */
function linkText(node: HastNode): string | null {
  let text = "";
  for (const child of node.children ?? []) {
    if (child.type !== "text" || typeof child.value !== "string") return null;
    text += child.value;
  }
  return text;
}

/**
 * 脚注と引用の中の URL はリンクのままにする。
 * 脚注はカードにすると読めなくなり、引用は Cosense の `>` 行と揃えるため。
 */
function shouldSkipParagraph(node: HastNode, ctx: HastContext): boolean {
  let current = node;
  for (let depth = 0; depth < 24; depth += 1) {
    const parent = ctx.parent?.(current);
    if (!parent) return false;

    if (parent.type === "element") {
      if (parent.tagName === "blockquote") return true;
      if (parent.tagName === "section") {
        const className = parent.properties?.className;
        const classes = Array.isArray(className) ? className : [className];
        if (classes.includes("footnotes")) return true;
      }
    }

    current = parent;
  }
  return false;
}

interface JsxNode {
  name?: string;
  attributes?: { name?: string; value?: unknown }[];
  children?: unknown[];
}

interface JsxContext {
  replaceNode(node: JsxNode, newNode: unknown): void;
}

/**
 * MDX の静的 `<a href="...">` を通常の link ノードに戻す。
 *
 * JSX のままでは hast の `<a>` にならず、外部リンク属性も URL ブロックも
 * 適用されない。静的に href が決まるものだけを対象にし、`href={...}` は
 * そのまま残して監査に回す。
 */
export function staticJsxAnchorsPlugin(): MdastPluginEntry {
  const transform = (node: JsxNode, context: JsxContext): void => {
    if (node.name !== "a") return;

    const href = node.attributes?.find((attribute) => attribute.name === "href")?.value;
    if (typeof href !== "string") return;

    context.replaceNode(node, {
      type: "link",
      url: href,
      children: node.children ?? [],
    });
  };

  return {
    name: "@saqula/links/mdx-anchors",
    mdxJsxFlowElement: transform,
    mdxJsxTextElement: transform,
    yaml: () => undefined,
  } as unknown as MdastPluginEntry;
}
