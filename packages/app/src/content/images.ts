import { createContentImageIndex } from "@saqula/app-core/content/images";
import { getContent, resolveContentPath } from "./config";

let pending: ReturnType<typeof createContentImageIndex> | undefined;

export function getContentImages() {
  pending ??= createContentImageIndex(getContent().sources, resolveContentPath);
  return pending;
}
