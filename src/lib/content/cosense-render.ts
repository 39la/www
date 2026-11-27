import {
  type AnyNode,
  type CodeBlock,
  type Decoration,
  type InlineNode,
  type LineBlock,
  type Page,
  type TableBlock,
} from "@cosense-toolbox/parser";
import { escapeHtml, safeHref, safeSrc } from "@cosense-toolbox/parser/html";
import { getCosensePage } from "./cosense";
import type { Language } from "../language";

export type LinkResolution =
  | { mode: "link"; href: string; lang?: Language }
  | { mode: "text"; lang?: Language };

export interface CosenseRenderOptions {
  /** 内部リンクの遷移先を返す。見つからなければ検索ページへ送る。 */
  resolveLink?: (title: string) => LinkResolution | undefined;
}

export interface CosenseHeading {
  depth: number;
  slug: string;
  text: string;
}

export interface CosenseRenderResult {
  html: string;
  headings: CosenseHeading[];
}

/**
 * Cosense の AST を、このサイトの HTML 契約に合わせて変換する。
 *
 * parser の `toHtml()` は汎用の HTML を返すため、`data-line` / `data-indent` や
 * 見出し slug を契約通りに出すには足りない。ここでは契約に必要な属性を
 * 自分で付けたいので、描画だけを自前で持つ。リンク・画像・本文の抽出には
 * parser の utils を使う（`links/graph.ts` / `pages.ts`）。
 */
export function renderCosense(
  source: string,
  options: CosenseRenderOptions = {},
): CosenseRenderResult {
  const headings: CosenseHeading[] = [];
  const html = renderPage(getCosensePage(source), options, headings);
  return { html, headings };
}

function renderPage(page: Page, options: CosenseRenderOptions, headings: CosenseHeading[]): string {
  const output: string[] = [];
  let lines: LineBlock[] = [];

  const flush = () => {
    if (lines.length > 0) {
      output.push(renderLineList(buildOutline(lines), options, headings));
      lines = [];
    }
  };

  for (const block of page.children) {
    if (block.type === "line") {
      if (block.children.length > 0) lines.push(block);
      continue;
    }

    flush();
    output.push(renderBlock(block, options));
  }

  flush();

  return output.filter(Boolean).join("\n");
}

function renderBlock(block: AnyNode, options: CosenseRenderOptions): string {
  switch (block.type) {
    case "title":
      return block.value.trim()
        ? `<h1 data-block="title" data-line="${block.position.start.line}">${escapeHtml(block.value)}</h1>`
        : "";
    case "codeBlock":
      return renderCodeBlock(block);
    case "table":
      return renderTable(block, options);
    default:
      warnUnknown("ブロック", block.type);
      return "";
  }
}

interface OutlineItem {
  line: LineBlock;
  children: OutlineItem[];
}

function buildOutline(lines: LineBlock[]): OutlineItem[] {
  const roots: OutlineItem[] = [];
  // indent は「空白の数」なので、2スペース／4スペースのように段が飛ぶことがある。
  // 深さをそのまま添字にせず、実際の indent 値を持つスタックで親を決める。
  const stack: { indent: number; item: OutlineItem }[] = [];

  for (const line of lines) {
    const indent = Math.max(0, line.indent);
    const item: OutlineItem = { line, children: [] };

    while (stack.length > 0 && stack.at(-1)!.indent >= indent) stack.pop();

    const parent = stack.at(-1)?.item;
    (parent ? parent.children : roots).push(item);
    stack.push({ indent, item });
  }

  return roots;
}

function renderLineList(
  items: OutlineItem[],
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  const content = items.map((item) => renderLineItem(item, options, headings)).join("\n");
  return `<ul class="lines">\n${content}\n</ul>`;
}

function renderLineItem(
  item: OutlineItem,
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  const { line } = item;
  const kind = lineKind(line);
  const indent = Math.max(0, line.indent);
  const children =
    item.children.length > 0 ? `\n${renderLineList(item.children, options, headings)}` : "";

  return `<li class="line" data-indent="${indent}" data-line="${line.position.start.line}" data-kind="${kind}">
<div class="line-content">${renderLineBody(line, kind, options, headings)}</div>${children}
</li>`;
}

type LineKind = "text" | "quote" | "monospace";

function lineKind(line: LineBlock): LineKind {
  if (line.quote) return "quote";
  if (line.monospace) return "monospace";
  return "text";
}

