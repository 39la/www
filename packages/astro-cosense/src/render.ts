import {
  type CodeBlock,
  type Decoration,
  type InlineNode,
  type LineBlock,
  type Page,
  type TableBlock,
  imageSrcOf,
} from "@cosense-toolbox/parser";
import { escapeHtml, safeHref, safeSrc } from "@cosense-toolbox/parser/html";
import { getCosensePage } from "./page";

export type LinkResolution = { mode: "link"; href: string } | { mode: "text" };

/**
 * Cosense が装飾として読む記号（パーサの既定）。`!"#%&'()*+,-./{|}<>_~=`。
 *
 * このサイトは見た目を持たない。`.deco-<記号>` のクラスだけを出し、
 * 色や大きさはテーマの CSS に委ねる。
 */
export const DECORATION_MARKERS = "!\"#%&'()*+,-./{|}<>_~=";

export interface CosenseRenderOptions {
  /** 内部リンクの遷移先を返す。見つからなければ `searchHref` へ送る。 */
  resolveLink?: (title: string) => LinkResolution | undefined;
  /** 未解決リンクの遷移先。省略時は `/?q=<title>`。 */
  searchHref?: (title: string) => string;
  /** 未知のノードを無視したときの通知先。 */
  warn?: (message: string) => void;
  /** 外部リンクに付ける属性。Markdown と同じ関数を渡す。 */
  linkAttributes?: (href: string) => Record<string, string> | undefined;
  /** URL だけの行をカード／埋め込みにする。undefined を返すと通常のリンク列。 */
  renderUrlBlock?: (urls: readonly string[]) => string | undefined;
  /**
   * このページの Cosense プロジェクト名。`[user.icon]` の画像 URL に使う。
   * `[/project/user.icon]` は記法側のプロジェクトを使うので不要。
   */
  project?: string;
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
 * Cosense の AST を、Scrapbox 準拠の HTML 契約に合わせて変換する。
 *
 * parser の `toHtml()` は汎用の HTML を返すため、見出し slug や
 * 行・カードのクラスを契約通りに出すには足りない。描画だけを自前で持つ。
 * リンク・画像・本文の抽出には parser の utils を使う
 * （`links.ts` / `content/pages.ts`）。
 */
export function renderCosense(
  source: string,
  options: CosenseRenderOptions = {},
): CosenseRenderResult {
  const headings: CosenseHeading[] = [];
  const html = renderPage(getCosensePage(source), options, headings);
  return { html, headings };
}

/**
 * 本文を Markdown に近い文書として描く。
 *
 * - インデントの無い行は段落（`<p>`）、引用、等幅にする。続く行は `<br>` で繋ぐ。
 * - インデントされた行は、その深さのリスト（`<ul>` / `<li>`）にする。
 * - 空行は段落を分け、リストの中では余白の行にする。
 */
function renderPage(page: Page, options: CosenseRenderOptions, headings: CosenseHeading[]): string {
  const title = page.children.find((block) => block.type === "title");
  const body = page.children.filter((block): block is BodyBlock => block.type !== "title");

  const titleHtml =
    title?.type === "title" && title.value.trim() ? `<h1>${escapeHtml(title.value)}</h1>` : "";

  return [titleHtml, renderItems(buildTree(body), options, headings)].filter(Boolean).join("\n");
}

/** タイトルを除いた本文のブロック。どれもインデントを持つ。 */
type BodyBlock = CodeBlock | TableBlock | LineBlock;

interface LineItem {
  block: BodyBlock;
  indent: number;
  /** 直前にあった空行の数。 */
  blanksBefore: number;
  children: LineItem[];
  /** 描画中に一度だけ決める、この行の扱い。 */
  render?: ItemRender;
}

interface ItemRender {
  /** 前後の行とまとめず、独立したブロックとして描くか。 */
  standalone: boolean;
  kind?: LineKind;
  /** 目次のアンカー。見出し行だけが持つ。 */
  anchor?: string;
  /** URL だけの行をカードにしたもの。 */
  urlBlock?: string;
}

function isBlankBlock(block: BodyBlock | undefined): boolean {
  return block?.type === "line" && lineKind(block) === "blank";
}

/**
 * インデントから親子を決める。空行は親子に参加させず、次の行の
 * `blanksBefore` に数えるだけにする。末尾の空行は次の行が無いので消える。
 */
function buildTree(blocks: readonly BodyBlock[]): LineItem[] {
  const roots: LineItem[] = [];
  const stack: LineItem[] = [];
  let blanks = 0;

  for (const block of blocks) {
    if (isBlankBlock(block)) {
      blanks += 1;
      continue;
    }

    const indent = Math.max(0, block.indent);
    const item: LineItem = { block, indent, blanksBefore: blanks, children: [] };
    blanks = 0;

    // 同じ深さ・浅い行が来たら、その行の親まで戻る。
    while (stack.length > 0 && stack.at(-1)!.indent >= indent) stack.pop();

    const parent = stack.at(-1);
    if (parent) parent.children.push(item);
    else roots.push(item);

    stack.push(item);
  }

  return roots;
}

/**
 * その行をどう描くかを一度だけ決める。
 *
 * 見出し（サイズ装飾）と URL カード、コード、表は、前後の行とまとめずに
 * 独立したブロックにする。それ以外は種類（本文・引用・等幅）ごとにまとめる。
 */
function describeItem(
  item: LineItem,
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): ItemRender {
  if (item.render) return item.render;

  const { block } = item;
  if (block.type !== "line") {
    item.render = { standalone: true };
    return item.render;
  }

  const kind = lineKind(block);
  const anchor = tocEntryForLine(block, headings);
  const urlBlock = kind === "text" && !anchor ? renderUrlBlockFor(block, options) : undefined;

  item.render = { standalone: Boolean(anchor) || Boolean(urlBlock), kind, anchor, urlBlock };
  return item.render;
}

function renderItems(
  items: readonly LineItem[],
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  const output: string[] = [];
  let index = 0;

  while (index < items.length) {
    const item = items[index]!;

    if (item.indent > 0) {
      // インデント付きの行が続く範囲を 1 つのリストにする。
      const group: LineItem[] = [];
      while (index < items.length && items[index]!.indent > 0) {
        group.push(items[index]!);
        index += 1;
      }
      output.push(renderList(group, options, headings));
      continue;
    }

    const render = describeItem(item, options, headings);

    if (render.standalone) {
      output.push(renderBlockItem(item, render, options, headings));
      index += 1;
      continue;
    }

    // 空行・別の種類・インデント行が来るまで、同じ種類の行をまとめる。
    // 子リストを持つ行は、その後でまとまりを閉じる（子の位置がずれないように）。
    const group: LineItem[] = [item];
    index += 1;

    while (index < items.length && group.at(-1)!.children.length === 0) {
      const next = items[index]!;
      if (next.indent !== 0 || next.blanksBefore > 0) break;
      const nextRender = describeItem(next, options, headings);
      if (nextRender.standalone || nextRender.kind !== render.kind) break;
      group.push(next);
      index += 1;
    }

    output.push(renderGroup(group, render.kind, options, headings));
  }

  return output.filter(Boolean).join("\n");
}

/**
 * 同じ種類の行をまとめる。段落・引用は行ごとに `<br>`、等幅は改行で繋ぐ。
 */
function renderGroup(
  items: readonly LineItem[],
  kind: LineKind | undefined,
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  const last = items.at(-1)!;
  const children = renderChildren(last, options, headings);
  const lines = items.map((item) => renderInlines((item.block as LineBlock).children, options));

  if (kind === "quote") {
    return `<blockquote><p>${lines.join("<br>")}</p></blockquote>${children}`;
  }
  if (kind === "monospace") {
    return `<pre><code>${lines.join("\n")}</code></pre>${children}`;
  }

  return `<p>${lines.join("<br>")}</p>${children}`;
}

function renderBlockItem(
  item: LineItem,
  render: ItemRender,
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  const children = renderChildren(item, options, headings);
  const { block } = item;

  if (block.type === "codeBlock") return `${renderCodeBlock(block)}${children}`;
  if (block.type === "table") return `${renderTable(block, options)}${children}`;

  const anchor = render.anchor ? ` id="${escapeHtml(render.anchor)}"` : "";
  if (render.urlBlock) return `${render.urlBlock}${children}`;

  return `<p${anchor}>${renderInlines(block.children, options)}</p>${children}`;
}

function renderListItem(
  item: LineItem,
  render: ItemRender,
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  const children = renderChildren(item, options, headings);
  const { block } = item;

  if (block.type === "codeBlock") return `<li>${renderCodeBlock(block)}${children}</li>`;
  if (block.type === "table") return `<li>${renderTable(block, options)}${children}</li>`;

  const anchor = render.anchor ? ` id="${escapeHtml(render.anchor)}"` : "";
  const content = render.urlBlock ?? renderInlines(block.children, options);

  if (render.kind === "quote") {
    return `<li${anchor}><blockquote><p>${content}</p></blockquote>${children}</li>`;
  }
  if (render.kind === "monospace") {
    return `<li${anchor}><pre><code>${content}</code></pre>${children}</li>`;
  }

  return `<li${anchor}>${content}${children}</li>`;
}

function renderChildren(
  item: LineItem,
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  if (item.children.length === 0) return "";
  return `\n${renderList(item.children, options, headings)}`;
}

function renderList(
  items: readonly LineItem[],
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  const output: string[] = [];

  items.forEach((item, index) => {
    const rendered = renderListItem(item, describeItem(item, options, headings), options, headings);
    const gap =
      index > 0 && item.blanksBefore > 0
        ? ` data-blanks="${item.blanksBefore}" style="--blanks:${item.blanksBefore}"`
        : "";
    output.push(gap ? `${rendered.slice(0, 3)}${gap}${rendered.slice(3)}` : rendered);
  });

  return `<ul>\n${output.join("\n")}\n</ul>`;
}

/** URL だけの行なら、その行のカード／埋め込みを返す。 */
function renderUrlBlockFor(line: LineBlock, options: CosenseRenderOptions): string | undefined {
  if (!options.renderUrlBlock) return undefined;
  const urls = standaloneLineUrls(line);
  return urls ? options.renderUrlBlock(urls) : undefined;
}

type LineKind = "text" | "quote" | "monospace" | "blank";

function lineKind(line: LineBlock): LineKind {
  if (line.children.length === 0 && !line.quote && !line.monospace) return "blank";
  if (line.quote) return "quote";
  if (line.monospace) return "monospace";
  return "text";
}

/**
 * 目次に出す行か。Scrapbox に見出し記法は無いので、行全体のサイズ装飾を
 * 目次の項目として扱う。行を `<h2>` などにはしない（装飾は装飾のまま）。
 *
 * 返すのは行に付ける id。見出し要素を作らないので、目次のアンカーは行に付く。
 */
function tocEntryForLine(line: LineBlock, headings: CosenseHeading[]): string | undefined {
  if (line.quote || line.monospace) return undefined;
  if (line.children.length !== 1) return undefined;

  const [node] = line.children;
  if (node.type !== "decoration" || node.sizeLevel < 1) return undefined;

  const text = plainTextOf(node.children).trim();
  if (!text) return undefined;

  const slug = uniqueSlug(text, headings);
  headings.push({ depth: node.sizeLevel >= 2 ? 2 : 3, slug, text });
  return slug;
}

/** 目次のラベル用。装飾やリンクの中身から文字だけを取り出す。 */
function plainTextOf(nodes: readonly InlineNode[]): string {
  let text = "";

  for (const node of nodes) {
    switch (node.type) {
      case "text":
        text += node.value;
        break;
      case "internalLink":
        text += node.label;
        break;
      case "hashtag":
        text += `#${node.value}`;
        break;
      case "externalLink":
      case "projectLink":
        text += node.label;
        break;
      case "inlineCode":
      case "formula":
        text += node.value;
        break;
      case "decoration":
        text += plainTextOf(node.children);
        break;
      default:
        break;
    }
  }

  return text;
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
  const captionId = filename ? `code-caption-${block.position.start.offset}` : undefined;
  const caption = captionId
    ? `<figcaption id="${captionId}">${escapeHtml(filename)}</figcaption>\n`
    : "";
  const label = captionId ? ` aria-labelledby="${captionId}"` : ` aria-label="コード"`;

  return `<figure class="code-block">
${caption}<pre role="region"${label} tabindex="0"><code>${code}</code></pre>
</figure>`;
}

function renderTable(block: TableBlock, options: CosenseRenderOptions): string {
  const [head, ...body] = block.rows;
  if (!head) return "";

  const name = block.name.trim();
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

  return `<table class="table">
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
      return renderInternalLink(node.label, node.target, options);
    case "hashtag":
      return renderInternalLink(`#${node.value}`, node.value, options);
    case "externalLink":
      return renderExternalLink(node.label, node.target, options);
    case "projectLink":
      return renderProjectLink(node.label, node.project, node.title, options);
    case "inlineCode":
      return `<code>${escapeHtml(node.value)}</code>`;
    case "image":
      return renderImage(imageSrcOf(node), node.link, node.large, options);
    case "video":
      return renderVideo(node.src, node.link, node.large, options);
    case "audio":
      return renderAudio(node.src, node.label);
    case "embed":
      return renderEmbed(node.url, options);
    case "location":
      return renderLocation(node.latitude, node.longitude, node.label, options);
    case "icon":
      return renderIcon(node.user, node.count, options);
    case "formula":
      return `<code>${escapeHtml(node.value)}</code>`;
    case "decoration":
      return renderDecoration(node, options);
    default:
      warnUnknown(options, "インライン要素", (node as unknown as { type: string }).type);
      return "";
  }
}

