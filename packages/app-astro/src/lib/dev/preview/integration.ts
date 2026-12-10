import type { AstroIntegration } from "astro";
import { PREVIEW_ENDPOINT, PREVIEW_ICON } from "./contract";
import { fontLab } from "./font-lab";
import { previewHeadScript } from "./head-script";
import { rememberViteServer } from "./route-cache";

/**
 * dev 専用のプレビュー切り替え。
 *
 * `pages` / `layouts` / `components` には手を入れず、次の 3 つだけを足す。
 *
 * 1. `<html data-preview-mode>` をリクエストごとに差し込む middleware
 * 2. 全ページの head に区間用 CSS を差し込む inline script
 * 3. Astro の dev toolbar アプリと、モードを変える dev 専用 API route
 *
 * ビルド / preview では `astro:config:setup` の時点で何も足さない。
 */
export function devPreview(): AstroIntegration {
  return {
    name: "@saqula/dev-preview",
    hooks: {
      "astro:config:setup": ({
        command,
        addMiddleware,
        addDevToolbarApp,
        injectRoute,
        injectScript,
        updateConfig,
      }) => {
        if (command !== "dev") return;

        updateConfig({ vite: { plugins: [fontLab()] } });

        addMiddleware({
          order: "pre",
          entrypoint: new URL("./middleware.ts", import.meta.url),
        });

        injectRoute({
          pattern: PREVIEW_ENDPOINT,
          entrypoint: new URL("./mode-endpoint.ts", import.meta.url),
        });

        addDevToolbarApp({
          id: "www:preview",
          name: "Preview",
          icon: PREVIEW_ICON,
          entrypoint: new URL("./toolbar.ts", import.meta.url),
        });

        injectScript("head-inline", previewHeadScript());
      },

      "astro:server:setup": ({ server }) => {
        // モード変更時に route cache を落とすため、Vite server を預ける。
        rememberViteServer(server);
      },
    },
  };
}
