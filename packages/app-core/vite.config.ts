import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      index: "src/index.ts",
    },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    deps: {
      neverBundle: [
        "@cosense-toolbox/parser",
        "@saqula/content",
        "feed",
        "file-type",
        "parse5",
        "satteri",
        "sharp",
        "tinyglobby",
      ],
    },
  },
});
