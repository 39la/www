// @ts-check
import { fileURLToPath } from "node:url";
import mdx from "@astrojs/mdx";
import { defineConfig } from "astro/config";
import { searchForWorkspaceRoot } from "vite";
import { contentSourceDirs, getContent, getOutDir, getSite } from "./src/lib/config.ts";
import { clientScripts } from "./src/lib/client.ts";
import { media } from "./src/lib/media.ts";
import { staticHeaders } from "./src/lib/http.ts";
import { satteri } from "@astrojs/markdown-satteri";
import { visibilityMdastPlugin } from "@saqula/visibility/plugin";
import { satteriDialects, satteriDialectsHast } from "@saqula/dialects";
import { linkHandlingPlugins, staticJsxAnchorsPlugin } from "./src/lib/links.ts";
import { createCatalog, isTypedRef, rotateOutDir } from "@saqula/app-core";
import { createContentImageIndex, loadedPages } from "./src/lib/content.ts";
import { codeBlockA11yPlugin, softBreakMdastPlugin } from "./src/lib/markdown.ts";
import path from "node:path";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

let catalog = createCatalog([]);
/** @type {import("@saqula/app-core").Page[] | undefined} */
let catalogPages;

const getCatalog = () => {
  const pages = loadedPages();
  if (!pages) throw new Error("content is not loaded");
  if (catalogPages !== pages) {
    catalog = createCatalog(pages);
    catalogPages = pages;
  }
  return catalog;
};
const images = await createContentImageIndex();

if (process.argv.includes("build")) rotateOutDir(path.resolve(projectRoot, getOutDir()));

const site = getSite();
const previewUrl =
  process.env.CF_PAGES_BRANCH &&
  process.env.CF_PAGES_BRANCH !== site.productionBranch &&
  process.env.CF_PAGES_URL
    ? process.env.CF_PAGES_URL
    : undefined;
const siteUrl = (
  process.env.SITE_URL ??
  previewUrl ??
  (process.argv.includes("dev") ? "http://localhost:4321" : site.url)
).replace(/\/+$/, "");

// https://astro.build/config
export default defineConfig({
  site: siteUrl,
  outDir: getOutDir(),

  // URL は `/foo/` 形式で揃える。
  build: {
    format: "directory",
    inlineStylesheets: "auto",
    concurrency: 8,
  },

  integrations: [mdx(), media(), clientScripts(), staticHeaders()],

  markdown: {
    // Sätteri は Astro 7 の既定プロセッサ。mdast plugin を差し込むために
    // 明示的に組み立てている。Astro 側の既定 features を変えたときはここも追従する。
    processor: satteri({
      // `:::` は Sätteri の directive としてパースし、方言プラグインで
      // Zenn / Qiita のコンテナとして描画する。`[[...]]` は wikilink として
      // パースし、ファイル名索引でサイトのルートに解決する。
      // 脚注のラベルと戻りリンクは日本語にする（本文は ja 固定）。
      features: {
        directive: true,
        wikilinks: true,
        gfm: { footnotes: { label: "脚注", backLabel: "参照{reference}に戻る" } },
      },
      mdastPlugins: [
        visibilityMdastPlugin({ markers: getContent().visibility.markers }),
        staticJsxAnchorsPlugin(),
        satteriDialects({
          // `^[...]` のインライン脚注（Obsidian / Zenn）。
          footnotes: true,
          wikiLinks: {
            resolve(target, context) {
              const attachment = context.isEmbed
                ? images.resolveAttachment(target, context.fileURL)
                : undefined;
              if (attachment) return { href: attachment, kind: "attachment" };

              if (isTypedRef(target)) return undefined;
              const resolution = getCatalog().resolve(target, "wiki");
              if (!resolution || resolution.kind === "missing") return { missing: true };
              if (resolution.kind === "text") return { text: true };
              return { href: resolution.page.path, kind: "note" };
            },
          },
          localImages: {
            resolve(url, fileURL) {
              return images.resolveLocal(url, fileURL);
            },
          },
        }),
        softBreakMdastPlugin(),
      ],
      hastPlugins: [...linkHandlingPlugins(siteUrl), satteriDialectsHast(), codeBlockA11yPlugin()],
    }),
    shikiConfig: { theme: "css-variables" },
  },

  vite: {
    resolve: {
      alias: [
        {
          find: /^\.\.\/\.\.\/packages\/app\/src\/lib\/content\/pages$/,
          replacement: fileURLToPath(new URL("./src/lib/pages.ts", import.meta.url)),
        },
      ],
    },
    build: {
      // 既定でも lightningcss になるが、Vite の分岐に依存せず明示する。
      cssMinify: "lightningcss",
    },
    server: {
      fs: {
        allow: [searchForWorkspaceRoot(projectRoot), ...contentSourceDirs()],
      },
    },
  },
});
