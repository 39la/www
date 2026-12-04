import type { PhrasingContent, Root, Text } from "mdast";
import type { MdastTarget, MdastVisitorContext } from "satteri";

/**
 * Obsidian / Zenn のインライン脚注 `^[text]` を GFM の脚注に変換する。
 *
 * Sätteri は `[^id]` だけをパースするので、`^[...]` はテキストのまま残る。
 * ここでは mdast のテキストを走査し、参照を `footnoteReference` に置き換え、
 * 中身を末尾の `footnoteDefinition` として足す。中身は本文から切り出した
 * ノードをそのまま移すので、強調・リンク・コード・wikilink などは
 * 再パースせずに保たれる。
 *
 * `^[` と `]` が別のノードにまたがる（中に強調やリンクがある）場合も、
 * 間のノードをそのまま定義に移す。脚注の中の入れ子脚注と、
 * リンク・脚注定義・見出しの中のインライン脚注は対象外。
 */
export function transformInlineFootnotes(root: Root, context: MdastVisitorContext): void {
  const source = context.source;
  const spans: Span[] = [];

  walk(root, source, spans);
  if (spans.length === 0) return;

  // 先に現れた脚注が後続を飲み込む場合（入れ子）は、外側だけを残す。
  spans.sort((a, b) => a.openSource - b.openSource);
  const kept: Span[] = [];
  let lastEnd = -1;
  for (const span of spans) {
    if (span.openSource < lastEnd) continue;
    kept.push(span);
    lastEnd = span.closeSource + 1;
  }

  assignIdentifiers(kept, source);

  const byParent = new Map<MdastTarget, Span[]>();
  for (const span of kept) {
    const list = byParent.get(span.parent);
    if (list) list.push(span);
    else byParent.set(span.parent, [span]);
  }

  for (const [parent, list] of byParent) {
    rewriteParent(parent, list, context);
  }

  // 定義は生の Markdown ではなく mdast として足す。生で足すと、Sätteri の
  // visitor が中身を走査しないため、脚注の中の wikilink などが解決されない。
  context.appendChild(
    root,
    kept.map((span) => ({
      type: "footnoteDefinition",
      identifier: span.id,
      label: span.id,
      children: [{ type: "paragraph", children: span.nodes }],
    })),
  );
}

interface Span {
  parent: MdastTarget;
  openChildIndex: number;
  openValueIndex: number;
  openSource: number;
  closeChildIndex: number;
  closeValueIndex: number;
  closeSource: number;
  /** 定義に移す中身。本文から取り除いたノードをそのまま使う。 */
  nodes: PhrasingContent[];
  /** 中身が空かどうかの判定にだけ使う、元ソースの `^[` と `]` の間。 */
  inner: string;
  id: string;
}

const PHRASING_TYPES = new Set<string>([
  "text",
  "emphasis",
  "strong",
  "delete",
  "html",
  "inlineCode",
  "break",
  "link",
  "image",
  "linkReference",
  "imageReference",
  "footnote",
  "footnoteReference",
  "inlineMath",
  "superscript",
  "subscript",
  "mdxJsxTextElement",
  "mdxTextExpression",
]);

