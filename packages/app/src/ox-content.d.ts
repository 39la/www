declare module "@ox-content/unplugin" {
  export interface TocEntry {
    depth: number;
    text: string;
    slug: string;
    children: TocEntry[];
  }

  export function parseMarkdownToMdast(source: string, options?: Record<string, unknown>): unknown;

  export function extractTocFromMdast(tree: unknown, maxDepth: number): TocEntry[];

  export function oxContentMdast(this: unknown, options?: Record<string, unknown>): void;
}
