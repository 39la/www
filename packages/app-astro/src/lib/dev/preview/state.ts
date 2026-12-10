import { DEFAULT_PREVIEW_MODE, type PreviewMode } from "./contract";
import { globalSlot } from "./global-slot";

const mode = globalSlot<PreviewMode>(Symbol.for("www.preview.mode"));

/**
 * 現在のプレビューモード。
 *
 * 本番ビルドでは常に `visibility`。テストなど Vite の外で評価したときも同じ。
 */
export function previewMode(): PreviewMode {
  if (!import.meta.env?.DEV) return "visibility";
  return mode.get() ?? DEFAULT_PREVIEW_MODE;
}

/** integration 側からも読める、DEV 判定なしの現在値。 */
export function currentPreviewMode(): PreviewMode {
  return mode.get() ?? DEFAULT_PREVIEW_MODE;
}

/** dev のモードを切り替える。呼び出し側で route cache を落とすこと。 */
export function setPreviewMode(value: PreviewMode): void {
  mode.set(value);
}
