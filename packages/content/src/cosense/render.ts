import {
  type CodeBlock,
  type Decoration,
  type InlineNode,
  type LineBlock,
  type Page,
  type TableBlock,
  type TableRow,
  type TopLevelBlock,
  imageSrcOf,
} from "@cosense-toolbox/parser";
import { toPlainText } from "@cosense-toolbox/parser/compile";
import { escapeHtml, safeHref, safeSrc } from "@cosense-toolbox/parser/html";
import { buildLineTree, type LineTreeNode } from "./line-tree";
import { getCosensePage } from "./page";

export type LinkResolution = { mode: "link"; href: string } | { mode: "text" };

/**
 * Cosense が装飾として読む記号（パーサの既定）。`!"#%&'()*+,-./{|}<>_~=`。
 *
 * このサイトは見た目を持たない。`.deco-<記号>` のクラスだけを出し、
 * 色や大きさはテーマの CSS に委ねる。
 */
export const DECORATION_MARKERS = "!\"#%&'()*+,-./{|}<>_~=";

interface CosenseRenderOptions {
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

type CosenseHeading = { depth: number; slug: string; text: string };
type CosenseRenderResult = { html: string; headings: CosenseHeading[] };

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
  return { html: renderPage(getCosensePage(source), options, headings), headings };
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
  const items = buildLineTree(
    body,
    body.length,
    (block) => block.position.start.line + 1,
    (block) => block.indent,
    isBlankBlock,
  );
  const titleHtml =
    title?.type === "title" && title.value.trim() ? `<h1>${escapeHtml(title.value)}</h1>` : "";

  return [titleHtml, renderItems(items, options, headings)].filter(Boolean).join("\n");
}

type BodyBlock = Exclude<TopLevelBlock, { type: "title" }>;
type LineItem = LineTreeNode<BodyBlock> & { render?: LineRender };
type LineKind = "text" | "quote" | "monospace" | "blank";

interface LineRender {
  /** 前後の行とまとめず、独立したブロックとして描くか。 */
  standalone: boolean;
  kind: LineKind;
  /** 目次のアンカー。見出し行だけが持つ。 */
  anchor?: string;
  /** URL だけの行をカードにしたもの。 */
  urlBlock?: string;
}

function isBlankBlock(block: BodyBlock): boolean {
  return block.type === "line" && lineKind(block) === "blank";
}

function lineKind(line: LineBlock): LineKind {
  if (line.children.length === 0 && !line.quote && !line.monospace) return "blank";
  if (line.quote) return "quote";
  if (line.monospace) return "monospace";
  return "text";
}

/**
 * その行をどう描くかを一度だけ決める。
 *
 * 見出し（サイズ装飾）と URL カード、コード、表は、前後の行とまとめずに
 * 独立したブロックにする。それ以外は種類（本文・引用・等幅）ごとにまとめる。
 */
function describeLine(
  item: LineItem,
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): LineRender {
  if (item.render) return item.render;

  const { block } = item;
  if (block.type !== "line") return (item.render = { standalone: true, kind: "text" });

  const kind = lineKind(block);
  const anchor = tocEntryForLine(block, headings);
  const urls =
    kind === "text" && !anchor && options.renderUrlBlock ? standaloneLineUrls(block) : null;
  const urlBlock = urls ? options.renderUrlBlock?.(urls) : undefined;

  return (item.render = {
    standalone: Boolean(anchor) || Boolean(urlBlock),
    kind,
    anchor,
    urlBlock,
  });
}

