import type { AstroIntegration } from "astro";
import { PREVIEW_ENDPOINT } from "./contract";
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
          icon: previewIcon(),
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

function previewIcon(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 5c-5.5 0-9.6 4.5-10.9 6.4a1 1 0 0 0 0 1.2C2.4 14.5 6.5 19 12 19s9.6-4.5 10.9-6.4a1 1 0 0 0 0-1.2C21.6 9.5 17.5 5 12 5Zm0 12c-4 0-7.3-3.1-8.7-5 1.4-1.9 4.7-5 8.7-5s7.3 3.1 8.7 5c-1.4 1.9-4.7 5-8.7 5Zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 4a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>`;
}
