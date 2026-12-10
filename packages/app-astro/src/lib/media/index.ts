import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { APIRoute, AstroIntegration } from "astro";
import { createLocalizeImage } from "@saqula/app-core";
import { MEDIA_ROOT, rewriteHtmlImages } from "@saqula/media";
import { htmlResponse } from "../html-response";
import { respond } from "../http/response";
import { contentSourceDirs } from "../site/config";

const localize = createLocalizeImage(contentSourceDirs);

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
          entrypoint: new URL("./index.ts", import.meta.url),
        });

        injectRoute({
          pattern: "/media/[...path]",
          entrypoint: new URL("./index.ts", import.meta.url),
        });
      },

      "astro:build:done": async ({ dir, logger }) => {
        const result = await localizeBuiltHtml(fileURLToPath(dir));
        logger.info(
          `media: ${result.pages} HTML / ${result.copied} ファイル（参照 ${result.files}）`,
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

export async function localizeBuiltHtml(root: string): Promise<BuildMediaResult> {
  const files = await htmlFiles(root);
  const used = new Set<string>();

  for (let index = 0; index < files.length; index += 8) {
    await Promise.all(
      files.slice(index, index + 8).map(async (file) => {
        const html = await readFile(file, "utf8");
        const rewritten = await rewriteHtmlImages(html, localize);

        for (const pathname of rewritten.used) used.add(pathname);
        if (rewritten.html !== html) await writeFile(file, rewritten.html);
      }),
    );
  }

  const copied = await copyUsed(root, used);
  return { pages: files.length, files: used.size, copied };
}

async function copyUsed(root: string, used: Set<string>): Promise<number> {
  if (!existsSync(MEDIA_ROOT)) return 0;

  const target = path.join(root, "media");
  await mkdir(target, { recursive: true });

  const names = new Set([...used].map((pathname) => path.basename(pathname)));
  let copied = 0;

  for (const name of await readdir(MEDIA_ROOT)) {
    if (!names.has(name)) continue;
    await cp(path.join(MEDIA_ROOT, name), path.join(target, name));
    copied += 1;
  }

  for (const name of await readdir(target)) {
    if (!names.has(name)) await rm(path.join(target, name), { force: true });
  }

  return copied;
}

async function htmlFiles(root: string): Promise<string[]> {
  const names = await readdir(root, { recursive: true });
  return names.filter((name) => name.endsWith(".html")).map((name) => path.join(root, name));
}

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const name = params.path;
  if (!name) return notFound();

  const file = path.resolve(MEDIA_ROOT, name);
  if (!file.startsWith(MEDIA_ROOT + path.sep) || !existsSync(file)) return notFound();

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

export const onRequest = htmlResponse(async (html) => (await rewriteHtmlImages(html, localize)).html);
