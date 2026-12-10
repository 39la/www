import type { ViteDevServer } from "vite";

export const PREVIEW_MODES = ["all", "visibility"] as const;
export type PreviewMode = (typeof PREVIEW_MODES)[number];

export const PREVIEW_ATTRIBUTE = "data-preview-mode";
export const PREVIEW_ENDPOINT = "/__www-preview/mode";
export const DEFAULT_PREVIEW_MODE: PreviewMode = "all";

export const PREVIEW_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 5c-5.5 0-9.6 4.5-10.9 6.4a1 1 0 0 0 0 1.2C2.4 14.5 6.5 19 12 19s9.6-4.5 10.9-6.4a1 1 0 0 0 0-1.2C21.6 9.5 17.5 5 12 5Zm0 12c-4 0-7.3-3.1-8.7-5 1.4-1.9 4.7-5 8.7-5s7.3 3.1 8.7 5c-1.4 1.9-4.7 5-8.7 5Zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 4a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>`;

export function isPreviewMode(value: unknown): value is PreviewMode {
  return PREVIEW_MODES.some((mode) => mode === value);
}

type GlobalStore<T> = typeof globalThis & { [key: symbol]: T | undefined };

function globalSlot<T>(key: symbol) {
  return {
    get: () => (globalThis as GlobalStore<T>)[key],
    set: (value: T) => {
      (globalThis as GlobalStore<T>)[key] = value;
    },
  };
}

const mode = globalSlot<PreviewMode>(Symbol.for("www.preview.mode"));
const server = globalSlot<ViteDevServer>(Symbol.for("www.preview.vite"));

export function previewMode(): PreviewMode {
  if (!import.meta.env?.DEV) return "visibility";
  return mode.get() ?? DEFAULT_PREVIEW_MODE;
}

export function currentPreviewMode(): PreviewMode {
  return mode.get() ?? DEFAULT_PREVIEW_MODE;
}

export function setPreviewMode(value: PreviewMode): void {
  mode.set(value);
}

export function rememberViteServer(value: ViteDevServer): void {
  server.set(value);
}

export function clearPreviewRouteCache(): void {
  const current = server.get();
  if (!current) return;

  for (const environment of Object.values(current.environments)) {
    environment?.hot?.send("astro:content-changed", {});
  }
}
