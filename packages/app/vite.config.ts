import { createReadStream, existsSync } from "node:fs";
import path from "node:path";
import { rotateOutDir } from "./src/dist";
import { oxContentCustomHost } from "@ox-content/vite-plugin";
import { defineConfig, type Plugin } from "vite";

const MEDIA_MIME: Record<string, string> = {
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  jxl: "image/jxl",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
};

const mediaServe: Plugin = {
  name: "media-serve",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const url = request.url ?? "";
      if (!url.startsWith("/media/")) return next();

      const name = decodeURIComponent(url.slice("/media/".length).split("?")[0] ?? "");
      const root = path.resolve(".cache/media");
      const file = path.resolve(root, name);
      if (!file.startsWith(root + path.sep) || !existsSync(file)) return next();

      response.setHeader(
        "content-type",
        MEDIA_MIME[path.extname(file).slice(1).toLowerCase()] ?? "application/octet-stream",
      );
      createReadStream(file).pipe(response);
    });
  },
};

const oxContent = {
  srcDir: ".",
  outDir: "dist",
  highlight: true,
  mdx: true,
  containers: true,
  cjkEmphasis: true,
  budoux: true,
  wikiLinks: { baseUrl: "" },
  blog: false,
  feeds: false,
  siteMaps: false,
  ogImage: false,
  search: false,
  docs: false as const,
};

export default defineConfig(({ command }) => {
  if (command === "build") rotateOutDir("dist");

  return {
    appType: "mpa",
    plugins: [
      mediaServe,
      oxContentCustomHost({
        host: "./src/host.ts",
        oxContent,
        build: { transformHtml: false },
        dev: {
          routeDependencies: [{ path: "site.config.json", kind: "file" }],
        },
      }),
    ],
    build: {
      outDir: "dist",
      manifest: true,
      rollupOptions: { input: "src/client.ts" },
    },
    server: {
      fs: { strict: false },
    },
  };
});
