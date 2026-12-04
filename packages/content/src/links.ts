/**
 * `.ln`（リンクページ）の読み取りと検証。
 *
 * `.ln` は「移動先の slug を 1 行だけ書いたファイル」で、その slug の
 * ページへ誘導するページになる。frontmatter（title / summary / visibility）は
 * 書けるが、target は本文の 1 行だけ。ブラケットもパスも書かない。
 * HTTP のリダイレクトは返さない。静的配信では 200 しか返せないので、
 * 押して移動してもらう誘導ページとして描く。
 */
import { normalizeKey } from "./key";
import { trimSlashes } from "./slug";

/** 検証に使う `.ln` 1 つ分の最小情報。 */
export interface LinkRef {
  /** エラー表示に使うファイルのパス。 */
  source: string;
  /** `.ln` 自身の slug。 */
  self: string;
  /** 移動先の slug。 */
  target: string;
}

/**
 * `.ln` の中身から移動先の slug を取り出す。
 *
 * 前後の空行は許すが、2 行以上の指定は受け付けない（複数行は未対応）。
 * パスを書かれた場合は、ディレクトリを無視して URL を作る他のページと
 * 食い違うので、ここで止める。
 */
export function parseLinkTarget(source: string, sitePath: string): string {
  const lines = source
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");

  if (lines.length === 0) {
    throw new Error(`.ln に移動先の slug を書いてください: ${sitePath}`);
  }

  if (lines.length > 1) {
    throw new Error(
      [
        `.ln は 1 行だけにしてください: ${sitePath}`,
        `  2 行目以降: ${lines.slice(1).join(" / ")}`,
      ].join("\n"),
    );
  }

  const [raw] = lines;
  if (raw === undefined) {
    throw new Error(`.ln に移動先の slug を書いてください: ${sitePath}`);
  }

  if (/^\[\[?[^\]]*\]\]?$/.test(raw)) {
    throw new Error(`.ln にブラケットは書きません。slug だけを書いてください: ${sitePath}`);
  }

  const slug = trimSlashes(raw);
  if (!slug) {
    throw new Error(`.ln に移動先の slug を書いてください: ${sitePath}`);
  }

  if (slug.includes("/")) {
    throw new Error(
      [`.ln には slug だけを書きます（ディレクトリは使えません）: ${sitePath}`, `  ${raw}`].join(
        "\n",
      ),
    );
  }

  return slug.normalize("NFC");
}

/** 解決先のパスを返す。見つからなければ undefined。 */
export type LinkResolver = (target: string) => string | undefined;

/**
 * 移動先が実在するか、自分自身を指していないかを調べる。
 *
 * すべての問題を一度に返す。1 行ずつビルドを止めるより、まとめて直せるほうがいい。
 * 実際の解決は catalog に任せ、ここは `.ln` 固有の契約（自己リンク・1 ホップ）
 * だけを見る。
 */
export function findLinkProblems(links: readonly LinkRef[], resolve: LinkResolver): string[] {
  const problems: string[] = [];

  for (const link of links) {
    if (normalizeKey(link.target) === normalizeKey(link.self)) {
      problems.push(`自分自身を指しています: ${link.source} (${link.target})`);
      continue;
    }

    if (!resolve(link.target)) {
      problems.push(`移動先のページがありません: ${link.source} → ${link.target}`);
    }
  }

  return problems;
}
