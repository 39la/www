import { createContentImageIndex } from "./lib/content/images";
import { getContent } from "./content-config";

let pending: ReturnType<typeof createContentImageIndex> | undefined;

export function getContentImages() {
  pending ??= createContentImageIndex(getContent().sources);
  return pending;
}
