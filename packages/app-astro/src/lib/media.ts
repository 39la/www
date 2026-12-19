import { readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { APIRoute, AstroIntegration, MiddlewareHandler } from "astro";
import { createLocalizeImage } from "@saqula/app-core";
import { respond } from "./http";
import { contentSourceDirs } from "./config";
import { mediaStore } from "./media-store";

const localize = createLocalizeImage(contentSourceDirs, mediaStore);

const MEDIA_MIME: Record<string, string> = {
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  jxl: "image/jxl",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
};

export function media(): AstroIntegration {
  return {
    name: "@saqula/media",
    hooks: {
      "astro:config:setup": ({ command, addMiddleware, injectRoute }) => {
        if (command !== "dev") return;

        addMiddleware({
          order: "pre",
          entrypoint: new URL("./media.ts", import.meta.url),
        });

        injectRoute({
          pattern: "/media/[...path]",
          entrypoint: new URL("./media.ts", import.meta.url),
        });
      },

      "astro:build:done": async ({ dir, logger }) => {
        const started = performance.now();
        const result = await localizeBuiltHtml(fileURLToPath(dir));
        logger.info(
          `media: ${result.pages} HTML / ${result.copied} ファイル（参照 ${result.files}） ${Math.round(performance.now() - started)}ms`,
        );
      },
    },
  };
}

export interface BuildMediaResult {
  pages: number;
  files: number;
  copied: number;
}

export async function localizeBuiltHtml(root: string, concurrency = 8): Promise<BuildMediaResult> {
  const files = await htmlFiles(root);
  const used = new Set<string>();

  for (let index = 0; index < files.length; index += concurrency) {
    await Promise.all(
      files.slice(index, index + concurrency).map(async (file) => {
        const html = await readFile(file, "utf8");
        const rewritten = await mediaStore.rewriteHtmlImages(html, localize);

        for (const pathname of rewritten.used) used.add(pathname);
        if (rewritten.html !== html) await writeFile(file, rewritten.html);
      }),
    );
  }

  const synced = await mediaStore.syncMediaFiles(path.join(root, "media"), used, { prune: true });
  return { pages: files.length, files: used.size, copied: synced.copied };
}

async function htmlFiles(root: string): Promise<string[]> {
  const names = await readdir(root, { recursive: true });
  return names.filter((name) => name.endsWith(".html")).map((name) => path.join(root, name));
}

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const name = params.path;
  if (!name) return notFound();

  const root = mediaStore.root;
  const file = path.resolve(root, name);
  if (!file.startsWith(root + path.sep) || !existsSync(file)) return notFound();

  const mime = MEDIA_MIME[path.extname(file).slice(1).toLowerCase()];
  if (!mime) return notFound();

  const headers: Record<string, string> = {
    "Content-Type": mime,
    "Cache-Control": "public, max-age=31536000, immutable",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff",
  };

  if (mime === "image/svg+xml") {
    headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";
  }

  return respond(await readFile(file), { headers });
};

function notFound(): Response {
  return respond("Not Found", {
    status: 404,
    headers: { "Cross-Origin-Resource-Policy": "cross-origin" },
  });
}

function htmlResponse(transform: (html: string) => string | Promise<string>): MiddlewareHandler {
  return async (_context, next) => {
    const response = await next();
    const contentType = response.headers.get("content-type") ?? "";

    if (!contentType.includes("text/html") || !response.body) return response;

    const html = await transform(await response.text());

    const headers = new Headers(response.headers);
    headers.delete("content-length");

    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}

export const onRequest = htmlResponse(
  async (html) => (await mediaStore.rewriteHtmlImages(html, localize)).html,
);
