/**
 * OGP カードの固定テーマ（Rose Pine Dawn）。
 *
 * OGP 画像はサイトのパレットに追従させず、共有されたときの見た目を固定する。
 * CSS のパレットとは別管理。ここの色は生成される HTML に埋め込まれ、
 * 画像の URL（HTML の hash）にそのまま反映されるので、版を手で上げる必要はない。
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
