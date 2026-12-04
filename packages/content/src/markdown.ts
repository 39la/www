import type { FragmentMarker, FragmentSyntax } from "./fragments";

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * Markdown / MDX の行ベース区間スキャナ。
 *
 * マーカーは `<!-- visibility:name -->` / `{/* visibility:name * /}` の
 * 単独行だけを認識する。コードフェンス内は無視する。
 */
export const markdownSyntax: FragmentSyntax = {
  name: "markdown",
  scan(body, markers) {
    const lines = body.split(/\r?\n/);
    const codeLines = fenceLines(lines);

    const markerRanges: FragmentMarker[] = [];
    const warnings: string[] = [];
    const stack: { name: string; line: number }[] = [];

    lines.forEach((line, index) => {
      const lineNo = index + 1;
      if (codeLines.has(lineNo)) return;

      const marker = parseMarkdownMarker(line);
      if (!marker) return;

      if (marker.kind === "start") {
        stack.push({ name: marker.name, line: lineNo });
        return;
      }

      const open = stack.map((entry) => entry.name).lastIndexOf(marker.name);
      if (open === -1) {
        warnings.push(`対応する開始マーカーがありません: ${marker.name}`);
        return;
      }

      for (let i = stack.length - 1; i >= open; i -= 1) {
        const entry = stack[i];
        if (!entry) continue;
        const start = entry.line + 1;
        const end = lineNo - 1;

        if (start <= end) {
          markerRanges.push({
            start,
            end,
            names: [entry.name],
            controlLines: [entry.line, lineNo],
            unknown: !(entry.name in markers),
          });
        }

        if (i > open) {
          warnings.push(`マーカー ${entry.name} は ${marker.name} の終了で閉じられました`);
        }
      }

      stack.length = open;
    });

    for (const entry of stack) {
      warnings.push(`終了マーカーがありません: ${entry.name}`);
      const start = entry.line + 1;

      if (start <= lines.length) {
        markerRanges.push({
          start,
          end: lines.length,
          names: [entry.name],
          controlLines: [entry.line],
          unknown: !(entry.name in markers),
        });
      }
    }

    return {
      markers: markerRanges,
      warnings,
    };
  },
};

/** コードフェンスの行（開き・閉じ・中身）。1-based。 */
export function fenceLines(lines: readonly string[]): Set<number> {
  const result = new Set<number>();
  let fence: { char: string; length: number } | undefined;

  lines.forEach((line, index) => {
    const lineNo = index + 1;
    const match = FENCE.exec(line);

    const fenceText = match?.[1];
    const rest = match?.[2];

    if (fence) {
      result.add(lineNo);
      if (
        fenceText &&
        rest !== undefined &&
        fenceText[0] === fence.char &&
        fenceText.length >= fence.length &&
        !rest.trim()
      ) {
        fence = undefined;
      }
      return;
    }

    const char = fenceText?.[0];
    if (fenceText && char) {
      fence = { char, length: fenceText.length };
      result.add(lineNo);
    }
  });

  return result;
}

function parseMarkdownMarker(line: string): { kind: "start" | "end"; name: string } | undefined {
  const value = line.trim();

  const html = /^<!--\s*(\/)?\s*visibility\s*:\s*([A-Za-z0-9_-]+)\s*-->$/i.exec(value);
  const htmlName = html?.[2];
  if (html && htmlName) return { kind: html[1] ? "end" : "start", name: htmlName };

  const jsx = /^\{\s*\/\*\s*(\/)?\s*visibility\s*:\s*([A-Za-z0-9_-]+)\s*\*\/\s*\}$/i.exec(value);
  const jsxName = jsx?.[2];
  if (jsx && jsxName) return { kind: jsx[1] ? "end" : "start", name: jsxName };

  return undefined;
}
