/**
 * ページの名付け。
 *
 * タイトルは ファイル名 < frontmatter の `title` < 本文の見出し。
 * slug は ファイル名 < frontmatter の `slug` で、本文は見ない。
 *
 * 本文の見出しは Markdown の h1 と Cosense の 1 行目タイトルを指す。
 * 本文から取ったときは本文がそのまま h1 を描くので、レイアウトは描かない。
 * 取れなかったときだけ、レイアウトがタイトルを h1 にする（`fromBody`）。
 */

/** コードブロックの開閉。` ``` ` と `~~~` のどちらも扱う。 */
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/** ATX 見出し。CommonMark に合わせて 3 文字までのインデントを許す。 */
const HEADING_RE = /^ {0,3}#[ \t]+(.*)$/;

/** 末尾の閉じ `#`。直前の空白が要るので `# C#` の `#` は残る。 */
const CLOSING_HASHES_RE = /[ \t]+#+[ \t]*$/;

/**
 * Markdown 本文の最初の h1。
 * コードブロックの中の `#` は見出しではないので読み飛ばす。
 */
export function markdownTitle(body: string): string | undefined {
  let fence: string | undefined;

  for (const line of body.split(/\r?\n/)) {
    const marker = FENCE_RE.exec(line);
    if (marker) {
      const char = marker[1]![0];
      // 情報文字列付きの行（` ```js ` など）は開くだけで、閉じにはならない。
      if (!fence) fence = char;
      else if (fence === char && !marker[2]!.trim()) fence = undefined;
      continue;
    }
    if (fence) continue;

    const match = HEADING_RE.exec(line);
    if (!match) continue;

    const text = match[1]!.replace(CLOSING_HASHES_RE, "").trim();
    if (text) return text;
  }

  return undefined;
}

/** タイトルと、その出どころ。 */
export interface PageTitle {
  title: string;
  /** タイトルを本文の見出しから取ったか。true なら本文が h1 を描く。 */
  fromBody: boolean;
}

/** 表示用のタイトル。本文の見出し > frontmatter > ファイル名。 */
export function resolveTitle(
  input: {
    /** 本文の見出し。無ければ `undefined`。 */
    heading?: string;
    frontmatterTitle?: string;
  },
  fallback: string,
): PageTitle {
  const heading = input.heading?.trim();
  if (heading) return { title: heading, fromBody: true };

  return { title: input.frontmatterTitle?.trim() || fallback, fromBody: false };
}

/** URL の slug。frontmatter > ファイル名。前後の `/` は落とす。 */
export function resolveSlug(explicit: string | undefined, fallback: string): string {
  return explicit?.trim().replace(/^\/+|\/+$/g, "") || fallback;
}