function renderItems(
  items: readonly LineItem[],
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  const output: string[] = [];
  let index = 0;

  while (index < items.length) {
    const item = items[index];
    if (!item) break;

    if (item.indent > 0) {
      let end = index;
      while (end < items.length && (items[end]?.indent ?? 0) > 0) end++;
      output.push(renderList(items.slice(index, end), options, headings));
      index = end;
      continue;
    }

    const render = describeLine(item, options, headings);

    if (render.standalone) {
      output.push(renderStandalone(item, render, options, headings));
      index += 1;
      continue;
    }

    const group: LineItem[] = [item];
    for (index += 1; index < items.length; index += 1) {
      const next = items[index];
      const last = group.at(-1);
      if (
        !next ||
        !last ||
        last.children.length > 0 ||
        next.indent !== 0 ||
        next.blanksBefore > 0
      ) {
        break;
      }

      const nextRender = describeLine(next, options, headings);
      if (nextRender.standalone || nextRender.kind !== render.kind) break;
      group.push(next);
    }

    output.push(renderGroup(group, render.kind, options, headings));
  }

  return output.filter(Boolean).join("\n");
}

/** 同じ種類の行をまとめる。段落・引用は行ごとに `<br>`、等幅は改行で繋ぐ。 */
function renderGroup(
  items: readonly LineItem[],
  kind: LineKind,
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  const last = items.at(-1);
  const children = last ? renderChildren(last, options, headings) : "";
  const lines = items.map((item) =>
    item.block.type === "line" ? renderInlines(item.block.children, options) : "",
  );
  const body = lines.join(kind === "monospace" ? "\n" : "<br>");

  if (kind === "quote") return `<blockquote><p>${body}</p></blockquote>${children}`;
  if (kind === "monospace") return `<pre><code>${body}</code></pre>${children}`;
  return `<p>${body}</p>${children}`;
}

function renderStandalone(
  item: LineItem,
  render: LineRender,
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
): string {
  const children = renderChildren(item, options, headings);
  const { block } = item;

  if (block.type === "codeBlock") return `${renderCodeBlock(block)}${children}`;
  if (block.type === "table") return `${renderTable(block, options)}${children}`;
  if (render.urlBlock) return `${render.urlBlock}${children}`;

  return `<p${anchorAttribute(render.anchor)}>${renderInlines(block.children, options)}</p>${children}`;
}

function renderListItem(
  item: LineItem,
  render: LineRender,
  options: CosenseRenderOptions,
  headings: CosenseHeading[],
  gap = "",
): string {
  const children = renderChildren(item, options, headings);
  const { block } = item;
  const open = `<li${gap}${anchorAttribute(render.anchor)}>`;

  if (block.type === "codeBlock") return `${open}${renderCodeBlock(block)}${children}</li>`;
  if (block.type === "table") return `${open}${renderTable(block, options)}${children}</li>`;

  const content = render.urlBlock ?? renderInlines(block.children, options);
  return `${open}${wrapContent(content, render.kind)}${children}</li>`;
}

function wrapContent(content: string, kind: LineKind): string {
  if (kind === "quote") return `<blockquote><p>${content}</p></blockquote>`;
  if (kind === "monospace") return `<pre><code>${content}</code></pre>`;
  return content;
}

function anchorAttribute(anchor: string | undefined): string {
  return anchor ? ` id="${escapeHtml(anchor)}"` : "";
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
  const rows = items.map((item, index) => {
    const gap =
      index > 0 && item.blanksBefore > 0
        ? ` data-blanks="${item.blanksBefore}" style="--blanks:${item.blanksBefore}"`
        : "";
    return renderListItem(item, describeLine(item, options, headings), options, headings, gap);
  });

  return `<ul>\n${rows.join("\n")}\n</ul>`;
}

function collectPlainTextInlines(node: InlineNode): string {
  if (node.type === "decoration") return plainTextOf(node.children);
  if (node.type === "hashtag") return `#${node.value}`;
  return PLAIN_TEXT_NODES.has(node.type) ? toPlainText(node) : "";
}

const PLAIN_TEXT_NODES = new Set<InlineNode["type"]>([
  "text",
  "internalLink",
  "externalLink",
  "projectLink",
  "inlineCode",
  "formula",
]);

