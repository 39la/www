import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface ContentSource {
  name: string;
  dir: string;
  formats?: string[];
  include?: string[];
  ignoreFiles?: string[];
}

type Source = ContentSource;

const config = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../site.config.json", import.meta.url)), "utf8"),
) as {
  content: { sources: Source[] };
};

function resolveDir(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return path.join(homedir(), value.slice(2));
  return path.isAbsolute(value) ? value : path.resolve(value);
}

export function contentSourceDirs(): string[] {
  return config.content.sources.map((source) => resolveDir(source.dir));
}

export function getContent() {
  return {
    sources: config.content.sources.map((source) => ({
      ...source,
      dir: resolveDir(source.dir),
    })),
  };
}

export function resolveContentPath(value: string): string {
  return resolveDir(value);
}
