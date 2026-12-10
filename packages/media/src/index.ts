import path from "node:path";
import { setMediaRoot as setRenderRoot } from "./render";
import { setMediaRoot as setStoreRoot } from "./store";

export {
  MEDIA_ROOT,
  detectImageType,
  detectImageTypeFromFile,
  ingestLocalImage,
  type ImageExtension,
  type ImageMime,
  type ImageType,
} from "./store";
export { syncMediaFiles } from "./export";
export {
  flushMediaMetadata,
  mediaProfile,
  resolveMedia,
  rewriteHtmlImages,
  type ImageRewrite,
  type ImageResolver,
  type ImageSourceSet,
  type ResolvedImage,
} from "./render";

export function configureMedia(options: { cacheDir?: string } = {}): void {
  const cacheDir = options.cacheDir ?? path.join(process.cwd(), ".cache", "media");
  setStoreRoot(cacheDir);
  setRenderRoot(cacheDir);
}
