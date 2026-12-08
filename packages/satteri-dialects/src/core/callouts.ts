import type { Blockquote, PhrasingContent } from "mdast";
import type { MdastVisitorContext } from "satteri";
import type { ResolvedCalloutOptions } from "../options";
import type { CalloutKind } from "../types";
import { element, paragraph, text, type ElementProperties, type Node } from "./nodes";

const MARKER = /^[ \t]*\[!([A-Za-z][\w-]*)\]([-+]?)[ \t]?/u;

/** GitHub の 5 種。大文字で書かれたときだけ GitHub alerts として扱う。 */
const GITHUB_ALERTS: Record<string, CalloutKind | undefined> = {
  NOTE: "note",
  TIP: "tip",
  IMPORTANT: "important",
  WARNING: "warning",
  CAUTION: "caution",
};

/** Obsidian の組込タイプと alias。小文字・大文字混在はこちら。 */
const OBSIDIAN_CALLOUTS: Record<string, CalloutKind | undefined> = {
  note: "note",
  abstract: "abstract",
  summary: "abstract",
  tldr: "abstract",
  info: "info",
  todo: "todo",
  tip: "tip",
  hint: "tip",
  important: "tip",
  success: "success",
  check: "success",
  done: "success",
  question: "question",
  help: "question",
  faq: "question",
  warning: "warning",
  caution: "warning",
  attention: "warning",
  failure: "failure",
  fail: "failure",
  missing: "failure",
  danger: "danger",
  error: "danger",
  bug: "bug",
  example: "example",
  quote: "quote",
  cite: "quote",
};

export function transformCallout(
  node: Blockquote,
  context: MdastVisitorContext,
  options: ResolvedCalloutOptions,
): void {
  const first = node.children[0];

  if (!first || first.type !== "paragraph") return;

  const marker = first.children[0];

  if (!marker || marker.type !== "text") return;

  const match = MARKER.exec(marker.value);
  if (!match) return;

  const rawType = match[1];
  if (rawType === undefined) return;
  const fold = match[2] ?? "";
  const lowerType = rawType.toLowerCase();

  // GitHub は大文字（[!NOTE]）で書く。小文字・混在は Obsidian の
  // callout として読む。fold が付いていれば GitHub alerts には無い
  // 概念なので Obsidian に倒す。
  const github =
    rawType === rawType.toUpperCase() &&
    Object.hasOwn(GITHUB_ALERTS, rawType) &&
    fold === "" &&
    options.github;

  const kind = github ? GITHUB_ALERTS[rawType] : OBSIDIAN_CALLOUTS[lowerType];

  if (!kind) return;
  if (!github && !options.obsidian) return;

  // マーカーを落とした残り。インライン要素を跨いでも壊れないように、
  // 文字列ではなく mdast の children のまま扱う。
  const inline = [...first.children] as PhrasingContent[];
  const remainder = marker.value.slice(match[0].length);

  if (remainder !== "") {
    inline[0] = text(remainder);
  } else {
    inline.shift();
  }

  let titleChildren: PhrasingContent[];
  let bodyChildren: PhrasingContent[];

  if (github) {
    // GitHub alerts にタイトルは無い。マーカー以降はすべて本文。
    titleChildren = [text(options.titles[kind])];
    bodyChildren = trimBodyStart(inline);
  } else {
    const split = splitTitleAndBody(inline);
    titleChildren = trimTitle(split.title);

    if (titleChildren.length === 0) {
      titleChildren = [text(options.titles[kind])];
    }

    bodyChildren = trimBodyStart(split.body);
  }

  const content: Node[] = [];

  if (bodyChildren.length > 0) content.push(paragraph(bodyChildren));
  content.push(...(node.children.slice(1) as Node[]));

  const classes = ["callout", `callout-${kind}`];
  const contentElement =
    content.length > 0 ? [element("div", { className: "callout-content" }, content)] : [];

  if (fold === "-" || fold === "+") {
    const properties: ElementProperties = { className: classes };

    if (fold === "+") properties.open = true;

    context.replaceNode(
      node,
      element("details", properties, [
        element("summary", { className: "callout-title" }, titleChildren),
        ...contentElement,
      ]),
    );

    return;
  }

  const children = options.showTitle
    ? [element("p", { className: "callout-title" }, titleChildren), ...contentElement]
    : contentElement;

  context.replaceNode(node, element("aside", { className: classes }, children));
}

/** 最初の改行で、マーカー行（タイトル行）と本文を分ける。 */
function splitTitleAndBody(inline: PhrasingContent[]): {
  title: PhrasingContent[];
  body: PhrasingContent[];
} {
  const index = inline.findIndex((child) => child.type === "text" && child.value.includes("\n"));

  if (index === -1) return { title: inline, body: [] };

  const split = inline[index];
  if (!split || split.type !== "text") return { title: inline, body: [] };

  const newline = split.value.indexOf("\n");
  const before = split.value.slice(0, newline);
  const after = split.value.slice(newline + 1);

  return {
    title: [...inline.slice(0, index), ...(before !== "" ? [text(before)] : [])],
    body: [...(after !== "" ? [text(after)] : []), ...inline.slice(index + 1)],
  };
}

/** 本文の先頭の改行・空白だけ落とす。 */
function trimBodyStart(children: PhrasingContent[]): PhrasingContent[] {
  const body = [...children];

  while (body.length > 0) {
    const first = body[0];
    if (!first || first.type !== "text") break;
    const value = first.value.trimStart();

    if (value === "") {
      body.shift();
      continue;
    }

    body[0] = text(value);
    break;
  }

  return body;
}

/** タイトル行の前後の空白だけ落とす。インライン要素は残す。 */
function trimTitle(children: PhrasingContent[]): PhrasingContent[] {
  const trimmed = [...children];
  const first = trimmed[0];

  if (first && first.type === "text") {
    const value = first.value.trimStart();

    if (value === "") trimmed.shift();
    else trimmed[0] = text(value);
  }

  const last = trimmed.at(-1);

  if (last && last.type === "text") {
    const value = last.value.trimEnd();

    if (value === "") trimmed.pop();
    else trimmed[trimmed.length - 1] = text(value);
  }

  return trimmed;
}
