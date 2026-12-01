import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      index: "src/index.ts",
      fragments: "src/fragments.ts",
      markdown: "src/markdown.ts",
      satteri: "src/satteri.ts",
      zod: "src/zod.ts",
    },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    deps: {
      neverBundle: ["ignore", "astro"],
    },
  },
});
