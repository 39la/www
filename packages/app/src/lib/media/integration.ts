import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { localizeBuiltHtml } from "./build";

/**
 * リモート画像のローカル化。
 *
 * dev では HTML 応答を書き換え、`/media/[...path]` でキャッシュを配る。
 * build では出力後の HTML を書き換え、使われた画像だけを `dist/media` に写す。
 *
 * どちらのモードでも、CORP で拒否しているホストの画像・HTTP の画像・
 * 取得できなくなった画像だけが対象。読めるホストはホットリンクのまま。
 */
export function media(): AstroIntegration {
  return {
    name: "@saqula/media",
    hooks: {
      "astro:config:setup": ({ command, addMiddleware, injectRoute }) => {
        if (command !== "dev") return;

        addMiddleware({
          order: "pre",
          entrypoint: new URL("./middleware.ts", import.meta.url),
        });

        injectRoute({
          pattern: "/media/[...path]",
          entrypoint: new URL("./endpoint.ts", import.meta.url),
        });
      },

      "astro:build:done": async ({ dir, logger }) => {
        const result = await localizeBuiltHtml(fileURLToPath(dir));
        logger.info(
          `media: ${result.pages} HTML / ${result.images} 枚をローカル化（${result.copied} ファイル）`,
        );
      },
    },
  };
}
