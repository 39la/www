import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      index: "src/index.ts",
      formats: "src/formats.ts",
      frontmatter: "src/frontmatter.ts",
      key: "src/key.ts",
      links: "src/links.ts",
      slug: "src/slug.ts",
    },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    deps: {
      neverBundle: ["@cosense-toolbox/parser", "ignore", "satteri"],
    },
  },
});
