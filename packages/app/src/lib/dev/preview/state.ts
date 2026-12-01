import { DEFAULT_PREVIEW_MODE, type PreviewMode } from "./contract";

/**
 * プロセス内で共有する dev プレビューのモード。
 *
 * Astro の dev は `output: "static"` のページを prerender として扱い、middleware に
 * リクエストヘッダー（cookie を含む）が渡らない。そのため cookie ではなく、
 * dev サーバーのプロセス状態として持つ。`bun dev` のローカル用途なので、
 * ブラウザをまたいで同じモードになる。
 *
 * config 側（integration）と SSR 側でモジュール実体が分かれても共有できるよう、
 * `globalThis` のシンボルに置く。
 */
const MODE_KEY = Symbol.for("www.preview.mode");

type PreviewGlobal = typeof globalThis & {
  [MODE_KEY]?: PreviewMode;
};

function storedMode(): PreviewMode | undefined {
  return (globalThis as PreviewGlobal)[MODE_KEY];
}

/**
 * 現在のプレビューモード。
 *
 * 本番ビルドでは常に `visibility`。テストなど Vite の外で評価したときも同じ。
 */
export function previewMode(): PreviewMode {
  if (!import.meta.env?.DEV) return "visibility";
  return storedMode() ?? DEFAULT_PREVIEW_MODE;
}

/** integration 側からも読める、DEV 判定なしの現在値。 */
export function currentPreviewMode(): PreviewMode {
  return storedMode() ?? DEFAULT_PREVIEW_MODE;
}

/** dev のモードを切り替える。呼び出し側で route cache を落とすこと。 */
export function setPreviewMode(mode: PreviewMode): void {
  (globalThis as PreviewGlobal)[MODE_KEY] = mode;
}

/** `.contentignore` だけを尊重し、visibility を無視するモードか。 */
export function isAllPreview(): boolean {
  return previewMode() === "all";
}
