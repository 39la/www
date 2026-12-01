import type { FragmentMarker, FragmentSyntax } from "./fragments";

interface MarkdownScan {
  codeLines: Set<number>;
}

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
    const { codeLines } = scanMarkdown(lines);

    const markerRanges: FragmentMarker[] = [];
    const controlLines = new Set<number>();
    const warnings: string[] = [];
    const stack: { name: string; line: number }[] = [];

    lines.forEach((line, index) => {
      const lineNo = index + 1;
      if (codeLines.has(lineNo)) return;

      const marker = parseMarkdownMarker(line);
      if (!marker) return;

      controlLines.add(lineNo);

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
        const entry = stack[i]!;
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
      controlLines: [...controlLines],
      warnings,
    };
  },
};

function scanMarkdown(lines: string[]): MarkdownScan {
  const codeLines = new Set<number>();
  let fence: { char: string; length: number } | undefined;

  lines.forEach((line, index) => {
    const lineNo = index + 1;
    const trimmed = line.trimStart();
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);

    if (fence) {
      codeLines.add(lineNo);
      if (fenceMatch && fenceMatch[1]![0] === fence.char && fenceMatch[1]!.length >= fence.length) {
        fence = undefined;
      }
      return;
    }

    if (fenceMatch) {
      fence = { char: fenceMatch[1]![0]!, length: fenceMatch[1]!.length };
      codeLines.add(lineNo);
      return;
    }
  });

  return { codeLines };
}

function parseMarkdownMarker(line: string): { kind: "start" | "end"; name: string } | undefined {
  const value = line.trim();

  const html = /^<!--\s*(\/)?\s*visibility\s*:\s*([A-Za-z0-9_-]+)\s*-->$/i.exec(value);
  if (html) return { kind: html[1] ? "end" : "start", name: html[2]! };

  const jsx = /^\{\s*\/\*\s*(\/)?\s*visibility\s*:\s*([A-Za-z0-9_-]+)\s*\*\/\s*\}$/i.exec(value);
  if (jsx) return { kind: jsx[1] ? "end" : "start", name: jsx[2]! };

  return undefined;
}
