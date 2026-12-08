import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      index: "src/index.ts",
      core: "src/core/index.ts",
    },
    format: ["esm"],
    dts: true,
    sourcemap: true,
  },
});