function plainTextOf(nodes: readonly InlineNode[]): string {
  return nodes.map(collectPlainTextInlines).join("");
}

/**
 * 目次に出す行か。Scrapbox に見出し記法は無いので、行全体のサイズ装飾を
 * 目次の項目として扱う。行を `<h2>` などにはしない（装飾は装飾のまま）。
 *
 * 返すのは行に付ける id。見出し要素を作らないので、目次のアンカーは行に付く。
 */
function tocEntryForLine(line: LineBlock, headings: CosenseHeading[]): string | undefined {
  if (line.quote || line.monospace || line.children.length !== 1) return undefined;

  const [node] = line.children;
  if (!node || node.type !== "decoration" || node.sizeLevel < 1) return undefined;

  const text = plainTextOf(node.children).trim();
  if (!text) return undefined;

  const base = slugify(text) || "section";
  let slug = base;
  for (let index = 1; headings.some((heading) => heading.slug === slug); index += 1) {
    slug = `${base}-${index}`;
  }

  headings.push({ depth: node.sizeLevel >= 2 ? 2 : 3, slug, text });
  return slug;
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
  const cells = (row: TableRow, tag: "th" | "td"): string =>
    row.cells
      .map(
        (cell) =>
          `<${tag}${tag === "th" ? ' scope="col"' : ""}>${renderInlines(cell.children, options)}</${tag}>`,
      )
      .join("");
  const headHtml = `<thead>\n<tr>${cells(head, "th")}</tr>\n</thead>`;
  const bodyHtml =
    body.length > 0
      ? `<tbody>\n${body.map((row) => `<tr>${cells(row, "td")}</tr>`).join("\n")}\n</tbody>`
      : "";

  return `<table class="table">\n${caption}${headHtml}\n${bodyHtml}\n</table>`;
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
    case "formula":
      return `<code>${escapeHtml(node.value)}</code>`;
    case "image":
      return renderMedia("image", imageSrcOf(node), node.link, node.large, options);
    case "video":
      return renderMedia("video", node.src, node.link, node.large, options);
    case "audio":
      return renderAudio(node.src, node.label);
    case "embed":
      return renderEmbed(node.url, options);
    case "location":
      return renderLocation(node.latitude, node.longitude, node.label, options);
    case "icon":
      return renderIcon(node.user, node.count, options);
    case "decoration":
      return renderDecoration(node, options);
    default:
      options.warn?.(
        `[cosense] 未対応のインライン要素を無視しました: ${(node as { type: string }).type}`,
      );
      return "";
  }
}

interface AnchorExtras {
  before?: string;
  afterHref?: string;
  after?: string;
  rel?: boolean;
}

function anchor(
  href: string,
  content: string,
  options: CosenseRenderOptions,
  extras: AnchorExtras = {},
): string {
  const attributes =
    options.linkAttributes?.(href) ?? (extras.rel === false ? {} : { rel: "noreferrer" });
  const attrs = Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${escapeHtml(value)}"`)
    .join("");

  return `<a${extras.before ?? ""} href="${escapeHtml(href)}"${extras.afterHref ?? ""}${attrs}${extras.after ?? ""}>${content}</a>`;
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
    const url =
      node.type === "embed"
        ? node.url
        : node.type === "externalLink" && sameLinkText(node.label, node.target)
          ? node.target
          : null;
    if (url === null) return null;
    urls.push(url);
  }

  return urls;
}

function sameLinkText(label: string, target: string): boolean {
  return label.trim().replace(/\/+$/, "") === target.trim().replace(/\/+$/, "");
}

function renderInternalLink(label: string, target: string, options: CosenseRenderOptions): string {
  const resolution = options.resolveLink?.(target);
  if (resolution?.mode === "text") return `<span class="is-text">${escapeHtml(label)}</span>`;

  const href =
    resolution?.mode === "link"
      ? resolution.href
      : (options.searchHref?.(target) ?? `/?q=${encodeURIComponent(target)}`);
  const missing = resolution?.mode === "link" ? "" : ' class="is-missing"';

  return anchor(href, escapeHtml(label), options, { afterHref: missing, rel: false });
}

