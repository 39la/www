import type { LineBlock } from "@cosense-toolbox/parser";
import type { FragmentMarker, FragmentSyntax } from "../fragments";
import { buildLineTree, type LineTreeNode } from "./line-tree";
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
    const tree = buildLineTree(
      scanCosense(body, lines.length),
      lines.length,
      (block) => block.start,
      (block) => block.indent,
    );
    const markerRanges: FragmentMarker[] = [];

    const collect = (nodes: readonly LineTreeNode<CosenseBlock>[]): void => {
      for (const node of nodes) {
        const active = node.block.tags.filter((tag) => tag in markers);
        if (active.length > 0) {
          markerRanges.push({
            start: node.block.start,
            end: node.end,
            names: active,
            controlLines: [node.block.start],
          });
        }
        collect(node.children);
      }
    };

    collect(tree);

    return {
      markers: markerRanges,
      warnings: [],
    };
  },
};

function scanCosense(body: string, lineCount: number): CosenseBlock[] {
  const page = getCosensePage(body);
  const blocks: CosenseBlock[] = [];

  for (const child of page.children) {
    if (child.type === "title") continue;

    const start = child.position.start.line + 1;
    const end = child.position.end.line + 1;

    if (child.type === "line") {
      blocks.push({
        start,
        end,
        indent: Math.max(0, child.indent),
        tags: cosenseTags(child),
      });
      continue;
    }

    blocks.push({
      start,
      end: Math.max(start, end),
      indent: Math.max(0, child.indent),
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
