import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const ROOT = fileURLToPath(new URL("../../../../.cache/font-lab", import.meta.url));
const PREFIX = "/font-lab/";

const TYPES: Record<string, string | undefined> = {
  ".woff2": "font/woff2",
  ".css": "text/css; charset=utf-8",
};

export function fontLabAsset(url: string): { file: string; type: string } | undefined {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(url, "http://localhost").pathname);
  } catch {
    return undefined;
  }

  if (!pathname.startsWith(PREFIX)) return undefined;

  const file = path.resolve(ROOT, pathname.slice(PREFIX.length));
  if (!file.startsWith(`${ROOT}${path.sep}`)) return undefined;

  const type = TYPES[path.extname(file)];
  return type ? { file, type } : undefined;
}

export function fontLab(): Plugin {
  return {
    name: "@saqula/font-lab",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const asset = fontLabAsset(request.url ?? "/");
        if (!asset) return next();

        const info = await stat(asset.file).catch(() => undefined);
        if (!info?.isFile()) return next();

        response.setHeader("Content-Type", asset.type);
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Content-Length", String(info.size));
        if (request.method === "HEAD") return response.end();

        createReadStream(asset.file).pipe(response);
      });
    },
  };
}