function renderLineBody(
  line: LineBlock,
  kind: LineKind,
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  const heading = headingForLine(line);

  if (heading) {
    const text = heading.node.value.trim();
    const slug = uniqueSlug(text, headings);
    const level = heading.node.sizeLevel >= 2 ? 2 : 3;
    headings.push({ depth: level, slug, text });

    return `<h${level} id="${escapeHtml(slug)}">${renderInlines(heading.node.children, options)}</h${level}>`;
  }

  const content = renderInlines(line.children, options);

  if (kind === "quote") return `<blockquote><p>${content}</p></blockquote>`;
  if (kind === "monospace") return `<pre><code>${content}</code></pre>`;
  return `<p>${content}</p>`;
}

function headingForLine(line: LineBlock): { node: Decoration } | undefined {
  if (line.quote || line.monospace) return undefined;
  if (line.children.length !== 1) return undefined;

  const [node] = line.children;
  if (node.type !== "decoration" || node.sizeLevel < 1) return undefined;
  if (!node.value.trim()) return undefined;

  return { node };
}

function uniqueSlug(text: string, headings: CosenseHeading[]): string {
  const base = slugify(text) || "section";
  const used = new Set(headings.map((heading) => heading.slug));

  if (!used.has(base)) return base;

  let index = 1;
  while (used.has(`${base}-${index}`)) index++;
  return `${base}-${index}`;
}

