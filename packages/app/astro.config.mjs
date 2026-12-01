// @ts-check
import { fileURLToPath } from "node:url";
import mdx from "@astrojs/mdx";
import { defineConfig } from "astro/config";
import { searchForWorkspaceRoot } from "vite";
import { contentSourceDirs, getOutDir, getSite } from "./src/lib/site/config.ts";
import { siteMarkers } from "./src/lib/site/visibility.ts";
import { clientScripts } from "./src/lib/client/integration.ts";
import { devPreview } from "./src/lib/dev/preview/integration.ts";
import { media } from "./src/lib/media/integration.ts";
import { satteri } from "@astrojs/markdown-satteri";
import { visibilityMdastPlugin } from "@saqula/astro-visibility/satteri";
import { satteriDialects } from "@saqula/satteri-dialects";
import { linkHandlingPlugins } from "./src/lib/links/markdown.ts";
import { createWikiTargetIndex } from "./src/lib/links/wiki-targets.ts";
import { softBreakMdastPlugin } from "./src/lib/markdown/softbreak.ts";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

// Obsidian の [[...]] を解決するためのファイル名索引。
// content の追加・改名は config の再評価まで反映されない（dev では再起動）。
const wikiTargets = createWikiTargetIndex();

// dev では非表示区間を「削除」ではなく「属性付きで残す」。切り替え UI が
// CSS で出し分けるため。ビルドでは必ず削除する。
// NODE_ENV は Astro CLI が設定するが、外部で固定されていても dev を優先する。
const dev = process.env.NODE_ENV === "development" || process.argv.includes("dev");

// https://astro.build/config
export default defineConfig({
  site: getSite().url,
  outDir: getOutDir(),

  // URL は `/foo/` 形式で揃える。
  build: {
    format: "directory",
    inlineStylesheets: "auto",
  },

  integrations: [mdx(), devPreview(), media(), clientScripts()],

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
        satteriDialects({
          // `^[...]` のインライン脚注（Obsidian / Zenn）。
          footnotes: true,
          wikiLinks: {
            resolve(target) {
              const href = wikiTargets.resolve(target);
              return href ? { href, kind: "note" } : undefined;
            },
          },
        }),
        softBreakMdastPlugin(),
      ],
      hastPlugins: linkHandlingPlugins(getSite().url),
    }),
    shikiConfig: { theme: "css-variables" },
  },

  vite: {
    server: {
      fs: {
        allow: [searchForWorkspaceRoot(projectRoot), ...contentSourceDirs()],
      },
    },
  },
});
