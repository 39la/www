import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createContentImageIndex } from "@saqula/app-core";
import { createLocalizeImage } from "@saqula/app-core";

interface ContentSource {
  name: string;
  dir: string;
  formats?: string[];
  include?: string[];
  ignoreFiles?: string[];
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

export function getContentImages() {
  pending ??= createContentImageIndex(getContent().sources, resolveContentPath);
  return pending;
}

export const localizeImage = createLocalizeImage(contentSourceDirs);
