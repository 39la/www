/**
 * Fisher–Yates。配列をその場で並べ替える。
 *
 * `Array.prototype.sort(() => Math.random() - 0.5)` は分布が偏るので使わない。
 * サーバー（ビルド時のフォールバック）とクライアント（訪問ごとの並べ替え）で
 * 同じ実装を使う。
 */
export function shuffle<T>(values: T[]): T[] {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    const current = values[index];
    const target = values[swap];
    if (current === undefined || target === undefined) continue;
    values[index] = target;
    values[swap] = current;
  }
  return values;
}
