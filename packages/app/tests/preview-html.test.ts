import { describe, expect, test } from "bun:test";
import {
  injectPreviewMode,
  removeHiddenTocEntries,
  stripHiddenFragments,
} from "../src/lib/dev/preview/html";

describe("injectPreviewMode", () => {
  test("<html> にモード属性を付ける", () => {
    const html = '<!doctype html><html lang="ja"><head></head></html>';
    expect(injectPreviewMode(html, "all")).toContain('<html lang="ja" data-preview-mode="all">');
  });

  test("既存のモード属性は置き換える", () => {
    const html = '<html lang="ja" data-preview-mode="all" data-x="1"></html>';
    expect(injectPreviewMode(html, "visibility")).toContain(
      '<html lang="ja" data-x="1" data-preview-mode="visibility">',
    );
  });
});

describe("stripHiddenFragments", () => {
  test("ラッパーと中身を DOM から取り除く", () => {
    const html = [
      "<article>",
      "<p>visible before</p>",
      '<x-visibility-hidden data-visibility="hidden"><p>secret</p></x-visibility-hidden>',
      "<p>visible after</p>",
      "</article>",
    ].join("");

    const result = stripHiddenFragments(html);

    expect(result.html).toBe("<article><p>visible before</p><p>visible after</p></article>");
    expect(result.html).not.toContain("secret");
    expect(result.hiddenHeadingIds).toEqual([]);
  });

  test("ネストしたラッパーを外側ごと取り除き、見出し ID を集める", () => {
    const html = [
      "<article><p>before</p>",
      '<x-visibility-hidden data-visibility="hidden"><ul>',
      '<x-visibility-hidden data-visibility="hidden"><li><p>secret</p></li></x-visibility-hidden>',
      '<x-visibility-hidden data-visibility="hidden"><h2 id="hidden-heading">Hidden</h2></x-visibility-hidden>',
      "</ul></x-visibility-hidden>",
      "<p>after</p></article>",
    ].join("");

    const result = stripHiddenFragments(html);

    expect(result.html).toBe("<article><p>before</p><p>after</p></article>");
    expect(result.hiddenHeadingIds).toEqual(["hidden-heading"]);
  });

  test("ラッパーが無ければそのまま返す", () => {
    const html = "<article><p>text</p></article>";
    expect(stripHiddenFragments(html)).toEqual({ html, hiddenHeadingIds: [] });
  });
});

describe("removeHiddenTocEntries", () => {
  test("非表示見出しの目次リンクだけを削除する", () => {
    const html = [
      '<nav class="toc" aria-label="目次"><ol>',
      '<li class="depth-2"><a href="#visible">Visible</a></li>',
      '<li class="depth-2"><a href="#hidden">Hidden</a></li>',
      "</ol></nav>",
      '<p><a href="#hidden">本文中のリンク</a></p>',
    ].join("");

    const result = removeHiddenTocEntries(html, ["hidden"]);

    expect(result).not.toContain('<li class="depth-2"><a href="#hidden">Hidden</a></li>');
    expect(result).toContain('<a href="#visible">Visible</a>');
    expect(result).toContain('<a href="#hidden">本文中のリンク</a>');
  });

  test("非表示の h2 は子の h3 ごと削除する", () => {
    const html = [
      '<nav class="toc" aria-label="目次"><ol>',
      '<li class="depth-2"><a href="#h2">H2</a><ol>',
      '<li class="depth-3"><a href="#h3">H3</a></li>',
      "</ol></li>",
      '<li class="depth-2"><a href="#next">Next</a></li>',
      "</ol></nav>",
    ].join("");

    const result = removeHiddenTocEntries(html, ["h2", "h3"]);

    expect(result).not.toContain('href="#h2"');
    expect(result).not.toContain('href="#h3"');
    expect(result).toContain('<a href="#next">Next</a>');
  });

  test("親が表示で子の h3 だけ非表示なら子だけ削除する", () => {
    const html = [
      '<nav class="toc" aria-label="目次"><ol>',
      '<li class="depth-2"><a href="#h2">H2</a><ol>',
      '<li class="depth-3"><a href="#h3">H3</a></li>',
      "</ol></li>",
      "</ol></nav>",
    ].join("");

    const result = removeHiddenTocEntries(html, ["h3"]);

    expect(result).toContain('<a href="#h2">H2</a>');
    expect(result).not.toContain('href="#h3"');
  });

  test("先頭が h3 でも削除できる", () => {
    const html = [
      '<nav class="toc" aria-label="目次"><ol>',
      '<li class="depth-3"><a href="#lead">Lead</a></li>',
      '<li class="depth-2"><a href="#h2">H2</a></li>',
      "</ol></nav>",
    ].join("");

    const result = removeHiddenTocEntries(html, ["lead"]);

    expect(result).not.toContain('href="#lead"');
    expect(result).toContain('<a href="#h2">H2</a>');
  });

  test("目次が無ければ何もしない", () => {
    const html = "<article></article>";
    expect(removeHiddenTocEntries(html, ["hidden"])).toBe(html);
  });
});
