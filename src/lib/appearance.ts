/**
 * 配色（パレット）の正本。
 *
 * 本文とトップは Cobalt 固定なので、切り替えるのは配色だけ。
 * パレットの実体は `src/styles/palettes/<id>.css`（生値と、役割への写像）。
 *
 * ヘッダーの select と head の初期化はこの配列から組み立てる
 * （`components/AppearancePickers.astro` と `components/ThemeInit.astro`）。
 *
 * id は localStorage と `html[data-palette]` に入るので変更しない。
 * label はヘッダーの表示名。
 */
export const PALETTES = [
  { id: "scrapbox", label: "Scrapbox" },
  { id: "rosepine", label: "Rose Pine" },
  { id: "brutal", label: "Brutal Blue" },
  { id: "cobalt", label: "Cobalt" },
  { id: "catppuccin", label: "Catppuccin" },
] as const;

export type PaletteId = (typeof PALETTES)[number]["id"];

export const DEFAULT_PALETTE: PaletteId = "scrapbox";

/** localStorage のキー。 */
export const PALETTE_STORAGE_KEY = "palette";
