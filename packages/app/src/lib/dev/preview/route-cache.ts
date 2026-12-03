import type { ViteDevServer } from "vite";
import { globalSlot } from "./global-slot";

const server = globalSlot<ViteDevServer>(Symbol.for("www.preview.vite"));

export function rememberViteServer(value: ViteDevServer): void {
  server.set(value);
}

/**
 * getStaticPaths() の結果はモードで変わる。
 * `astro:content-changed` を送ると Astro が route cache を捨てるので、
 * 次のリクエストで新しいモードの getStaticPaths() が走る。
 */
export function clearPreviewRouteCache(): void {
  const current = server.get();
  if (!current) return;

  // Astro 7 の dev は client / ssr / astro などの environment を持つ。
  // route cache のリスナーがどの environment に載るかは構成で変わるので、
  // すべてに同じイベントを送って取りこぼしを避ける。
  for (const environment of Object.values(current.environments)) {
    environment?.hot?.send("astro:content-changed", {});
  }
}
