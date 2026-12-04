import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { APIRoute, AstroIntegration } from "astro";
import { writeFileAtomic } from "../cache";
import { htmlResponse } from "../html-response";
import { respond } from "../http/response";
import { mapLimit, rewriteHtmlImages } from "./render";
import { copyMediaTo, ingestContentMedia, isRecord, readMedia } from "./store";

/**
 * `/media/...` の配信と、生成済み HTML の書き換え。
 *
 * dev は HTML 応答を書き換え、`/media/[...path]` でキャッシュを配る。
 * build は出力後の HTML を書き換え、使われた画像だけを `dist/media` に写す。
 * リモート画像の取り込みは手動（`bun scripts/localize-image.ts <url>`）。
 */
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
  /** 参照された `/media/...`（元画像と変種）。 */
  files: number;
  copied: number;
}

/**
 * ビルド済みの HTML を走査し、`/media/...` の画像へ変種と属性を足す。
 *
 * `astro:build:done` から呼ぶ。Astro のレンダラには手を入れず、
 * Markdown / Cosense / リンクカード / 404 を含むすべての HTML が同じ処理を通る。
 */
const REWRITE_CACHE = path.join(process.cwd(), ".cache", "html");

interface RewriteCacheEntry {
  html: string;
  used: string[];
}

function isRewriteCacheEntry(value: unknown): value is RewriteCacheEntry {
  return (
    isRecord(value) &&
    typeof value.html === "string" &&
    Array.isArray(value.used) &&
    value.used.every((item) => typeof item === "string")
  );
}

export async function localizeBuiltHtml(root: string): Promise<BuildMediaResult> {
  const files = await htmlFiles(root);
  const used = new Set<string>();

  await mapLimit(files, 8, async (file) => {
    const html = await readFile(file, "utf8");
    if (!/<img\b/i.test(html)) return;

    const hash = createHash("sha256").update(html).digest("hex").slice(0, 32);
    const cached = path.join(REWRITE_CACHE, `${hash}.json`);
    let entry: RewriteCacheEntry | undefined;

    try {
      const parsed: unknown = JSON.parse(await readFile(cached, "utf8"));
      if (isRewriteCacheEntry(parsed)) entry = parsed;
    } catch {}

    if (!entry) {
      const rewritten = await rewriteHtmlImages(html);
      entry = { html: rewritten.html, used: [...rewritten.used] };
      await writeFileAtomic(cached, JSON.stringify(entry));
    }

    for (const pathname of entry.used) used.add(pathname);
    await writeFile(file, entry.html);
  });

  const copied = await copyMediaTo(root, used);

  return { pages: files.length, files: used.size, copied };
}

async function htmlFiles(root: string): Promise<string[]> {
  const names = await readdir(root, { recursive: true });
  return names.filter((name) => name.endsWith(".html")).map((name) => path.join(root, name));
}

/** dev の injectRoute 専用。ビルドでは読み込まれない。 */
export const prerender = false;

/**
 * dev 専用。ビルドでは使われた画像が `dist/media` に静的ファイルとして
 * 置かれるので、この route は本番には存在しない。
 *
 * ここが返すものは「サイトが所有する公開画像」なので、CORP は cross-origin。
 * 他サイトやフィードからの参照を妨げない。
 */
export const GET: APIRoute = async ({ params }) => {
  const path = params.path;
  if (!path) return notFound();

  ingestContentMedia(path);
  const media = await readMedia(`/media/${path}`);
  if (!media) return notFound();

  const headers: Record<string, string> = {
    "Content-Type": media.mime,
    "Cache-Control": "public, max-age=31536000, immutable",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff",
  };

  // SVG は直接開かれたときにスクリプトを持ち込める。画像としての表示に
  // 必要な範囲だけ許可する。
  if (media.mime === "image/svg+xml") {
    headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";
  }

  return respond(media.bytes, { headers });
};

function notFound(): Response {
  return respond("Not Found", {
    status: 404,
    headers: { "Cross-Origin-Resource-Policy": "cross-origin" },
  });
}

/**
 * dev の HTML 応答を通りがけに書き換える。
 *
 * 本番は `astro:build:done` が同じ処理を dist の HTML に対して行う。
 * レンダラごとに画像の処理を足すのではなく、出力された `<img>` を
 * 一箇所で見るための dev 側の入口。
 */
export const onRequest = htmlResponse(async (html) => (await rewriteHtmlImages(html)).html);
