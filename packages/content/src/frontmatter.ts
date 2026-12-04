import { parse as parseYaml } from "yaml";

const FRONTMATTER_RE = /^\uFEFF?---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n+|$)/;

export interface Frontmatter {
  data: Record<string, unknown>;
  body: string;
  header: string;
}

export function splitFrontmatter(source: string, filePath: string): Frontmatter {
  const match = FRONTMATTER_RE.exec(source);
  if (!match) return { data: {}, body: source, header: "" };

  let parsed: unknown;
  try {
    parsed = parseYaml(match[1] ?? "");
  } catch (error) {
    throw new Error(`frontmatter の YAML を読めません: ${filePath}`, { cause: error });
  }

  const body = source.slice(match[0].length);
  const header = match[0];

  if (parsed == null) return { data: {}, body, header };

  if (!isRecord(parsed)) {
    throw new Error(`frontmatter は key: value のマッピングにしてください: ${filePath}`);
  }

  return { data: parsed, body, header };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