function warnUnknown(options: CosenseRenderOptions, kind: string, type: string): void {
  options.warn?.(`[cosense] 未対応の${kind}を無視しました: ${type}`);
}

/** サイト共通のリンク属性を HTML の属性列にする。 */
function linkAttrs(
  href: string,
  options: CosenseRenderOptions,
  fallback: Record<string, string> = {},
): string {
  const attributes = options.linkAttributes?.(href) ?? fallback;
  return Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${escapeHtml(value)}"`)
    .join("");
}

/**
 * 行が URL だけでできているなら、その URL を返す。
 * 前後に文がある行や、表示名を変えたリンクは対象外。
 */
function standaloneLineUrls(line: LineBlock): string[] | null {
  if (line.quote || line.monospace) return null;

  const nodes = line.children.filter((node) => !(node.type === "text" && !node.value.trim()));
  if (nodes.length === 0) return null;

  const urls: string[] = [];
  for (const node of nodes) {
    if (node.type === "embed") {
      urls.push(node.url);
      continue;
    }
    if (node.type === "externalLink" && sameLinkText(node.label, node.target)) {
      urls.push(node.target);
      continue;
    }
    return null;
  }

  return urls;
}

function sameLinkText(label: string, target: string): boolean {
  return label.trim().replace(/\/+$/, "") === target.trim().replace(/\/+$/, "");
}

