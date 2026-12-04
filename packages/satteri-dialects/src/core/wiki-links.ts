import { parseInner } from "@osdlc/markdown-link";
import type { Image, Link } from "mdast";
import type { MdastVisitorContext } from "satteri";
import type { ResolvedWikiLinksOptions } from "../options";
import type { WikiLinkContext } from "../types";
import { text } from "./nodes";

const TYPED_REF = /^[a-z][a-z0-9+.-]*:/iu;

/**
 * Sätteri が `features.wikilinks` で作った link ノードを、サイトのルートに解決する。
 *
 * source の位置が `[[` で始まるものだけを対象にするので、通常の Markdown
 * リンクには触らない。
 */
export function transformWikiLink(
  node: Link,
  context: MdastVisitorContext,
  options: ResolvedWikiLinksOptions,
  fileURL?: URL,
): void {
  const inner = wikiInner(node, context, "[[");
  if (inner === undefined) return;

  const parsed = parseInner(inner, false);
  if (!parsed) return;

  const wiki = toContext(parsed.target, parsed.heading, parsed.block, parsed.alias, fileURL, false);
  const resolution = options.resolve(parsed.target, wiki);
  const label = parsed.alias || parsed.target;

  if (resolution && "href" in resolution) {
    context.setField(node, "url", resolution.href);
    return;
  }

  if (resolution && "text" in resolution) {
    context.replaceNode(node, text(resolution.label ?? label));
    return;
  }

  // `chatgpt:...` のような typed ref は、サイト内のページではない。
  // alias があればそれを、無ければ scheme 名をテキストとして出す。
  if (TYPED_REF.test(parsed.target)) {
    context.replaceNode(node, text(parsed.alias || typedLabel(parsed.target)));
    return;
  }

  if (options.missing === "text") {
    context.replaceNode(node, text(label));
    return;
  }

  context.setField(node, "url", options.searchHref(parsed.target));
  setMissingClass(node, context);
}

/** `![[...]]` の埋め込み。v1 は画像/添付とノートリンクへのフォールバックだけ。 */
export function transformWikiImage(
  node: Image,
  context: MdastVisitorContext,
  options: ResolvedWikiLinksOptions,
  fileURL?: URL,
): void {
  const inner = wikiInner(node, context, "![[");
  if (inner === undefined) return;

  const parsed = parseInner(inner, true);
  if (!parsed) return;

  const wiki = toContext(parsed.target, parsed.heading, parsed.block, parsed.alias, fileURL, true);
  const resolution = options.resolve(parsed.target, wiki);
  const label = parsed.alias && !parsed.size ? parsed.alias : parsed.target;

  if (!resolution || !("href" in resolution)) {
    context.replaceNode(
      node,
      text(resolution && "label" in resolution ? (resolution.label ?? label) : label),
    );
    return;
  }

  // ノートの transclusion はまだ未対応。リンクに落とす。
  if (resolution.kind === "note") {
    context.replaceNode(node, {
      type: "link",
      url: resolution.href,
      children: [text(label)],
    });
    return;
  }

  context.setField(node, "url", resolution.href);
  context.setField(node, "alt", parsed.alias && !parsed.size ? parsed.alias : "");

  if (parsed.size) {
    const data = nodeData(node);
    const properties = dataProperties(data);

    properties.width = parsed.size.width;
    if (parsed.size.height !== null) properties.height = parsed.size.height;

    context.setField(node, "data", { ...data, hProperties: properties });
  }
}

function wikiInner(
  node: Link | Image,
  context: MdastVisitorContext,
  prefix: "[[" | "![[",
): string | undefined {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;

  if (typeof start !== "number" || typeof end !== "number") return undefined;
  if (!context.source.startsWith(prefix, start)) return undefined;
  if (!context.source.endsWith("]]", end)) return undefined;

  return context.source.slice(start + prefix.length, end - 2);
}

function toContext(
  target: string,
  heading: string | null,
  block: string | null,
  alias: string | null,
  fileURL: URL | undefined,
  isEmbed: boolean,
): WikiLinkContext {
  return { target, heading, block, alias, fileURL, isEmbed };
}

function typedLabel(target: string): string {
  return target.slice(0, target.indexOf(":"));
}

function setMissingClass(node: Link, context: MdastVisitorContext): void {
  const data = nodeData(node);
  const properties = dataProperties(data);
  const className = Array.isArray(properties.className)
    ? properties.className
    : typeof properties.className === "string"
      ? [properties.className]
      : [];

  properties.className = [...className, "is-missing"];
  context.setField(node, "data", { ...data, hProperties: properties });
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
