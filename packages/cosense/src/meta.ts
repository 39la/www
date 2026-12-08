import { toPlainText } from "@cosense-toolbox/parser/compile";
import { collect, collectLinks } from "@cosense-toolbox/parser/utils";
import { getCosensePage } from "./page";

const MEDIA_PATH = /\/media\/[a-f0-9]{24}(?:-[0-9]+q[0-9]+)?\.[a-z0-9]+/g;

/** 要約に使う本文テキスト。タイトル行は除く。 */
export function cosensePlainText(source: string): string {
  return toPlainText(getCosensePage(source))
    .replace(MEDIA_PATH, " ")
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** 本文中の内部リンクのターゲット。出現順。 */
export function cosenseLinks(source: string): string[] {
  return collectLinks(getCosensePage(source));
}

/** 本文中の画像 URL。出現順。 */
export function cosenseImageUrls(source: string): string[] {
  return collect(getCosensePage(source), "image").map((node) => node.src);
}

/**
 * 1 行目のタイトル。空なら `undefined`。
 *
 * Cosense は 1 行目がページ名なので、Markdown の最初の h1 と同じ役割になる。
 * タイトルを決めるときも、本文が h1 を持つかを決めるときもこれを使う。
 */
export function cosenseTitle(source: string): string | undefined {
  const first = getCosensePage(source).children[0];
  return first?.type === "title" && first.value.trim() ? first.value.trim() : undefined;
}
