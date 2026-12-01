/**
 * カードと埋め込みの共通マークアップ。
 *
 * 同じ見た目を Cosense には HTML 文字列で、Markdown / MDX には hast で返す。
 * タグと属性をここで一度だけ組み立て、出力形式だけを切り替える。
 */

import { escapeHtml } from "@cosense-toolbox/parser/html";

export interface MarkupElement {
  tag: string;
  attrs: Record<string, string | boolean | null | undefined>;
  children: MarkupChild[];
}

export type MarkupChild = MarkupElement | string;

export interface HastNode {
  type: "element" | "text";
  tagName?: string;
  properties?: Record<string, unknown>;
  value?: string;
  children?: HastNode[];
}

interface HastProperties {
  [key: string]: unknown;
}

const VOID_ELEMENTS = new Set([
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

const PROPERTY_NAMES: Record<string, string> = {
  class: "className",
  allowfullscreen: "allowFullScreen",
  referrerpolicy: "referrerPolicy",
};

export function el(
  tag: string,
  attrs: Record<string, string | boolean | null | undefined> = {},
  children: MarkupChild[] = [],
): MarkupElement {
  return { tag, attrs, children };
}

/** HTML 文字列にする。属性とテキストはここでエスケープする。 */
export function renderMarkupHtml(node: MarkupChild | readonly MarkupChild[]): string {
  return asArray(node).map(renderHtmlNode).join("");
}

function renderHtmlNode(node: MarkupChild): string {
  if (typeof node === "string") return escapeHtml(node);

  const attrs = Object.entries(node.attrs)
    .filter(([, value]) => value !== null && value !== undefined && value !== false)
    .map(([key, value]) => (value === true ? ` ${key}` : ` ${key}="${escapeHtml(String(value))}"`))
    .join("");

  if (VOID_ELEMENTS.has(node.tag)) return `<${node.tag}${attrs} />`;
  return `<${node.tag}${attrs}>${renderMarkupHtml(node.children)}</${node.tag}>`;
}

/** hast にする。Markdown / MDX は生 HTML ではなく要素として受け取る必要がある。 */
export function renderMarkupHast(node: MarkupChild | readonly MarkupChild[]): HastNode[] {
  return asArray(node).map(renderHastNode);
}

function renderHastNode(node: MarkupChild): HastNode {
  if (typeof node === "string") return { type: "text", value: node };

  return {
    type: "element",
    tagName: node.tag,
    properties: hastProperties(node.attrs),
    children: node.children.flatMap(renderHastNode),
  };
}

function hastProperties(attrs: MarkupElement["attrs"]): HastProperties {
  const properties: HastProperties = {};

  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;

    const name = PROPERTY_NAMES[key] ?? key;
    if (key === "class") {
      properties.className = String(value).split(/\s+/).filter(Boolean);
    } else {
      properties[name] = value;
    }
  }

  return properties;
}

function asArray(node: MarkupChild | readonly MarkupChild[]): readonly MarkupChild[] {
  return Array.isArray(node) ? node : [node as MarkupChild];
}
