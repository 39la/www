import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMedia } from "@saqula/media";
import { createContentImageIndex, createIgnoreRules } from "@saqula/app-core";
import { createLocalizeImage } from "@saqula/app-core";

interface ContentSource {
  name: string;
  dir: string;
  formats?: string[];
  include?: string[];
  ignoreFiles?: string[];
  ignore?: string[];
}

const config = JSON.parse(
  readFileSync(fileURLToPath(new URL("../site.config.json", import.meta.url)), "utf8"),
) as {
  content: { sources: ContentSource[] };
};

function resolveDir(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return path.join(homedir(), value.slice(2));
  return path.isAbsolute(value) ? value : path.resolve(value);
}

export const media = createMedia({ cacheDir: path.resolve(".cache/media") });

function contentSourceDirs(): string[] {
  return config.content.sources.map((source) => resolveDir(source.dir));
}

function getContent() {
  return {
    sources: config.content.sources.map((source) => ({
      ...source,
      dir: resolveDir(source.dir),
    })),
  };
}

function resolveContentPath(value: string): string {
  return resolveDir(value);
}

let pending: ReturnType<typeof createContentImageIndex> | undefined;

async function buildContentImageIndex() {
  const content = getContent();
  const rules = new Map<string, Awaited<ReturnType<typeof createIgnoreRules>>>();
  for (const source of content.sources) {
    rules.set(
      source.name,
      await createIgnoreRules(resolveContentPath(source.dir), source.ignoreFiles, source.ignore),
    );
  }
  return createContentImageIndex(
    content.sources,
    resolveContentPath,
    (source, relativePath) => rules.get(source.name)?.ignores(relativePath) ?? false,
    media,
  );
}

export function getContentImages() {
  pending ??= buildContentImageIndex();
  return pending;
}

export const localizeImage = createLocalizeImage(contentSourceDirs, media);
