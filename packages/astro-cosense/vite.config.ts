import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      index: "src/index.ts",
      render: "src/render.ts",
      fragments: "src/fragments.ts",
    },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    deps: {
      neverBundle: ["@cosense-toolbox/parser", "@saqula/astro-visibility"],
    },
  },
});
