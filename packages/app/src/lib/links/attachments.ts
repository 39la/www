import path from "node:path";
import { fileURLToPath } from "node:url";
import { globSync } from "tinyglobby";
import { getContent, resolveContentPath } from "../site/config";
import { createIgnoreMatcher } from "./content-ignore";

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|avif|jxl|svg|bmp|ico)$/i;
const IMAGE_GLOB = "**/*.{png,jpg,jpeg,gif,webp,avif,jxl,svg,bmp,ico}";

interface Attachment {
  absolutePath: string;
  directory: string;
  relativePath: string;
}

export interface AttachmentIndex {
  resolve(target: string, fileURL?: URL): string | undefined;
}

export function createAttachmentIndex(): AttachmentIndex {
  const byBase = new Map<string, Attachment[]>();
  const byPath = new Map<string, Attachment[]>();
  const seen = new Set<string>();

  for (const source of getContent().sources) {
    const directory = resolveContentPath(source.dir);

    let files: string[];
    try {
      files = globSync(IMAGE_GLOB, {
        cwd: directory,
        absolute: true,
        onlyFiles: true,
        dot: true,
        followSymbolicLinks: false,
        caseSensitiveMatch: false,
      });
    } catch {
      continue;
    }

    const ignores = createIgnoreMatcher(directory, source);

    for (const file of files) {
      const absolutePath = path.resolve(file);
      if (seen.has(absolutePath)) continue;

      const relativePath = path.relative(directory, absolutePath).split(path.sep).join("/");
      if (ignores.ignores(relativePath)) continue;

      seen.add(absolutePath);

      const attachment: Attachment = {
        absolutePath,
        directory: path.dirname(absolutePath),
        relativePath,
      };

      const basename = path.posix.basename(relativePath).normalize("NFC").toLowerCase();
      add(byBase, basename, attachment);
      add(byBase, basename.replace(IMAGE_EXTENSION, ""), attachment);
      add(byPath, normalize(relativePath.replace(IMAGE_EXTENSION, "")), attachment);
    }
  }

  return {
    resolve(target, fileURL) {
      const normalized = normalize(target);
      if (!normalized) return undefined;

      const exact = byPath.get(normalized);
      const candidates = exact ?? byBase.get(path.posix.basename(normalized));
      if (!candidates || candidates.length === 0) return undefined;
      if (candidates.length === 1) return candidates[0]!.absolutePath;

      if (!fileURL) return undefined;

      const directory = path.dirname(fileURLToPath(fileURL));
      const ranked = candidates
        .map((candidate) => ({ candidate, distance: distanceOf(directory, candidate.directory) }))
        .sort((a, b) => a.distance - b.distance);

      const [first, second] = ranked;
      if (!first) return undefined;
      if (second && second.distance === first.distance) return undefined;

      return first.candidate.absolutePath;
    },
  };
}

function add(map: Map<string, Attachment[]>, key: string, attachment: Attachment): void {
  const list = map.get(key);
  if (list) list.push(attachment);
  else map.set(key, [attachment]);
}

function normalize(value: string): string {
  const decoded = safeDecode(value.trim().replace(/^\.\//, ""));
  return decoded.normalize("NFC").toLowerCase();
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
