/**
 * URL だけの段落・行を、リンクカードか埋め込みに変える。
 *
 * Markdown（hast）と Cosense（行）の両方がこのモジュールを通る。
 * 非同期版は OGP を取りに行き、同期版は PageView が先に取得したキャッシュを読む。
 */

import { safeHref, safeSrc } from "@cosense-toolbox/parser/html";
import { embedMarkup } from "./embed";
import { resolveLink, resolveLinkSync, type LinkResolution } from "./service";
import {
  el,
  renderMarkupHast,
  renderMarkupHtml,
  type HastNode,
  type MarkupElement,
} from "./markup";
import { EXTERNAL_REL, EXTERNAL_TARGET, fallbackTitle, isExternalUrl } from "./url";

export interface CardView {
  href: string;
  title?: string;
  description?: string;
  image?: string | null;
  site?: string;
}

/** 同期版。PageView が `prefetchLinks` で先に取得している前提。 */
export function renderUrlBlockSync(hrefs: readonly string[], siteUrl: string): string | undefined {
  const markup = urlBlockMarkupSync(hrefs, siteUrl);
  return markup ? renderMarkupHtml(markup) : undefined;
}

/** Markdown / MDX 用。生 HTML ではなく hast を返す。 */
export async function urlBlockHast(
  hrefs: readonly string[],
  siteUrl: string,
): Promise<HastNode[] | undefined> {
  const markup = await urlBlockMarkup(hrefs, siteUrl);
  return markup ? renderMarkupHast(markup) : undefined;
}

async function urlBlockMarkup(
  hrefs: readonly string[],
  siteUrl: string,
): Promise<MarkupElement | undefined> {
  if (!allExternal(hrefs, siteUrl)) return undefined;

  const parts: MarkupElement[] = [];
  for (const href of hrefs) {
    const resolved = await resolveLink(href, siteUrl);
    const markup = renderResolution(resolved);
    if (markup) parts.push(markup);
  }

  return wrap(parts);
}

function urlBlockMarkupSync(hrefs: readonly string[], siteUrl: string): MarkupElement | undefined {
  if (!allExternal(hrefs, siteUrl)) return undefined;

  const parts: MarkupElement[] = [];
  for (const href of hrefs) {
    const markup = renderResolution(resolveLinkSync(href, siteUrl));
    if (markup) parts.push(markup);
  }

  return wrap(parts);
}

function renderResolution(resolved: LinkResolution): MarkupElement | null {
  const content = resolved.content;
  if (content.type === "embed") {
    return embedMarkup({ ...content, href: resolved.key });
  }

  return cardMarkup({
    href: resolved.href,
    title: content.title,
    description: content.description,
    image: content.image,
    site: content.site,
  });
}

/** 1 枚のリンクカード。OGP が無くても URL から読める形にする。 */
export function cardMarkup(card: CardView): MarkupElement | null {
  const href = safeHref(card.href);
  if (!href) return null;

  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }

  const target = href;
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
      href: target,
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
