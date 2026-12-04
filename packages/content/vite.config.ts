import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      index: "src/index.ts",
      catalog: "src/catalog.ts",
      dates: "src/dates.ts",
      "describe-page": "src/describe-page.ts",
      formats: "src/formats.ts",
      fragments: "src/fragments.ts",
      frontmatter: "src/frontmatter.ts",
      ignore: "src/ignore.ts",
      key: "src/key.ts",
      links: "src/links.ts",
      markdown: "src/markdown.ts",
      naming: "src/naming.ts",
      satteri: "src/satteri.ts",
      slug: "src/slug.ts",
      summary: "src/summary.ts",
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