const ENTITY = /^&(?:#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]+);/u;

/**
 * リンクの中、脚注定義の中、見出しの中は触らない。
 *
 * リンクは参照を壊し、脚注は入れ子になり、見出しは目次と slug に脚注番号が
 * 混ざる（Sätteri の heading 収集は `<sup>` の文字も拾う）。
 */
const SKIP = new Set(["link", "linkReference", "footnoteDefinition", "heading"]);

function walk(node: MdastTarget, source: string, spans: Span[]): void {
  const children = childrenOf(node);
  if (!children || SKIP.has(node.type)) return;

  collectSpans(node, children, source, spans);

  for (const child of children) walk(child, source, spans);
}

function childrenOf(node: MdastTarget): MdastTarget[] | undefined {
  if (!("children" in node) || !Array.isArray(node.children)) return undefined;
  return node.children.filter(isMdastTarget);
}

function collectSpans(
  parent: MdastTarget,
  children: MdastTarget[],
  source: string,
  spans: Span[],
): void {
  for (let index = 0; index < children.length; index += 1) {
    const child = children[index];
    if (!child || !isText(child)) continue;

    const range = sourceRange(child);
    if (!range) continue;
    const text = child;

    let search = range.start;
    while (search < range.end) {
      const open = findOpen(source, search, range.end);
      if (open < 0) break;

      const close = findClose(source, children, index, open);
      if (!close) {
        search = open + 2;
        continue;
      }

      const inner = source.slice(open + 2, close.source);
      const openValueIndex = valueIndexAt(text, source, open);
      const closeValueIndex = valueIndexAt(close.child, source, close.source);

      // 空の脚注と、位置が取れないノードは触らない。
      if (inner.trim() && openValueIndex >= 0 && closeValueIndex >= 0) {
        spans.push({
          parent,
          openChildIndex: index,
          openValueIndex,
          openSource: open,
          closeChildIndex: close.index,
          closeValueIndex,
          closeSource: close.source,
          inner,
          nodes: [],
          id: "",
        });
      }

      search = close.source + 1;
    }
  }
}

/**
 * `^[` から対応する `]` を、同じ親の直接のテキスト子だけから探す。
 *
 * 強調やリンクは不透明な兄弟として飛ばす。中に `]` があっても閉じない代わりに、
 * `^[a *b* c]` のような「中に強調がある」ケースは、閉じ `]` が後続の
 * テキストに来るので正しく拾える。
 */
function findClose(
  source: string,
  children: MdastTarget[],
  startIndex: number,
  openSource: number,
): { child: Text; index: number; source: number } | null {
  let depth = 1;

  for (let index = startIndex; index < children.length; index += 1) {
    const child = children[index];
    if (!child || !isText(child)) continue;

    const range = sourceRange(child);
    if (!range) continue;

    let i = index === startIndex ? openSource + 2 : range.start;
    while (i < range.end) {
      const char = source[i];

      if (char === "\\") {
        i += 2;
        continue;
      }

      if (char === "[") depth += 1;
      else if (char === "]") {
        depth -= 1;
        if (depth === 0) return { child, index, source: i };
      }

      i += 1;
    }
  }

  return null;
}

/** エスケープされていない `^[` を、[start, end) から探す。 */
function findOpen(source: string, start: number, end: number): number {
  for (let i = start; i + 1 < end; i += 1) {
    if (source[i] !== "^" || source[i + 1] !== "[") continue;
    if (isEscaped(source, i)) continue;
    return i;
  }

  return -1;
}

function isEscaped(source: string, index: number): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && source[i] === "\\"; i -= 1) count += 1;
  return count % 2 === 1;
}

function sourceRange(node: MdastTarget): { start: number; end: number } | null {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (typeof start !== "number" || typeof end !== "number") return null;

  return { start, end };
}

function isMdastTarget(value: unknown): value is MdastTarget {
  return typeof value === "object" && value !== null && "type" in value;
}

function isText(node: MdastTarget): node is Text {
  return node.type === "text" && "value" in node;
}

function isPhrasingContent(node: MdastTarget): node is PhrasingContent {
  return PHRASING_TYPES.has(node.type);
}

/**
 * ソース上の位置を、テキストノードの `value` の index に直す。
 *
 * `value` はエスケープと実体参照を解いた後の文字列なので、ソースを同じ規則で
 * 読み進める。数値実体参照の長さだけはデコードして数える。
 */
function valueIndexAt(node: Text, source: string, offset: number): number {
  const range = sourceRange(node);
  if (!range) return -1;

  let sourceIndex = range.start;
  let valueIndex = 0;

  while (sourceIndex < offset && sourceIndex < range.end) {
    if (source[sourceIndex] === "\\" && sourceIndex + 1 < range.end) {
      sourceIndex += 2;
      valueIndex += 1;
      continue;
    }

    if (source[sourceIndex] === "&") {
      const match = ENTITY.exec(source.slice(sourceIndex, range.end));
      if (match) {
        sourceIndex += match[0].length;
        valueIndex += decodedLength(match[0]);
        continue;
      }
    }

    sourceIndex += 1;
    valueIndex += 1;
  }

  return valueIndex;
}

function decodedLength(entity: string): number {
  try {
    if (/^&#[xX]/u.test(entity)) {
      return String.fromCodePoint(Number.parseInt(entity.slice(3, -1), 16)).length;
    }

    if (entity.startsWith("&#")) {
      return String.fromCodePoint(Number.parseInt(entity.slice(2, -1), 10)).length;
    }
  } catch {
    return 1;
  }

  return 1;
}

