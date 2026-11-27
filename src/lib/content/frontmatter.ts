import { parse as parseYaml } from "yaml";

const FRONTMATTER_RE = /^\uFEFF?---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n+|$)/;

export interface Frontmatter {
  data: Record<string, unknown>;
  body: string;
}

/**
 * YAML frontmatter を本文から分ける。
 * `.md` / `.mdx` / `.csn` のどれでも同じ扱いにする。
 */
export function splitFrontmatter(source: string, filePath: string): Frontmatter {
  const match = FRONTMATTER_RE.exec(source);
  if (!match) return { data: {}, body: source };

  let parsed: unknown;
  try {
    parsed = parseYaml(match[1] ?? "");
  } catch (error) {
    throw new Error(`frontmatter の YAML を読めません: ${filePath}`, { cause: error });
  }

  const body = source.slice(match[0].length);

  // 空の frontmatter（`---\n---`）は許す。
  if (parsed == null) return { data: {}, body };

  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`frontmatter は key: value のマッピングにしてください: ${filePath}`);
  }

  return { data: parsed as Record<string, unknown>, body };
}
