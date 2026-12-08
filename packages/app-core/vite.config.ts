import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      site: "src/site.ts",
      "content/types": "src/content/types.ts",
      "content/loader": "src/content/loader.ts",
      "content/images": "src/content/images.ts",
      "content/media": "src/content/media.ts",
      "content/related": "src/content/related.ts",
      "links/embeds/index": "src/links/embeds/index.ts",
      "links/extract": "src/links/extract.ts",
      "links/fetch": "src/links/fetch.ts",
      "links/graph": "src/links/graph.ts",
      "links/json": "src/links/json.ts",
      "links/render": "src/links/render.ts",
      "links/service": "src/links/service.ts",
      "links/url": "src/links/url.ts",
      "media/render": "src/media/render.ts",
      "media/store": "src/media/store.ts",
      "output/index": "src/output/index.ts",
      "output/jsonld": "src/output/jsonld.ts",
      "output/headers": "src/output/headers.ts",
      "shared/cache": "src/shared/cache.ts",
      "shared/shuffle": "src/shared/shuffle.ts",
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