function assignIdentifiers(spans: Span[], source: string): void {
  // 定義だけでなく、参照だけの `[^id]` とも衝突させない。孤児の参照が
  // 生成した脚注を指してしまうため。
  const existing = new Set([...source.matchAll(/\[\^([^\]\s]+)\]/gu)].map((match) => match[1]));
  let counter = 0;

  for (const span of spans) {
    let id: string;
    do {
      counter += 1;
      id = `inline-${counter}`;
    } while (existing.has(id));

    existing.add(id);
    span.id = id;
  }
}

/**
 * 親の children を一度に組み直す。
 *
 * 複数の脚注が同じテキストノードを共有しても、テキストノードを指す
 * replace を何度も撃たないで済む。
 */
function rewriteParent(parent: MdastTarget, spans: Span[], context: MdastVisitorContext): void {
  const children = childrenOf(parent);
  if (!children) return;

  for (const span of spans) {
    span.nodes = innerNodes(span, children);
  }

  const starts = new Set(spans.map((span) => span.openChildIndex));
  const closers = new Set(
    spans
      .filter((span) => span.closeChildIndex !== span.openChildIndex)
      .map((span) => span.closeChildIndex),
  );
  const removed = new Set<number>();

  for (const span of spans) {
    for (let index = span.openChildIndex + 1; index < span.closeChildIndex; index += 1) {
      removed.add(index);
    }
  }

  const next: MdastTarget[] = [];

  for (let index = 0; index < children.length; index += 1) {
    if (removed.has(index)) continue;

    const child = children[index];
    if (!child) continue;

    if (isText(child) && (starts.has(index) || closers.has(index))) {
      next.push(...rewriteText(child, index, spans, closers.has(index)));
      continue;
    }

    next.push(child);
  }

  context.setField(parent, "children", next);
}

/**
 * 脚注の `^[` と `]` の間を、本文から切り出す。
 *
 * 途中のノードは本文から消えて定義へ移るので、同じオブジェクトを使い回せる。
 * `^[` / `]` と同じテキストノードに収まっている場合は、その範囲を切り出す。
 */
function innerNodes(span: Span, children: MdastTarget[]): PhrasingContent[] {
  const open = children[span.openChildIndex];
  const close = children[span.closeChildIndex];
  if (!open || !close || !isText(open) || !isText(close)) return [];

  if (span.openChildIndex === span.closeChildIndex) {
    const value = open.value.slice(span.openValueIndex + 2, span.closeValueIndex);
    return value ? [{ type: "text", value }] : [];
  }

  const nodes: PhrasingContent[] = [];
  const afterOpen = open.value.slice(span.openValueIndex + 2);
  if (afterOpen) nodes.push({ type: "text", value: afterOpen });

  for (let index = span.openChildIndex + 1; index < span.closeChildIndex; index += 1) {
    const child = children[index];
    if (child && isPhrasingContent(child)) nodes.push(child);
  }

  const beforeClose = close.value.slice(0, span.closeValueIndex);
  if (beforeClose) nodes.push({ type: "text", value: beforeClose });

  return nodes;
}

function rewriteText(
  node: Text,
  index: number,
  spans: Span[],
  startsInside: boolean,
): MdastTarget[] {
  const cuts: { at: number; open: Span | null; close: Span | null }[] = [];

  for (const span of spans) {
    if (span.openChildIndex === index) {
      cuts.push({ at: span.openValueIndex, open: span, close: null });
    }
    if (span.closeChildIndex === index) {
      cuts.push({ at: span.closeValueIndex, open: null, close: span });
    }
  }

  cuts.sort((a, b) => a.at - b.at);

  const result: MdastTarget[] = [];
  let cursor = 0;
  let inside = startsInside;

  for (const cut of cuts) {
    if (!inside) {
      const before = node.value.slice(cursor, cut.at);
      if (before) result.push({ type: "text", value: before });
    }

    if (cut.open) {
      result.push({
        type: "footnoteReference",
        identifier: cut.open.id,
        label: cut.open.id,
      });
      inside = true;
      cursor = cut.at + 2;
    } else {
      inside = false;
      cursor = cut.at + 1;
    }
  }

  if (!inside) {
    const rest = node.value.slice(cursor);
    if (rest) result.push({ type: "text", value: rest });
  }

  return result;
}
