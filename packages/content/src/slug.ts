/*
 * ページの slug を URL と出力パスの両方で安全に使える形にする。
 *
 * `#` / `?` / `%` は URL の予約文字で、そのままではパスの一部にならない。
 * 空白も URL に置けないので、区切りの `-` に寄せる。
 * Astro は動的パラメータをパーセントエンコードして出力するが、静的ホスティングは
 * リクエストパスを一度デコードしてファイルを探す。そのため `/foo%23bar/` を
 * 出力すると `%23` がファイル名の一部として残り、`/foo#bar/` を要求した
 * ブラウザからは到達できない。ここでは予約文字を全角の見た目が近い文字に
 * 置き換え、URL とファイル名を一致させる。
 */

const RESERVED = /[%#?[\]]/g;
const SPACES = /\s+/g;

const REPLACEMENTS: Readonly<Record<string, string | undefined>> = {
  "%": "％",
  "#": "＃",
  "?": "？",
  "[": "［",
  "]": "］",
};

/** slug を URL・ファイル名の両方で安全な文字列にする。 */
export function routeSlug(slug: string): string {
  return slug.replace(RESERVED, (char) => REPLACEMENTS[char] ?? char).replace(SPACES, "-");
}

/** 前後の `/` を落とす。`/foo/` も `foo` も `foo` になる。 */
export function trimSlashes(value: string): string {
  return value.replace(/^\/+|\/+$/g, "");
}
