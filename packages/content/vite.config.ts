import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      index: "src/index.ts",
      fragments: "src/fragments.ts",
      markdown: "src/markdown.ts",
      satteri: "src/satteri.ts",
      "cosense/index": "src/cosense/index.ts",
      "cosense/fragments": "src/cosense/fragments.ts",
    },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    deps: {
      neverBundle: ["@cosense-toolbox/parser", "ignore", "satteri"],
    },
  },
});
