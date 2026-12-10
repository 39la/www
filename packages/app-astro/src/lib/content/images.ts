import {
  createContentImageIndex as createIndex,
  createIgnoreRules,
} from "@saqula/app-core";
import { getContent, resolveContentPath } from "../site/config";

let pending: ReturnType<typeof createIndex> | undefined;

async function buildIndex() {
  const content = getContent();
  const rules = new Map<string, Awaited<ReturnType<typeof createIgnoreRules>>>();

  for (const source of content.sources) {
    rules.set(
      source.name,
      await createIgnoreRules(
        resolveContentPath(source.dir),
        source.ignoreFiles,
        source.ignore,
      ),
    );
  }

  return createIndex(
    content.sources,
    resolveContentPath,
    (source, relativePath) => rules.get(source.name)?.ignores(relativePath) ?? false,
  );
}

export function createContentImageIndex() {
  pending ??= buildIndex();
  return pending;
}
