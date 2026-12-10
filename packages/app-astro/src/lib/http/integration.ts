import { writeFile } from "node:fs/promises";
import type { AstroIntegration } from "astro";
import { renderHeadersFile } from "@saqula/app-core";

export function staticHeaders(): AstroIntegration {
  return {
    name: "static-headers",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        await writeFile(new URL("./_headers", dir), renderHeadersFile());
        logger.info("_headers を生成しました");
      },
    },
  };
}
