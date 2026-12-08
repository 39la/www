import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface OgRequest {
  title: string;
  description?: string;
  siteName: string;
}

export type OgRenderer = (request: OgRequest) => Promise<Uint8Array>;

export interface OgOptions {
  renderer: OgRenderer;
  cacheDir?: string;
  cacheKey?: string | (() => string);
  extension?: string;
}

export function createOg(options: OgOptions) {
  const cacheDir = options.cacheDir ?? path.join(process.cwd(), ".cache", "og");
  const extension = options.extension ?? "webp";
  const extraKey = () =>
    typeof options.cacheKey === "function" ? options.cacheKey() : (options.cacheKey ?? "");

  return async function renderOg(request: OgRequest): Promise<Uint8Array> {
    const key = createHash("sha1")
      .update(`${request.title}\n${request.description ?? ""}\n${request.siteName}\n${extraKey()}`)
      .digest("hex")
      .slice(0, 16);
    const file = path.join(cacheDir, `${key}.${extension}`);

    if (existsSync(file)) return new Uint8Array(await readFile(file));

    const bytes = await options.renderer(request);
    await mkdir(cacheDir, { recursive: true });
    await writeFile(file, bytes);
    return new Uint8Array(bytes);
  };
}
