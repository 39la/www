import type { Visibility } from "@saqula/astro-visibility";

export type CatalogFormat = "markdown" | "mdx" | "cosense" | "link";

/** リンクの種類。探索順と可視性の適用範囲が変わる。 */
export type LinkKind = "wiki" | "cosense" | "href" | "alias";

export interface CatalogPage<E = unknown> {
  /** entryPath() と同じ安定した ID。 */
  id: string;
  entry: E;
  filePath: string;
  slug: string;
  path: string;
  title: string;
  format: CatalogFormat;
  /** ファイル名・source 相対パス（拡張子なし）。wiki link の解決に使う。 */
  stems: readonly string[];
  visibility: Visibility;
}

export type CatalogResolution<E = unknown> =
  | {
      kind: "page";
      target: string;
      page: CatalogPage<E>;
      /** 同じキーに複数ページが当たった。page は決定的に選んだ1つ。 */
      ambiguous?: boolean;
      candidates?: readonly CatalogPage<E>[];
    }
  | { kind: "text"; target: string; page: CatalogPage<E> }
  | { kind: "missing"; target: string };

export type SerializedCatalogPage = Omit<CatalogPage<never>, "entry">;

const EXTENSION = /\.(?:md|mdx|csn|ln)$/iu;
const TYPED_REF = /^[a-z][a-z0-9+.-]*:/iu;

export function normalizeCatalogTarget(value: string): string {
  let target = value.trim();
  try {
    target = decodeURIComponent(target);
  } catch {
    target = value.trim();
  }

  target = target.replace(/^\.\//u, "").replace(/^\/+|\/+$/gu, "");
  target = target.split("#", 1)[0]?.split("?", 1)[0] ?? target;
  target = target.replace(EXTENSION, "");
  return target.normalize("NFC").toLowerCase();
}

/**
 * ページ解決の唯一の索引。
 *
 * 描画・グラフ・`.ln`・プレビューが同じページ集合と同じ可視性を見る。
 * 形式ごとの違いは探索順だけに閉じ込める。
 */
export class PageCatalog<E = unknown> {
  readonly pages: readonly CatalogPage<E>[];
  private readonly keys = new Map<string, CatalogPage<E>[]>();

  constructor(pages: readonly CatalogPage<E>[]) {
    this.pages = pages;

    for (const page of pages) {
      this.add("path", page.path, page);
      this.add("slug", page.slug, page);
      this.add("title", page.title, page);
      for (const stem of page.stems) this.add("stem", stem, page);
    }
  }

  static fromJSON(pages: readonly SerializedCatalogPage[]): PageCatalog<never> {
    return new PageCatalog(pages.map((page) => ({ ...page, entry: null as never })));
  }

  toJSON(): SerializedCatalogPage[] {
    return this.pages.map(({ entry: _entry, ...page }) => page);
  }

  /**
   * `target` をページに解決する。
   *
   * wiki はファイル名優先、cosense はタイトル優先。どちらも同じ索引・同じ
   * 可視性を使い、`.ln` は alias 解決だけに限定する。
   */
  resolve(target: string, kind: LinkKind): CatalogResolution<E> {
    const key = normalizeCatalogTarget(target);
    if (!key) return { kind: "missing", target };

    const candidates = this.candidates(key, kind);
    if (candidates.length === 0) return { kind: "missing", target };

    const page = pick(candidates, key);
    if (!page) return { kind: "missing", target };

    if (kind === "alias") {
      if (!page.visibility.build || page.format === "link") {
        return { kind: "missing", target };
      }
    } else if (page.format === "link") {
      return { kind: "missing", target };
    } else if (!page.visibility.build) {
      return { kind: "missing", target };
    } else if (kind !== "href") {
      if (page.visibility.links === "missing") return { kind: "missing", target };
      if (page.visibility.links === "text") return { kind: "text", target, page };
    }

    return {
      kind: "page",
      target,
      page,
      ...(candidates.length > 1 ? { ambiguous: true, candidates } : {}),
    };
  }

  private candidates(key: string, kind: LinkKind): CatalogPage<E>[] {
    const first = (names: string[]): CatalogPage<E>[] => {
      for (const name of names) {
        const found = this.keys.get(`${name}:${key}`);
        if (found && found.length > 0) return found;
      }
      return [];
    };

    switch (kind) {
      case "wiki":
        return first(["path", "stem", "title", "slug"]);
      case "cosense":
        return first(["title", "slug", "stem", "path"]);
      case "href":
        return first(["path"]);
      case "alias":
        return first(["slug"]);
    }
  }

  private add(name: string, value: string, page: CatalogPage<E>): void {
    const key = normalizeCatalogTarget(value);
    if (!key) return;

    const mapKey = `${name}:${key}`;
    const list = this.keys.get(mapKey);
    if (list) {
      if (!list.includes(page)) list.push(page);
    } else {
      this.keys.set(mapKey, [page]);
    }
  }
}

/**
 * 候補が複数あるときの決定的な選択。
 *
 * タイトル一致 > slug 一致 > ファイル名一致 > 短いパス > filePath 順。
 * 解決自体は成功させ、`ambiguous` として監査に回す。
 */
function pick<E>(candidates: readonly CatalogPage<E>[], key: string): CatalogPage<E> | undefined {
  const rank = (page: CatalogPage<E>): number => {
    if (normalizeCatalogTarget(page.title) === key) return 0;
    if (normalizeCatalogTarget(page.slug) === key) return 1;
    if (page.stems.some((stem) => normalizeCatalogTarget(stem) === key)) return 2;
    return 3;
  };

  return [...candidates].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      a.path.length - b.path.length ||
      a.filePath.localeCompare(b.filePath, "ja"),
  )[0];
}

/** config 側の同期 resolver が typed ref を missing にしないための判定。 */
export function isTypedRef(target: string): boolean {
  return TYPED_REF.test(target.trim());
}
