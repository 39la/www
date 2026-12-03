/**
 * `/media/...` の実体と、ビルド時のコピー。
 *
 * 実体は `.cache/media`（内容の SHA-256 名）。dev は endpoint が返し、
 * ビルドでは参照されたファイルだけを `dist/media` に写す。
 * 画像の取り込みと圧縮は `scripts/localize-image.ts` と dev/build 時の変種生成で行う。
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { MEDIA_ROOT as ROOT } from "./cache";
import { typeFromExtension } from "./type";

export interface MediaFile {
  bytes: Uint8Array;
  mime: string;
}

/** dev の `/media/[...path]` が返す実体。 */
export async function readMedia(pathname: string): Promise<MediaFile | null> {
  const fileName = fileNameOf(pathname);
  if (!fileName) return null;

  try {
    const bytes = new Uint8Array(await readFile(path.join(ROOT, fileName)));
    return { bytes, mime: mimeOfExtension(fileName) };
  } catch {
    return null;
  }
}

/** ビルドの最後に、参照されたファイルだけを出力先へ写す。 */
export async function copyMediaTo(outDir: string, paths: Iterable<string>): Promise<number> {
  const target = path.join(outDir, "media");
  const unique = [...new Set(paths)];
  if (unique.length === 0) return 0;

  await mkdir(target, { recursive: true });

  let copied = 0;
  for (const pathname of unique) {
    const fileName = fileNameOf(pathname);
    if (!fileName) continue;

    try {
      const bytes = await readFile(path.join(ROOT, fileName));
      await writeFile(path.join(target, fileName), bytes);
      copied += 1;
    } catch {
      continue;
    }
  }

  return copied;
}

export function fileNameOf(pathname: string): string | null {
  const match =
    /^\/media\/([a-f0-9]{24}(?:-\d+q\d+)?)\.(png|jpg|gif|webp|avif|jxl|svg|bmp|ico)$/.exec(
      pathname,
    );
  return match ? `${match[1]}.${match[2]}` : null;
}

function mimeOfExtension(fileName: string): string {
  const extension = fileName.slice(fileName.lastIndexOf(".") + 1);
  return typeFromExtension(extension)?.mime ?? "application/octet-stream";
}
