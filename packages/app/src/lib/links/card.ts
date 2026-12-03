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
import { EXTERNAL_REL, EXTERNAL_TARGET, fallbackTitle, isExternalUrl, resolveWebUrl } from "./url";

export interface CardView {
  href: string;
  title?: string;
  description?: string;
  image?: string | null;
  site?: string;
}

export function renderUrlBlockSync(hrefs: readonly string[], siteUrl: string): string | undefined {
  if (!allExternal(hrefs, siteUrl)) return undefined;
  const markup = urlBlockMarkup(hrefs.map((href) => resolveLinkSync(href, siteUrl)));
  return markup ? renderMarkupHtml(markup) : undefined;
}

export async function urlBlockHast(
  hrefs: readonly string[],
  siteUrl: string,
): Promise<HastNode[] | undefined> {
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
