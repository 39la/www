import type { AstroIntegration } from "astro";
import { getClient, type ClientSettings } from "../site/config";

/**
 * `client` 設定に応じて、有効な機能のスクリプトだけをページに注入する。
 *
 * Astro の `<script>` はページのモジュールグラフ単位で集められるため、
 * コンポーネントを条件レンダリングしても script はバンドルに残る。
 * ここで import 自体を出さないことで、無効な機能をビルドから消す。
 */
const SCRIPTS = {
  linkPreview: "/src/scripts/link-preview",
  tocScrollSpy: "/src/scripts/toc",
  embedResize: "/src/scripts/embed-resize",
  pageList: "/src/scripts/index",
  imageViewer: "/src/scripts/image-viewer",
} as const satisfies Record<Exclude<keyof ClientSettings, "enabled" | "imageFallback">, string>;

type ScriptedFeature = keyof typeof SCRIPTS;

function isScriptedFeature(value: string): value is ScriptedFeature {
  return Object.hasOwn(SCRIPTS, value);
}

/** 注入するスクリプト。無効な機能のものは含めない。 */
export function clientScriptPaths(client: ClientSettings): string[] {
  if (!client.enabled) return [];

  return Object.keys(SCRIPTS)
    .filter(isScriptedFeature)
    .filter((feature) => client[feature])
    .map((feature) => SCRIPTS[feature]);
}

export function clientScripts(): AstroIntegration {
  const client = getClient();

  return {
    name: "@saqula/client-scripts",
    hooks: {
      "astro:config:setup": ({ injectScript }) => {
        for (const script of clientScriptPaths(client)) {
          injectScript("page", `import ${JSON.stringify(script)};`);
        }
      },
    },
  };
}
