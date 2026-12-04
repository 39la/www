// @ts-check
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import mdx from "@astrojs/mdx";
import { defineConfig } from "astro/config";
import { searchForWorkspaceRoot } from "vite";
import { contentSourceDirs, getOutDir, getSite } from "./src/lib/site/config.ts";
import { siteMarkers } from "./src/lib/site/visibility.ts";
import { clientScripts } from "./src/lib/client/integration.ts";
import { devPreview } from "./src/lib/dev/preview/integration.ts";
import { media } from "./src/lib/media/index.ts";
import { staticHeaders } from "./src/lib/http/integration.ts";
import { satteri } from "@astrojs/markdown-satteri";
import { visibilityMdastPlugin } from "@saqula/content/satteri";
import { satteriDialects, satteriDialectsHast } from "@saqula/satteri-dialects";
import { linkHandlingPlugins } from "./src/lib/links/markdown.ts";
import { staticJsxAnchorsPlugin } from "./src/lib/links/markdown.ts";
import { createCatalogResolver } from "./src/lib/content/catalog-manifest.ts";
import { ensureFilesystemCatalog } from "./src/lib/content/catalog-files.ts";
import { isTypedRef } from "@saqula/content/catalog";
import { createContentImageIndex } from "./src/lib/content/images.ts";
import { softBreakMdastPlugin } from "./src/lib/markdown/softbreak.ts";
import { codeBlockA11yPlugin } from "./src/lib/markdown/code-blocks.ts";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

// Obsidian の [[...]] は、getPages() が書いた catalog.json を読んで解決する。
// 索引を config 側で作り直さないので、可視性も重複も描画と同じ規則になる。
const catalogManifest = fileURLToPath(new URL(".cache/content/catalog.json", import.meta.url));
if (!existsSync(catalogManifest)) await ensureFilesystemCatalog();
const catalog = createCatalogResolver();
const images = await createContentImageIndex();

// dev では非表示区間を「削除」ではなく「属性付きで残す」。切り替え UI が
// CSS で出し分けるため。ビルドでは必ず削除する。
// NODE_ENV は Astro CLI が設定するが、外部で固定されていても dev を優先する。
const dev = process.env.NODE_ENV === "development" || process.argv.includes("dev");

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

  integrations: [mdx(), devPreview(), media(), clientScripts(), staticHeaders()],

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
        visibilityMdastPlugin({ markers: siteMarkers, markHidden: dev }),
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
              const resolution = catalog.resolve(target, "wiki");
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
