import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "www",
    compatibilityDate: "2026-12-02",
    workersDev: false,
    previewUrls: true,
    assets: {
      notFoundHandling: "404-page",
    },
  },
});
