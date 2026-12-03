import path from "node:path";
import { fileURLToPath } from "node:url";
import { getContent, resolveContentPath, type ContentSource } from "../site/config";
import { ingestLocalImage } from "../media/local";
import { createIgnoreMatcher } from "./content-ignore";

const RELATIVE = /^[^/\s][^:]*$/i;
const matchers = new Map<string, ReturnType<typeof createIgnoreMatcher>>();

export function resolveContentImage(url: string, fileURL: URL | undefined): string | undefined {
  if (!fileURL) return undefined;
  if (!RELATIVE.test(url)) return undefined;

  const trimmed = url.replace(/[?#].*$/, "");
  if (!trimmed || /^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("//"))
    return undefined;

  const decoded = safeDecode(trimmed);
  const absolutePath = path.resolve(path.dirname(fileURLToPath(fileURL)), decoded);
  const source = sourceOf(absolutePath);
  if (!source) return undefined;

  const relativePath = path.relative(resolveContentPath(source.dir), absolutePath);
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) return undefined;
  if (matcherFor(source).ignores(relativePath.split(path.sep).join("/"))) return undefined;

  return ingestLocalImage(absolutePath) ?? undefined;
}

function sourceOf(file: string): ContentSource | undefined {
  for (const source of getContent().sources) {
    const directory = resolveContentPath(source.dir);
    const relative = path.relative(directory, file);
    if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) continue;
    return source;
  }

  return undefined;
}

function matcherFor(source: ContentSource): ReturnType<typeof createIgnoreMatcher> {
  const key = `${source.name}:${source.dir}`;
  const cached = matchers.get(key);
  if (cached) return cached;

  const matcher = createIgnoreMatcher(resolveContentPath(source.dir), source);
  matchers.set(key, matcher);
  return matcher;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
