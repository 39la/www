import type { Image } from "mdast";
import type { DialectContext } from "./context";
import type { LocalImagesOptions } from "../types";

const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i;

export function transformLocalImage(
  node: Image,
  context: DialectContext,
  options: LocalImagesOptions,
  fileURL?: URL,
): void {
  if (!node.url || ABSOLUTE.test(node.url)) return;

  const resolved = options.resolve(node.url, fileURL);
  if (resolved) context.setUrl(node, resolved);
}
