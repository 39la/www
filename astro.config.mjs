// @ts-check
import { fileURLToPath } from "node:url";
import mdx from "@astrojs/mdx";
import { defineConfig } from "astro/config";
import { searchForWorkspaceRoot } from "vite";
import { contentSourceDirs, outDir, site } from "./src/lib/config.ts";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

// https://astro.build/config
export default defineConfig({
  site: site.url,
  outDir,

  // URL は `/foo/` 形式で揃える。
  build: {
    format: "directory",
    inlineStylesheets: "auto",
  },

  integrations: [mdx()],

  markdown: {
    shikiConfig: { theme: "css-variables" },
  },

  vite: {
    server: {
      fs: {
        allow: [searchForWorkspaceRoot(projectRoot), ...contentSourceDirs()],
      },
    },
  },
});
