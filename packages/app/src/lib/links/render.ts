import { escapeHtml, safeHref, safeSrc } from "@cosense-toolbox/parser/html";
import type { HastContent } from "satteri";
import { embedMarkup } from "./embeds";
import { resolveLink, resolveLinkSync, type LinkContent, type LinkResolution } from "./service";
import { EXTERNAL_REL, EXTERNAL_TARGET, fallbackTitle, isExternalUrl, resolveWebUrl } from "./url";

/**
 * カードと埋め込みの共通マークアップ。
 *
 * 同じ見た目を Cosense には HTML 文字列で、Markdown / MDX には hast で返す。
 * タグと属性をここで一度だけ組み立て、出力形式だけを切り替える。
 */

export interface MarkupElement {
  tag: string;
  attrs: Record<string, string | boolean | null | undefined>;
  children: MarkupChild[];
}

export type MarkupChild = MarkupElement | string;

type HastElement = Extract<HastContent, { type: "element" }>;
type HastRenderNode = Extract<HastContent, { type: "element" | "text" }>;
type HastProperties = HastElement["properties"];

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

const PROPERTY_NAMES: Record<string, string | undefined> = {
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
export function renderMarkupHast(node: MarkupChild | readonly MarkupChild[]): HastContent[] {
  return asArray(node).map(renderHastNode);
}

function renderHastNode(node: MarkupChild): HastRenderNode {
  if (typeof node === "string") return { type: "text", value: node };

  return {
    type: "element",
    tagName: node.tag,
    properties: hastProperties(node.attrs),
    children: node.children.map(renderHastNode),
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
  return isMarkupChildArray(node) ? node : [node];
}

function isMarkupChildArray(
  node: MarkupChild | readonly MarkupChild[],
): node is readonly MarkupChild[] {
  return Array.isArray(node);
}

type CardView = { href: string } & Partial<
  Pick<Extract<LinkContent, { type: "card" }>, "title" | "description" | "image" | "site">
>;

export function renderUrlBlockSync(hrefs: readonly string[], siteUrl: string): string | undefined {
  if (!allExternal(hrefs, siteUrl)) return undefined;
  const markup = urlBlockMarkup(hrefs.map((href) => resolveLinkSync(href, siteUrl)));
  return markup ? renderMarkupHtml(markup) : undefined;
}

export async function urlBlockHast(
  hrefs: readonly string[],
  siteUrl: string,
): Promise<HastContent[] | undefined> {
  if (!allExternal(hrefs, siteUrl)) return undefined;
  const resolved = await Promise.all(hrefs.map((href) => resolveLink(href, siteUrl)));
  const markup = urlBlockMarkup(resolved);
  return markup ? renderMarkupHast(markup) : undefined;
}

function urlBlockMarkup(resolved: readonly LinkResolution[]): MarkupElement | undefined {
  const parts = resolved
    .map(renderResolution)
    .filter((part): part is MarkupElement => part !== null);
  return wrap(parts);
}

function renderResolution(resolved: LinkResolution): MarkupElement | null {
  const content = resolved.content;
  if (content.type === "embed") {
    return embedMarkup(content);
  }

  return cardMarkup({
    href: resolved.href,
    title: content.title,
    description: content.description,
    image: content.image,
    site: content.site,
  });
}

export function cardMarkup(card: CardView): MarkupElement | null {
  const href = safeHref(card.href);
  if (!href) return null;

  const url = resolveWebUrl(href, href);
  if (!url) return null;

  const site = clean(card.site) || url.host;
  const title = clean(card.title) || fallbackTitle(url);
  const description = clean(card.description);
  const image = card.image ? safeSrc(card.image) : null;

  const body = el("span", { class: "link-card-body" }, [
    el("span", { class: "link-card-site label" }, [site]),
    el("span", { class: "link-card-title text-title line-clamp" }, [title]),
  ]);
  if (description) {
    body.children.push(
      el("span", { class: "link-card-description text-small line-clamp" }, [description]),
    );
  }

  const children: MarkupElement[] = [body];
  if (image) {
    children.push(
      el("img", {
        class: "link-card-image",
        src: image,
        alt: "",
        loading: "lazy",
        decoding: "async",
        referrerpolicy: "no-referrer",
      }),
    );
  }

  return el(
    "a",
    {
      class: "link-card box",
      href,
      target: EXTERNAL_TARGET,
      rel: EXTERNAL_REL,
    },
    children,
  );
}

function clean(value: string | undefined): string {
  return value?.replace(/\s+/g, " ").trim() ?? "";
}

function allExternal(hrefs: readonly string[], siteUrl: string): boolean {
  if (hrefs.length === 0) return false;
  return hrefs.every((href) => isExternalUrl(href, siteUrl) && safeHref(href) !== null);
}

function wrap(parts: readonly MarkupElement[]): MarkupElement | undefined {
  if (parts.length === 0) return undefined;
  return parts.length === 1 ? parts[0] : el("div", { class: "link-blocks" }, [...parts]);
}
