import { type AnyNode, type LineBlock } from "@cosense-toolbox/parser";
import type { FragmentMarker, FragmentSyntax } from "@saqula/astro-visibility/fragments";
import { getCosensePage } from "./page";

interface CosenseBlock {
  start: number;
  end: number;
  indent: number;
  tags: string[];
}

/**
 * Cosense の行・インデント構造を使う区間スキャナ。
 *
 * - マーカーは設定済みのタグだけを制御構文として扱う。
 *   その行とインデントされた子を範囲にする。
 * - 設定していないタグは普通のハッシュタグのまま。
 */
export const cosenseSyntax: FragmentSyntax = {
  name: "cosense",
  scan(body, markers) {
    const lines = body.split(/\r?\n/);
    const blocks = scanCosense(body, lines.length);

    const markerRanges: FragmentMarker[] = [];

    for (const block of blocks) {
      const active = block.tags.filter((tag) => tag in markers);
      if (active.length === 0) continue;

      markerRanges.push({
        start: block.start,
        end: subtreeEnd(blocks, block, lines.length),
        names: active,
        controlLines: [block.start],
      });
    }

    return {
      markers: markerRanges,
      controlLines: [],
      warnings: [],
    };
  },
};

function scanCosense(body: string, lineCount: number): CosenseBlock[] {
  const page = getCosensePage(body);
  const blocks: CosenseBlock[] = [];

  for (const child of page.children as AnyNode[]) {
    if (child.type === "title") continue;

    const node = child as unknown as {
      type: string;
      position?: { start: { line: number }; end: { line: number } };
      indent?: number;
    };
    const start = (node.position?.start.line ?? 0) + 1;
    const end = (node.position?.end.line ?? node.position?.start.line ?? 0) + 1;

    if (node.type === "line") {
      const line = child as LineBlock;
      blocks.push({
        start,
        end,
        indent: Math.max(0, line.indent),
        tags: cosenseTags(line),
      });
      continue;
    }

    blocks.push({
      start,
      end: Math.max(start, end),
      indent: Math.max(0, node.indent ?? 0),
      tags: [],
    });
  }

  return blocks.sort((a, b) => a.start - b.start || a.end - b.end).slice(0, lineCount + 1);
}

function cosenseTags(line: LineBlock): string[] {
  const tags: string[] = [];

  for (const node of line.children) {
    if (node.type === "hashtag") tags.push(node.value);
  }

  return tags;
}

function subtreeEnd(blocks: CosenseBlock[], block: CosenseBlock, lineCount: number): number {
  const index = blocks.indexOf(block);

  for (let i = index + 1; i < blocks.length; i += 1) {
    if (blocks[i]!.indent <= block.indent) return blocks[i]!.start - 1;
  }

  return lineCount;
}
