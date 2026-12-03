import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ignore, { type Ignore } from "ignore";
import type { ContentSource } from "../site/config";

/** source の `.contentignore` と直接指定の ignore をまとめる。 */
export function createIgnoreMatcher(directory: string, source: ContentSource): Ignore {
  const matcher = ignore();
  const files = source.ignoreFiles?.length ? source.ignoreFiles : [".contentignore"];

  for (const name of files) {
    const file = path.join(directory, name);
    if (!existsSync(file)) continue;
    matcher.add(readFileSync(file, "utf8"));
  }

  if (source.ignore?.length) matcher.add(source.ignore);

  return matcher;
}
