import { PREVIEW_ATTRIBUTE, type PreviewMode } from "./contract";

const HTML_TAG = /<html\b([^>]*)>/i;
const MODE_ATTRIBUTE = new RegExp(`\\s${PREVIEW_ATTRIBUTE}=(?:"[^"]*"|'[^']*')`, "i");

const HIDDEN_OPEN = "<x-visibility-hidden";
const HIDDEN_CLOSE = "</x-visibility-hidden>";
const HEADING_ID = /<h[1-6]\b[^>]*\bid="([^"]*)"/gi;
const TOC_START = '<nav aria-labelledby="toc-title"';

export interface StrippedHtml {
  html: string;
  /** 除去した区間の中にあった見出し ID。目次リンクの削除に使う。 */
  hiddenHeadingIds: readonly string[];
}

/** `<html>` にモード属性を付ける。すでにあれば置き換える。 */
export function injectPreviewMode(html: string, mode: PreviewMode): string {
  if (!HTML_TAG.test(html)) return html;

  return html.replace(HTML_TAG, (_match, attributes: string) => {
    const cleaned = attributes.replace(MODE_ATTRIBUTE, "").replace(/\s+$/, "");
    return `<html${cleaned} ${PREVIEW_ATTRIBUTE}="${mode}">`;
  });
}

/**
 * dev の Markdown / MDX が残した非表示区間を、HTML から丸ごと取り除く。
 *
 * 区間は `<x-visibility-hidden>` でネストしていることがあるので、
 * 開きタグと閉じタグの深さを数えて、外側の 1 要素ごと落とす。
 * `visibility` モードではこの関数を通すことで、CSS ではなく DOM 自体から消える。
 */
export function stripHiddenFragments(html: string): StrippedHtml {
  const ids = new Set<string>();
  let output = "";
  let cursor = 0;

  while (cursor < html.length) {
    const open = html.indexOf(HIDDEN_OPEN, cursor);
    if (open === -1) {
      output += html.slice(cursor);
      break;
    }

    output += html.slice(cursor, open);

    const openEnd = html.indexOf(">", open);
    if (openEnd === -1) {
      // 壊れた HTML。ここから先は触らない。
      output += html.slice(open);
      break;
    }

    let depth = 1;
    let scan = openEnd + 1;
    const contentStart = scan;
    let contentEnd = -1;

    while (depth > 0) {
      const nextOpen = html.indexOf(HIDDEN_OPEN, scan);
      const nextClose = html.indexOf(HIDDEN_CLOSE, scan);

      if (nextClose === -1) {
        // 閉じタグが無い。安全側で元の HTML を残す。
        output += html.slice(open);
        return { html: output, hiddenHeadingIds: [...ids] };
      }

      if (nextOpen !== -1 && nextOpen < nextClose) {
        depth += 1;
        const nestedEnd = html.indexOf(">", nextOpen);
        if (nestedEnd === -1) {
          output += html.slice(open);
          return { html: output, hiddenHeadingIds: [...ids] };
        }
        scan = nestedEnd + 1;
        continue;
      }

      depth -= 1;
      if (depth === 0) contentEnd = nextClose;
      scan = nextClose + HIDDEN_CLOSE.length;
    }

    collectHeadingIds(html.slice(contentStart, contentEnd), ids);
    cursor = scan;
  }

  return { html: output, hiddenHeadingIds: [...ids] };
}

/**
 * 非表示区間の中にあった見出しの目次リンクを削除する。
 * `TableOfContents.astro` が吐く `<li><a href="#id">…</a></li>` だけを対象にする。
 */
export function removeHiddenTocEntries(html: string, ids: readonly string[]): string {
  if (ids.length === 0) return html;

  const start = html.indexOf(TOC_START);
  if (start === -1) return html;

  const end = html.indexOf("</nav>", start);
  if (end === -1) return html;

  let nav = html.slice(start, end);
  for (const id of ids) {
    const href = escapeRegExp(`#${id}`);
    nav = nav.replace(
      new RegExp(`<li\\b[^>]*>\\s*<a\\b[^>]*\\bhref="${href}"[^>]*>[\\s\\S]*?</a>\\s*</li>`, "g"),
      "",
    );
  }

  return `${html.slice(0, start)}${nav}${html.slice(end)}`;
}

function collectHeadingIds(fragment: string, ids: Set<string>): void {
  for (const match of fragment.matchAll(HEADING_ID)) {
    if (match[1]) ids.add(match[1]);
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
