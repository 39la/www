/**
 * URL だけの段落・行を、リンクカードか埋め込みに変える。
 *
 * Markdown（hast）と Cosense（行）の両方がこのモジュールを通る。
 * 非同期版は OGP を取りに行き、同期版は PageView が先に取得したキャッシュを読む。
 */

import { safeHref, safeSrc } from "@cosense-toolbox/parser/html";
import { embedMarkup, matchEmbedCached, resolveEmbed } from "./embed";
import {
  el,
  renderMarkupHast,
  renderMarkupHtml,
  type HastNode,
  type MarkupElement,
} from "./markup";
import { getCardMetadata, getCachedCardMetadata } from "./ogp";
import { EXTERNAL_REL, EXTERNAL_TARGET, isExternalUrl, normalizeUrl } from "./url";

export interface CardView {
  href: string;
  title?: string;
  description?: string;
  image?: string | null;
  site?: string;
}

/** URL だけのブロックをカード／埋め込みの HTML にする。外部 URL 以外が混ざれば undefined。 */
export async function renderUrlBlock(
  hrefs: readonly string[],
  siteUrl: string,
): Promise<string | undefined> {
  const markup = await urlBlockMarkup(hrefs, siteUrl);
  return markup ? renderMarkupHtml(markup) : undefined;
}

/** 同期版。OGP は PageView が `prefetchCardMetadata` で先に取っている前提。 */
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
    const embed = await resolveEmbed(href, siteUrl);
    if (embed) {
      parts.push(embedMarkup(embed));
      continue;
    }

    const card = cardMarkup(await getCardMetadata(href, siteUrl));
    if (card) parts.push(card);
  }

  return wrap(parts);
}

function urlBlockMarkupSync(hrefs: readonly string[], siteUrl: string): MarkupElement | undefined {
  if (!allExternal(hrefs, siteUrl)) return undefined;

  const parts: MarkupElement[] = [];
  for (const href of hrefs) {
    const embed = matchEmbedCached(href, siteUrl);
    if (embed) {
      parts.push(embedMarkup(embed));
      continue;
    }

    const card = cardMarkup(getCachedCardMetadata(href, siteUrl) ?? { href });
    if (card) parts.push(card);
  }

  return wrap(parts);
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

  const normalized = normalizeUrl(url);
  normalized.hash = url.hash;
  const target = normalized.href;
  const site = clean(card.site) || url.host;
  const title = clean(card.title) || pathTitle(url) || url.host;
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
        sizes: "(min-width: 44rem) 7rem, 5rem",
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

/** 1 枚のリンクカードを HTML にする。 */
export function renderCardHtml(card: CardView): string {
  const markup = cardMarkup(card);
  return markup ? renderMarkupHtml(markup) : "";
}

function pathTitle(url: URL): string {
  try {
    return decodeURIComponent(url.pathname)
      .replace(/^\/+|\/+$/g, "")
      .replaceAll("/", " / ");
  } catch {
    return url.pathname.replace(/^\/+|\/+$/g, "").replaceAll("/", " / ");
  }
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