function renderInternalLink(label: string, target: string, options: CosenseRenderOptions): string {
  const resolution = options.resolveLink?.(target);

  if (resolution?.mode === "text") {
    return `<span class="is-text">${escapeHtml(label)}</span>`;
  }

  const href =
    resolution?.mode === "link"
      ? resolution.href
      : (options.searchHref?.(target) ?? `/?q=${encodeURIComponent(target)}`);
  const missing = resolution?.mode === "link" ? "" : ' class="is-missing"';

  return `<a href="${escapeHtml(href)}"${missing}${linkAttrs(href, options)}>${escapeHtml(label)}</a>`;
}

function renderExternalLink(label: string, target: string, options: CosenseRenderOptions): string {
  const href = safeHref(target);
  if (!href) return escapeHtml(label);
  return `<a href="${escapeHtml(href)}"${linkAttrs(href, options, { rel: "noreferrer" })}>${escapeHtml(label)}</a>`;
}

function renderProjectLink(
  label: string,
  project: string,
  title: string,
  options: CosenseRenderOptions,
): string {
  const href = `https://scrapbox.io/${encodeURIComponent(project)}/${encodeURIComponent(title)}`;

  return `<a href="${escapeHtml(href)}"${linkAttrs(href, options, { rel: "noreferrer" })}>${escapeHtml(label)}</a>`;
}

