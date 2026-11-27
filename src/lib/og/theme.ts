/**
 * OGP カードの固定テーマ（Rose Pine Dawn）。
 *
 * OGP 画像はサイトのパレットに追従させず、共有されたときの見た目を固定する。
 * CSS のパレットとは別管理。ここの値は OGP 画像の hash に含まれるので、
 * 色を変えるだけで画像 URL も変わる。
 */
export const OG_THEME = {
  background: "#faf4ed",
  surface: "#fffaf3",
  border: "#dfdad9",
  text: "#575279",
  muted: "#6e6a86",
  accent: "#286983",
  shadow: "0 20px 60px rgb(87 82 121 / 0.10)",
} as const;

/** OGP カードの HTML 構造を変えたら上げる（色は OG_THEME 側で hash に入る）。 */
export const OG_TEMPLATE_VERSION = "3";
