import { insertAttributes, removeAttribute } from "../../html";
import { DEFAULT_PREVIEW_MODE, PREVIEW_ATTRIBUTE, type PreviewMode } from "./state";

const HTML_TAG = /<html\b([^>]*)>/i;

const HIDDEN_OPEN = "<x-visibility-hidden";
const HIDDEN_CLOSE = "</x-visibility-hidden>";
const HEADING_ID = /<h[1-6]\b[^>]*\bid="([^"]*)"/gi;
const TOC_START = '<nav class="toc"';

export interface StrippedHtml {
  html: string;
  /** 除去した区間の中にあった見出し ID。目次リンクの削除に使う。 */
  hiddenHeadingIds: readonly string[];
}

/** `<html>` にモード属性を付ける。すでにあれば置き換える。 */
export function injectPreviewMode(html: string, mode: PreviewMode): string {
  if (!HTML_TAG.test(html)) return html;

  return html.replace(HTML_TAG, (_match, attributes: string) => {
    const tag = removeAttribute(`<html${attributes}>`, PREVIEW_ATTRIBUTE);
    return insertAttributes(tag, [`${PREVIEW_ATTRIBUTE}="${mode}"`]);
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
 * `TableOfContents.astro` が吐く `<li><a href="#id">…</a></li>` を対象にする。
 * 目次は h3 を h2 の `<li>` 内の `<ol>` に入れてネストするので、li の深さを数えて
 * 1 項目まるごと落とす。
 */
export function removeHiddenTocEntries(html: string, ids: readonly string[]): string {
  if (ids.length === 0) return html;

  const start = html.indexOf(TOC_START);
  if (start === -1) return html;

  const end = html.indexOf("</nav>", start);
  if (end === -1) return html;

  const nav = html.slice(start, end);
  return `${html.slice(0, start)}${filterTocList(nav, new Set(ids))}${html.slice(end)}`;
}

function filterTocList(list: string, hidden: ReadonlySet<string>): string {
  const open = list.indexOf("<ol");
  const openEnd = open === -1 ? -1 : list.indexOf(">", open);
  const close = open === -1 ? -1 : list.lastIndexOf("</ol>");
  if (openEnd === -1 || close === -1 || close < openEnd) return list;

  const items = filterTocItems(list.slice(openEnd + 1, close), hidden);
  return `${list.slice(0, openEnd + 1)}${items}${list.slice(close)}`;
}

function filterTocItems(items: string, hidden: ReadonlySet<string>): string {
  let output = "";
  let cursor = 0;

  while (cursor < items.length) {
    const open = items.indexOf("<li", cursor);
    if (open === -1) {
      output += items.slice(cursor);
      break;
    }

    const blockEnd = tocBlockEnd(items, open);
    if (blockEnd === -1) {
      output += items.slice(cursor);
      break;
    }

    output += items.slice(cursor, open);
    const block = items.slice(open, blockEnd);
    if (!hidden.has(tocEntryId(block) ?? "")) output += filterTocList(block, hidden);
    cursor = blockEnd;
  }

  return output;
}

function tocBlockEnd(items: string, open: number): number {
  let depth = 0;
  let scan = open + 3;

  while (scan < items.length) {
    const nextOpen = items.indexOf("<li", scan);
    const nextClose = items.indexOf("</li>", scan);
    if (nextClose === -1) return -1;

    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth += 1;
      scan = nextOpen + 3;
      continue;
    }

    scan = nextClose + 5;
    if (depth === 0) return scan;
    depth -= 1;
  }

  return -1;
}

function tocEntryId(block: string): string | undefined {
  return /<a\b[^>]*\bhref="#([^"]*)"/.exec(block)?.[1];
}

function collectHeadingIds(fragment: string, ids: Set<string>): void {
  for (const match of fragment.matchAll(HEADING_ID)) {
    if (match[1]) ids.add(match[1]);
  }
}

export function previewHeadScript(): string {
  return `(() => {
  const attribute = ${JSON.stringify(PREVIEW_ATTRIBUTE)};
  const fallback = ${JSON.stringify(DEFAULT_PREVIEW_MODE)};

  if (!document.documentElement.hasAttribute(attribute)) {
    document.documentElement.setAttribute(attribute, fallback);
  }

  const style = document.createElement("style");
  style.textContent = ${JSON.stringify(previewStyle())};
  document.head.append(style);
})();`;
}

function previewStyle(): string {
  return [
    "x-visibility-hidden{display:contents}",
    `html[${PREVIEW_ATTRIBUTE}="visibility"] x-visibility-hidden{display:none!important}`,
  ].join("");
}