function renderImage(
  src: string,
  link: string | undefined,
  large: boolean | undefined,
  options: CosenseRenderOptions,
): string {
  const safe = safeSrc(src);
  if (!safe) return "";

  const image = `<img src="${escapeHtml(safe)}" alt="" loading="lazy" decoding="async" />`;
  const href = link ? safeHref(link) : null;
  const content = largeDecoration(image, large);

  return href
    ? `<a href="${escapeHtml(href)}"${linkAttrs(href, options, { rel: "noreferrer" })}>${content}</a>`
    : content;
}

function renderVideo(
  src: string,
  link: string | undefined,
  large: boolean | undefined,
  options: CosenseRenderOptions,
): string {
  const safe = safeSrc(src);
  if (!safe) return "";

  const video = `<video src="${escapeHtml(safe)}" controls preload="metadata"></video>`;
  const href = link ? safeHref(link) : null;
  const content = largeDecoration(video, large);

  return href
    ? `<a href="${escapeHtml(href)}"${linkAttrs(href, options, { rel: "noreferrer" })}>${content}</a>`
    : content;
}

function largeDecoration(content: string, large: boolean | undefined): string {
  return large
    ? `<span class="deco-*"><strong class="level-3">${content}</strong></span>`
    : content;
}

function renderAudio(src: string, label: string | undefined): string {
  const safe = safeSrc(src);
  if (!safe) return label ? escapeHtml(label) : "";

  const audio = `<audio src="${escapeHtml(safe)}" controls preload="metadata"></audio>`;
  return label ? `<span>${escapeHtml(label)}</span> ${audio}` : audio;
}