function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\s/]+/g, "-")
    .replace(/[^\p{L}\p{N}\-_]/gu, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function renderCodeBlock(block: CodeBlock): string {
  const filename = block.filename.trim();
  const code = block.lines.map((line) => escapeHtml(line.value)).join("\n");
  const filenameAttr = filename ? ` data-filename="${escapeHtml(filename)}"` : "";
  const caption = filename ? `<figcaption>${escapeHtml(filename)}</figcaption>\n` : "";

  return `<figure class="code-block" data-block="code" data-indent="${Math.max(0, block.indent)}" data-line="${block.position.start.line}"${filenameAttr}>
${caption}<pre><code>${code}</code></pre>
</figure>`;
}

function renderTable(block: TableBlock, options: CosenseRenderOptions): string {
  const [head, ...body] = block.rows;
  if (!head) return "";

  const name = block.name.trim();
  const nameAttr = name ? ` data-name="${escapeHtml(name)}"` : "";
  const caption = name ? `<caption>${escapeHtml(name)}</caption>\n` : "";

  const headHtml = `<thead>
<tr>${head.cells.map((cell) => `<th scope="col">${renderInlines(cell.children, options)}</th>`).join("")}</tr>
</thead>`;

  const bodyHtml =
    body.length > 0
      ? `<tbody>
${body
  .map(
    (row) =>
      `<tr>${row.cells
        .map((cell) => `<td>${renderInlines(cell.children, options)}</td>`)
        .join("")}</tr>`,
  )
  .join("\n")}
</tbody>`
      : "";

  return `<table class="table" data-block="table" data-indent="${Math.max(0, block.indent)}" data-line="${block.position.start.line}"${nameAttr}>
${caption}${headHtml}
${bodyHtml}
</table>`;
}

function renderInlines(nodes: readonly InlineNode[], options: CosenseRenderOptions): string {
  return nodes.map((node) => renderInline(node, options)).join("");
}

function renderInline(node: InlineNode, options: CosenseRenderOptions): string {
  switch (node.type) {
    case "text":
      return escapeHtml(node.value);
    case "internalLink":
      return renderInternalLink(node.label, node.target, options, "internal");
    case "hashtag":
      return renderInternalLink(`#${node.value}`, node.value, options, "hashtag");
    case "externalLink":
      return renderExternalLink(node.label, node.target);
    case "projectLink":
      return renderProjectLink(node.label, node.project, node.title);
    case "inlineCode":
      return `<code>${escapeHtml(node.value)}</code>`;
    case "image":
      return renderImage(node.src, node.link, node.large);
    case "video":
      return renderVideo(node.src, node.large);
    case "audio":
      return renderAudio(node.src, node.label);
    case "embed":
      return renderEmbed(node.url, node.provider, node.kind);
    case "location":
      return renderLocation(node.latitude, node.longitude, node.label, node.zoom);
    case "icon":
      return renderIcon(node.user, node.count);
    case "formula":
      return `<code data-formula>${escapeHtml(node.value)}</code>`;
    case "decoration":
      return renderDecoration(node, options);
    default:
      warnUnknown("インライン要素", (node as unknown as { type: string }).type);
      return "";
  }
}

function warnUnknown(kind: string, type: string): void {
  if (import.meta.env.DEV) {
    console.warn(`[cosense] 未対応の${kind}を無視しました: ${type}`);
  }
}

function renderInternalLink(
  label: string,
  target: string,
  options: CosenseRenderOptions,
  kind: "internal" | "hashtag",
): string {
  const resolution = options.resolveLink?.(target);
  const attrs = `data-link="${kind}" data-target="${escapeHtml(target)}"`;
  const lang = resolution?.lang;
  const langAttr = lang ? ` data-lang="${escapeHtml(lang)}"` : "";

  if (resolution?.mode === "text") {
    return `<span ${attrs}${langAttr} data-state="text">${escapeHtml(label)}</span>`;
  }

  const href = resolution?.mode === "link" ? resolution.href : `/?q=${encodeURIComponent(target)}`;
  const state = resolution?.mode === "link" ? "resolved" : "missing";

  return `<a href="${escapeHtml(href)}" ${attrs}${langAttr} data-state="${state}">${escapeHtml(label)}</a>`;
}

function renderExternalLink(label: string, target: string): string {
  const href = safeHref(target);
  if (!href) return escapeHtml(label);
  return `<a href="${escapeHtml(href)}" data-link="external" rel="noreferrer">${escapeHtml(label)}</a>`;
}

function renderProjectLink(label: string, project: string, title: string): string {
  const href = `https://scrapbox.io/${encodeURIComponent(project)}/${encodeURIComponent(title)}`;
  const titleAttr = title ? ` data-title="${escapeHtml(title)}"` : "";

  return `<a href="${escapeHtml(href)}" data-link="project" data-project="${escapeHtml(project)}"${titleAttr} rel="noreferrer">${escapeHtml(label)}</a>`;
}

function renderImage(src: string, link: string | undefined, large: boolean | undefined): string {
  const safe = safeSrc(src);
  if (!safe) return "";

  const largeAttr = large ? ` data-large="true"` : "";
  const image = `<img src="${escapeHtml(safe)}" alt="" loading="lazy" decoding="async"${largeAttr} />`;
  const href = link ? safeHref(link) : null;

  return href
    ? `<a href="${escapeHtml(href)}" data-link="image" rel="noreferrer">${image}</a>`
    : image;
}

function renderVideo(src: string, large: boolean | undefined): string {
  const safe = safeSrc(src);
  if (!safe) return "";

  const largeAttr = large ? ` data-large="true"` : "";
  return `<video src="${escapeHtml(safe)}" controls preload="metadata"${largeAttr}></video>`;
}

function renderAudio(src: string, label: string | undefined): string {
  const safe = safeSrc(src);
  if (!safe) return label ? escapeHtml(label) : "";

  const audio = `<audio src="${escapeHtml(safe)}" controls preload="metadata"></audio>`;
  return label ? `<span data-audio-label>${escapeHtml(label)}</span> ${audio}` : audio;
}

function renderEmbed(url: string, provider: string, kind: string | undefined): string {
  const href = safeHref(url);
  if (!href) return "";

  const kindAttr = kind ? ` data-embed-kind="${escapeHtml(kind)}"` : "";
  return `<a href="${escapeHtml(href)}" data-link="embed" data-provider="${escapeHtml(provider)}"${kindAttr} rel="noreferrer">${escapeHtml(url)}</a>`;
}

function renderLocation(
  latitude: number,
  longitude: number,
  label: string | undefined,
  zoom: number | undefined,
): string {
  const query = `${latitude},${longitude}`;
  const href = `https://www.google.com/maps?q=${encodeURIComponent(query)}`;
  const text = label || query;
  const zoomAttr = zoom !== undefined ? ` data-zoom="${zoom}"` : "";

  return `<a href="${escapeHtml(href)}" data-link="location" data-lat="${latitude}" data-lon="${longitude}"${zoomAttr} rel="noreferrer">${escapeHtml(text)}</a>`;
}

function renderIcon(user: string, count: number): string {
  return `<span class="icon" data-icon="${escapeHtml(user)}" data-count="${count}">@${escapeHtml(user)}</span>`;
}

function renderDecoration(node: Decoration, options: CosenseRenderOptions): string {
  let html = renderInlines(node.children, options);

  if (node.bold || node.sizeLevel > 0) {
    const size = node.sizeLevel > 0 ? ` data-size="${node.sizeLevel}"` : "";
    html = `<strong${size}>${html}</strong>`;
  }
  if (node.italic) html = `<em>${html}</em>`;
  if (node.underline) html = `<u>${html}</u>`;
  if (node.strike) html = `<del>${html}</del>`;

  return html;
}
