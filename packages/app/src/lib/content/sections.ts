/*
 * セクション名の表示用ラベル。
 *
 * content のセクションはディレクトリ名（`02_scraps` など）に由来する。
 * 内部名をそのまま `article:section` / JSON-LD の `articleSection` に出さず、
 * 先頭の番号と区切りを落として読みやすい形にする。
 */

const ORDER_PREFIX = /^\d+_/;

/** `02_scraps` → `Scraps`、`01_diary` → `Diary`。 */
export function sectionLabel(section: string): string {
  const label = section.replace(ORDER_PREFIX, "").replace(/[_-]+/g, " ").trim();
  if (!label) return section;
  return label.charAt(0).toUpperCase() + label.slice(1);
}
