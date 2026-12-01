import type { ViteDevServer } from "vite";

/**
 * dev の route cache を落とすための、Vite server への参照。
 *
 * モードを変える API route は Astro のリクエスト処理の中で動くので、
 * integration が `astro:server:setup` で受け取った server をここに預ける。
 * config 側と SSR 側でモジュール実体が分かれても共有できるよう globalThis に置く。
 */
const SERVER_KEY = Symbol.for("www.preview.vite");

type PreviewGlobal = typeof globalThis & {
  [SERVER_KEY]?: ViteDevServer;
};

export function rememberViteServer(server: ViteDevServer): void {
  (globalThis as PreviewGlobal)[SERVER_KEY] = server;
}

/**
 * getStaticPaths() の結果はモードで変わる。
 * `astro:content-changed` を送ると Astro が route cache を捨てるので、
 * 次のリクエストで新しいモードの getStaticPaths() が走る。
 */
export function clearPreviewRouteCache(): void {
  const server = (globalThis as PreviewGlobal)[SERVER_KEY];
  if (!server) return;

  // Astro 7 の dev は client / ssr / astro などの environment を持つ。
  // route cache のリスナーがどの environment に載るかは構成で変わるので、
  // すべてに同じイベントを送って取りこぼしを避ける。
  for (const environment of Object.values(server.environments)) {
    environment?.hot?.send("astro:content-changed", {});
  }
}
