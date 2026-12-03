import type { Image } from "mdast";
import type { MdastVisitorContext } from "satteri";
import type { LocalImagesOptions } from "../types";

const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i;

export function transformLocalImage(
  node: Image,
  context: MdastVisitorContext,
  options: LocalImagesOptions,
  fileURL?: URL,
): void {
  if (!node.url || ABSOLUTE.test(node.url)) return;

  const resolved = options.resolve(node.url, fileURL);
  if (resolved) context.setField(node, "url", resolved);
}
