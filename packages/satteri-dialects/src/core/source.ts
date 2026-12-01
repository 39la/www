import type { ContainerDirective } from "satteri";

const CONTAINER_LINE = /^(:{3,})\s*([A-Za-z][\w-]*)(.*)$/u;
const TRAILING_ATTRIBUTES = /\s*\{[^}]*\}\s*$/u;

/**
 * `:::details タイトル` の `タイトル` を元ソースから拾う。
 *
 * Sätteri は containerDirective の name は返すが、name の後ろに空白で
 * 続けたトークンは AST に残さない。position は正しいので、その行を
 * 読み直して復元する。
 */
export function containerRest(node: ContainerDirective, source: string): string {
  const start = node.position?.start;
  if (!start || typeof start.offset !== "number") return "";

  const lineStart = source.lastIndexOf("\n", start.offset - 1) + 1;
  const lineEnd = source.indexOf("\n", start.offset);
  const line = source.slice(lineStart, lineEnd === -1 ? source.length : lineEnd);
  const local = line.slice(Math.max(0, start.column - 1));
  const match = CONTAINER_LINE.exec(local);

  if (!match) return "";

  const rest = (match[3] ?? "").replace(TRAILING_ATTRIBUTES, "").trim();

  // `:::details[タイトル]` の label が何らかの理由で label 段落に
  // ならなかった場合のフォールバック。
  const bracket = /^\[([^\]]*)\]\s*(.*)$/u.exec(rest);
  if (bracket) {
    return [bracket[1], bracket[2]].filter((part) => part !== "").join(" ");
  }

  return rest;
}
