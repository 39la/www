import path from "node:path";
import {
  syncMediaFiles as syncMediaFilesWithRoot,
  type MediaSyncResult,
  type SyncMediaOptions,
} from "./export";
import { createMediaStore, type ImageExtension, type ImageMime, type ImageType } from "./store";
import {
  createMediaRenderer,
  type ImageResolver,
  type ImageRewrite,
  type ImageSourceSet,
  type MediaProfile,
  type ResolvedImage,
} from "./render";

export { detectImageType, detectImageTypeFromFile } from "./store";
export { isManagedMediaFile } from "./export";
export type {
  ImageExtension,
  ImageMime,
  ImageResolver,
  ImageRewrite,
  ImageSourceSet,
  ImageType,
  MediaProfile,
  MediaSyncResult,
  ResolvedImage,
  SyncMediaOptions,
};

export interface MediaOptions {
  cacheDir?: string;
}

export interface SyncOptions {
  prune?: boolean;
}

export interface Media {
  readonly root: string;
  ingestLocalImage(filePath: string, type: ImageType): string | null;
  resolveMedia(pathname: string | null, remoteSource?: string): Promise<ResolvedImage | null>;
  rewriteHtmlImages(html: string, resolve: ImageResolver): Promise<ImageRewrite>;
  flushMetadata(): Promise<void>;
  profile(): MediaProfile;
  syncMediaFiles(
    targetDir: string,
    pathnames: Iterable<string>,
    options?: SyncOptions,
  ): Promise<MediaSyncResult>;
}

export function createMedia(options: MediaOptions = {}): Media {
  const cacheDir = path.resolve(options.cacheDir ?? path.join(process.cwd(), ".cache", "media"));
  const store = createMediaStore(cacheDir);
  const renderer = createMediaRenderer({ cacheDir });

  return {
    root: store.root,
    ingestLocalImage: (filePath, type) => store.ingestLocalImage(filePath, type),
    resolveMedia: (pathname, remoteSource) => renderer.resolveMedia(pathname, remoteSource),
    rewriteHtmlImages: (html, resolve) => renderer.rewriteHtmlImages(html, resolve),
    flushMetadata: () => renderer.flushMetadata(),
    profile: () => renderer.profile(),
    syncMediaFiles(targetDir, pathnames, syncOptions = {}) {
      const options: SyncMediaOptions = { sourceRoot: store.root, ...syncOptions };
      return syncMediaFilesWithRoot(targetDir, pathnames, options);
    },
  };
}
