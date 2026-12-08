import { defineConfig } from "vite-plus";
export default defineConfig({
  pack: {
    entry: { index: "src/index.ts", plugin: "src/plugin.ts" },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    deps: { neverBundle: ["@cosense-toolbox/parser", "parse5", "satteri"] },
  },
});
