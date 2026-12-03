import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { localizeBuiltHtml } from "./build";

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
          `media: ${result.pages} HTML / ${result.copied} ファイル（参照 ${result.files}）`,
        );
      },
    },
  };
}
