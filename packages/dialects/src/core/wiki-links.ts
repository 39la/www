import { parseInner } from "@osdlc/markdown-link";
import type { Image, Link } from "mdast";
import type { DialectContext } from "./context";
import type { ResolvedWikiLinksOptions } from "../options";
import { text } from "./nodes";

const TYPED_REF = /^[a-z][a-z0-9+.-]*:/iu;

export type WikiToken = NonNullable<ReturnType<typeof parseInner>>;

export type WikiLinkDecision =
  | { kind: "href"; href: string; missing: boolean }
  | { kind: "text"; value: string };

export type WikiEmbedDecision =
  | { kind: "image"; href: string; alt: string; width: number | null; height: number | null }
  | { kind: "link"; href: string; label: string }
  | { kind: "text"; value: string };

interface DecisionContext {
  fileURL?: URL;
}

function withFragment(href: string, token: WikiToken): string {
  const fragment = token.heading ? `#${token.heading}` : token.block ? `#^${token.block}` : "";
  if (!fragment) return href;
  return href.includes("#") ? href : `${href}${fragment}`;
}

export function decideWikiLink(
  token: WikiToken,
  options: ResolvedWikiLinksOptions,
  context: DecisionContext = {},
): WikiLinkDecision {
  const label = token.alias || token.target;
  const resolution = options.resolve(token.target, {
    target: token.target,
    heading: token.heading,
    block: token.block,
    alias: token.alias,
    fileURL: context.fileURL,
    isEmbed: false,
  });

  if (resolution && "href" in resolution) {
    return { kind: "href", href: withFragment(resolution.href, token), missing: false };
  }

  if (resolution && "text" in resolution) {
    return { kind: "text", value: resolution.label ?? label };
  }

  if (TYPED_REF.test(token.target)) {
    return { kind: "text", value: token.alias || typedLabel(token.target) };
  }

  if (options.missing === "text") return { kind: "text", value: label };

  return { kind: "href", href: options.searchHref(token.target), missing: true };
}

export function decideWikiEmbed(
  token: WikiToken,
  options: ResolvedWikiLinksOptions,
  context: DecisionContext = {},
): WikiEmbedDecision {
  const label = token.alias && !token.size ? token.alias : token.target;

  if (!token.size && TYPED_REF.test(token.target) && !token.alias) {
    return { kind: "text", value: typedLabel(token.target) };
  }

  const resolution = options.resolve(token.target, {
    target: token.target,
    heading: token.heading,
    block: token.block,
    alias: token.alias,
    fileURL: context.fileURL,
    isEmbed: true,
  });

  if (!resolution || !("href" in resolution)) {
    return {
      kind: "text",
      value: resolution && "label" in resolution ? (resolution.label ?? label) : label,
    };
  }

  if (resolution.kind === "note") {
    return { kind: "link", href: withFragment(resolution.href, token), label };
  }

  return {
    kind: "image",
    href: resolution.href,
    alt: token.alias && !token.size ? token.alias : "",
    width: token.size?.width ?? null,
    height: token.size?.height ?? null,
  };
}

export function transformWikiLink(
  node: Link,
  context: DialectContext,
  options: ResolvedWikiLinksOptions,
  fileURL?: URL,
): void {
  const inner = wikiInner(node, context, "[[");
  if (inner === undefined) return;

  const parsed = parseInner(inner, false);
  if (!parsed) return;

  const decision = decideWikiLink(parsed, options, { fileURL });
  const label = parsed.alias || parsed.target;

  if (decision.kind === "text") {
    context.replaceNode(node, text(decision.value));
    return;
  }

  context.setUrl(node, decision.href);
  context.setChildren(node, [text(label)]);
  if (decision.missing) setMissingClass(node, context);
}

export function transformWikiImage(
  node: Image,
  context: DialectContext,
  options: ResolvedWikiLinksOptions,
  fileURL?: URL,
): void {
  const inner = wikiInner(node, context, "![[");
  if (inner === undefined) return;

  const parsed = parseInner(inner, true);
  if (!parsed) return;

  const decision = decideWikiEmbed(parsed, options, { fileURL });

  if (decision.kind === "text") {
    context.replaceNode(node, text(decision.value));
    return;
  }

  if (decision.kind === "link") {
    context.replaceNode(node, {
      type: "link",
      url: decision.href,
      children: [text(decision.label)],
    });
    return;
  }

  context.setUrl(node, decision.href);
  context.setAlt(node, decision.alt);

  if (decision.width !== null || decision.height !== null) {
    const data = nodeData(node);
    const properties = dataProperties(data);

    if (decision.width !== null) properties.width = decision.width;
    if (decision.height !== null) properties.height = decision.height;

    context.setData(node, { ...data, hProperties: properties });
  }
}

function wikiInner(
  node: Link | Image,
  context: DialectContext,
  prefix: "[[" | "![[",
): string | undefined {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;

  if (typeof start !== "number" || typeof end !== "number") return undefined;
  if (!context.source.startsWith(prefix, start)) return undefined;
  if (!context.source.endsWith("]]", end)) return undefined;

  return context.source.slice(start + prefix.length, end - 2);
}

function typedLabel(target: string): string {
  return target.slice(0, target.indexOf(":"));
}

function setMissingClass(node: Link, context: DialectContext): void {
  const data = nodeData(node);
  const properties = dataProperties(data);
  const className = Array.isArray(properties.className)
    ? properties.className
    : typeof properties.className === "string"
      ? [properties.className]
      : [];

  properties.className = [...className, "is-missing"];
  context.setData(node, { ...data, hProperties: properties });
}

function nodeData(node: Link | Image): Record<string, unknown> {
  return node.data ? { ...node.data } : {};
}

function dataProperties(data: Record<string, unknown>): Record<string, unknown> {
  const properties = data.hProperties;

  return isRecord(properties) ? { ...properties } : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
