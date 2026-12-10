import path from "node:path";
import { fileURLToPath } from "node:url";
import { globSync } from "tinyglobby";
import { normalizeKey } from "@saqula/content";
import { detectImageTypeFromFile, ingestLocalImage, type ImageType } from "@saqula/media";
import type { ContentSource } from "./types";

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|avif|jxl|svg|bmp|ico)$/i;
const IMAGE_GLOB = "**/*.{png,jpg,jpeg,gif,webp,avif,jxl,svg,bmp,ico}";
const RELATIVE = /^[^/\s][^:]*$/;

interface ContentImage {
  absolutePath: string;
  directory: string;
  relativePath: string;
  type: ImageType;
}

interface ImageFile {
  absolutePath: string;
  relativePath: string;
}

interface ContentImageIndex {
  resolveAttachment(target: string, fileURL?: URL): string | undefined;
  resolveLocal(url: string, fileURL: URL | undefined): string | undefined;
}

export async function createContentImageIndex(
  sources: readonly ContentSource[],
  resolveDir: (value: string) => string,
  isIgnored: (source: ContentSource, relativePath: string) => boolean,
): Promise<ContentImageIndex> {
  const byBase = new Map<string, ContentImage[]>();
  const byPath = new Map<string, ContentImage[]>();
  const byAbsolute = new Map<string, ContentImage[]>();

  const candidates = new Map<string, ImageFile>();

  for (const source of sources) {
    for (const file of collectImages(source, resolveDir, isIgnored)) {
      candidates.set(file.absolutePath, file);
    }
  }

  const types = new Map<string, ImageType>();
  const queue = [...candidates.values()];

  for (let index = 0; index < queue.length; index += 32) {
    await Promise.all(
      queue.slice(index, index + 32).map(async (file) => {
        const type = await detectImageTypeFromFile(file.absolutePath);
        if (type) types.set(file.absolutePath, type);
      }),
    );
  }

  for (const file of queue) {
    const type = types.get(file.absolutePath);
    if (!type) continue;

    const image: ContentImage = {
      absolutePath: file.absolutePath,
      directory: path.dirname(file.absolutePath),
      relativePath: file.relativePath,
      type,
    };
    add(byAbsolute, absoluteKey(file.absolutePath), image);
    const basename = normalizeKey(path.posix.basename(file.relativePath));
    add(byBase, basename, image);
    add(byBase, basename.replace(IMAGE_EXTENSION, ""), image);
    add(byPath, normalize(file.relativePath.replace(IMAGE_EXTENSION, "")), image);
  }

  return {
    resolveAttachment(target, fileURL) {
      const normalized = normalize(target);
      if (!normalized) return undefined;

      const candidates = byPath.get(normalized) ?? byBase.get(path.posix.basename(normalized));
      return localize(nearest(candidates, fileURL));
    },
    resolveLocal(url, fileURL) {
      if (!fileURL) return undefined;

      const trimmed = url.replace(/[?#].*$/, "");
      if (!RELATIVE.test(trimmed)) return undefined;

      const absolutePath = path.resolve(path.dirname(fileURLToPath(fileURL)), safeDecode(trimmed));
      const matches = byAbsolute.get(absoluteKey(absolutePath));
      return matches?.length === 1 ? localize(matches[0]) : undefined;
    },
  };
}

function collectImages(
  source: ContentSource,
  resolveDir: (value: string) => string,
  isIgnored: (source: ContentSource, relativePath: string) => boolean,
): ImageFile[] {
  const directory = resolveDir(source.dir);

  let paths: string[];
  try {
    paths = globSync(IMAGE_GLOB, {
      cwd: directory,
      absolute: true,
      onlyFiles: true,
      dot: true,
      followSymbolicLinks: false,
      caseSensitiveMatch: false,
    });
  } catch {
    return [];
  }

  const files: ImageFile[] = [];

  for (const file of paths) {
    const absolutePath = path.resolve(file);
    const relativePath = path.relative(directory, absolutePath).split(path.sep).join("/");
    if (isIgnored(source, relativePath)) continue;
    files.push({ absolutePath, relativePath });
  }

  return files;
}

function nearest(candidates: readonly ContentImage[] | undefined, fileURL: URL | undefined) {
  if (!candidates || candidates.length === 0) return undefined;
  if (candidates.length === 1) return candidates[0];
  if (!fileURL) return undefined;

  const directory = path.dirname(fileURLToPath(fileURL));
  const ranked = candidates
    .map((candidate) => ({ candidate, distance: distanceOf(directory, candidate.directory) }))
    .sort((a, b) => a.distance - b.distance);

  const [first, second] = ranked;
  if (!first) return undefined;
  if (second && second.distance === first.distance) return undefined;
  return first.candidate;
}

function localize(image: ContentImage | undefined): string | undefined {
  if (!image) return undefined;
  return ingestLocalImage(image.absolutePath, image.type) ?? undefined;
}

function add<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function absoluteKey(file: string): string {
  return normalizeKey(file);
}

function normalize(value: string): string {
  return normalizeKey(safeDecode(value.trim().replace(/^\.\//, "")));
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function distanceOf(from: string, to: string): number {
  const relative = path.relative(from, to);
  return relative === "" ? 0 : relative.split(path.sep).length;
}