function renderExternalLink(label: string, target: string, options: CosenseRenderOptions): string {
  const href = safeHref(target);
  return href ? anchor(href, escapeHtml(label), options) : escapeHtml(label);
}

function renderProjectLink(
  label: string,
  project: string,
  title: string,
  options: CosenseRenderOptions,
): string {
  const href = `https://scrapbox.io/${encodeURIComponent(project)}/${encodeURIComponent(title)}`;
  return anchor(href, escapeHtml(label), options);
}

function renderMedia(
  kind: "image" | "video",
  src: string,
  link: string | undefined,
  large: boolean | undefined,
  options: CosenseRenderOptions,
): string {
  const safe = safeSrc(src);
  if (!safe) return "";

  const media =
    kind === "image"
      ? imageElement(safe)
      : `<video src="${escapeHtml(safe)}" controls preload="metadata"></video>`;
  const content = large
    ? `<span class="deco-*"><strong class="level-3">${media}</strong></span>`
    : media;
  const href = link ? safeHref(link) : null;

  return href ? anchor(href, content, options) : content;
}

function imageElement(src: string): string {
  return `<img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async" />`;
}

function renderAudio(src: string, label: string | undefined): string {
  const safe = safeSrc(src);
  if (!safe) return label ? escapeHtml(label) : "";

  const audio = `<audio src="${escapeHtml(safe)}" controls preload="metadata"></audio>`;
  return label ? `<span>${escapeHtml(label)}</span> ${audio}` : audio;
}

function renderEmbed(url: string, options: CosenseRenderOptions): string {
  const href = safeHref(url);
  return href ? anchor(href, escapeHtml(url), options) : "";
}

function renderLocation(
  latitude: number,
  longitude: number,
  label: string | undefined,
  options: CosenseRenderOptions,
): string {
  const query = `${latitude},${longitude}`;
  const href = `https://www.google.com/maps?q=${encodeURIComponent(query)}`;

  return anchor(href, escapeHtml(label || query), options);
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
  if (!target || !src) return `<span class="icon">@${escapeHtml(user)}</span>`;

  const href = `https://scrapbox.io/${encodeURIComponent(target.project)}/${encodeURIComponent(target.name)}`;
  return anchor(href, imageElement(src).repeat(count), options, {
    before: ' class="icon"',
    after: ` aria-label="${escapeHtml(target.name)}"`,
  });
}

function iconTarget(
  user: string,
  project: string | undefined,
): { project: string; name: string } | undefined {
  if (!user.startsWith("/")) return project ? { project, name: user } : undefined;

  const [iconProject, iconName] = user.slice(1).split("/", 2);
  return iconProject && iconName ? { project: iconProject, name: iconName } : undefined;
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

  if (node.strike) html = `<del>${html}</del>`;
  if (node.underline) html = `<u>${html}</u>`;
  if (node.italic) html = `<em>${html}</em>`;
  if (node.bold) {
    html = `<strong${node.sizeLevel > 0 ? ` class="level-${level}"` : ""}>${html}</strong>`;
  } else if (node.sizeLevel > 0) {
    html = `<span class="level-${level}">${html}</span>`;
  }

  const classes = node.markers.map((marker) => `deco-${marker}`);
  return classes.length > 0
    ? `<span class="${escapeHtml(classes.join(" "))}">${html}</span>`
    : html;
}

/**
 * 本文中の「URL だけの行」をすべて集める。PageView が OGP を先に取るために使う。
 */
export function collectCosenseUrlBlocks(source: string): string[][] {
  const page = getCosensePage(source);
  return page.children.flatMap((block) => {
    if (block.type !== "line") return [];
    const urls = standaloneLineUrls(block);
    return urls ? [urls] : [];
  });
}