function renderEmbed(url: string, options: CosenseRenderOptions): string {
  const href = safeHref(url);
  if (!href) return "";

  return `<a href="${escapeHtml(href)}"${linkAttrs(href, options, { rel: "noreferrer" })}>${escapeHtml(url)}</a>`;
}

function renderLocation(
  latitude: number,
  longitude: number,
  label: string | undefined,
  options: CosenseRenderOptions,
): string {
  const query = `${latitude},${longitude}`;
  const href = `https://www.google.com/maps?q=${encodeURIComponent(query)}`;
  const text = label || query;

  return `<a href="${escapeHtml(href)}"${linkAttrs(href, options, { rel: "noreferrer" })}>${escapeHtml(text)}</a>`;
}

/**
 * ユーザー／ページのアイコン。`[user.icon]` と `[/project/user.icon]`。
 *
 * Cosense は `/api/pages/{project}/{name}/icon` でアイコン画像を返す。
 * 同じプロジェクトのアイコンはプロジェクト名が要るので、`project` が
 * 無ければテキストに落とす（URL をでっち上げない）。
 */
function renderIcon(user: string, count: number, options: CosenseRenderOptions): string {
  const target = iconTarget(user, options.project);
  const src = target ? safeSrc(iconApiSrc(target.project, target.name)) : null;

  if (!target || !src) {
    return `<span class="icon">@${escapeHtml(user)}</span>`;
  }

  const href = `https://scrapbox.io/${encodeURIComponent(target.project)}/${encodeURIComponent(target.name)}`;
  const images = Array.from(
    { length: count },
    () => `<img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async" />`,
  ).join("");

  return `<a class="icon" href="${escapeHtml(href)}"${linkAttrs(href, options, {
    rel: "noreferrer",
  })} aria-label="${escapeHtml(target.name)}">${images}</a>`;
}

function iconTarget(
  user: string,
  project: string | undefined,
): { project: string; name: string } | undefined {
  if (user.startsWith("/")) {
    const rest = user.slice(1);
    const slash = rest.indexOf("/");
    if (slash <= 0 || slash === rest.length - 1) return undefined;
    return { project: rest.slice(0, slash), name: rest.slice(slash + 1) };
  }

  return project ? { project, name: user } : undefined;
}

function iconApiSrc(project: string, name: string): string {
  return `https://scrapbox.io/api/pages/${encodeURIComponent(project)}/${encodeURIComponent(name)}/icon`;
}

/**
 * 装飾。Scrapbox 準拠で、記号ごとの `.deco-<記号>` を span に付ける
 * （`DECORATION_MARKERS` の全記号。複数なら書いた順）。サイズは
 * `strong.level-N`（N は `*` の数）にする。
 *
 * 見た目は持たない。色や大きさはテーマの CSS が `.deco-!` などを見て決める。
 * 見出し要素にはしない。`[** ]` は「大きい文字」であって見出しではない。
 */
function renderDecoration(node: Decoration, options: CosenseRenderOptions): string {
  let html = renderInlines(node.children, options);
  const level = Math.min(node.sizeLevel + 1, 9);

  // 内側から外側へ。太字が一番外に来る（Scrapbox と同じ）。
  if (node.strike) html = `<del>${html}</del>`;
  if (node.underline) html = `<u>${html}</u>`;
  if (node.italic) html = `<em>${html}</em>`;

  if (node.bold) {
    html =
      node.sizeLevel > 0
        ? `<strong class="level-${level}">${html}</strong>`
        : `<strong>${html}</strong>`;
  } else if (node.sizeLevel > 0) {
    html = `<span class="level-${level}">${html}</span>`;
  }

  const classes = node.markers.map((marker) => `deco-${marker}`);
  if (classes.length === 0) return html;

  return `<span class="${escapeHtml(classes.join(" "))}">${html}</span>`;
}

/**
 * 本文中の「URL だけの行」をすべて集める。PageView が OGP を先に取るために使う。
 */
export function collectCosenseUrlBlocks(source: string): string[][] {
  const page = getCosensePage(source);
  const blocks: string[][] = [];

  for (const block of page.children) {
    if (block.type !== "line") continue;
    const urls = standaloneLineUrls(block);
    if (urls) blocks.push(urls);
  }

  return blocks;
}
