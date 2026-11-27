export type VisibilityLinks = "resolve" | "missing" | "text";

export interface Visibility {
  /** 本番ビルドに含める。false は非公開。 */
  build: boolean;
  /** トップ一覧・サイト内検索に出す。 */
  index: boolean;
  /** 検索エンジンに noindex を出し、sitemap から外す。 */
  noindex: boolean;
  /** グラフ / 被リンクにノード・辺を出す。 */
  graph: boolean;
  /** このページへのリンクの扱い。 */
  links: VisibilityLinks;
  /** RSS / Atom / JSON Feed に出す。 */
  feed: boolean;
  /** llms.txt / llms-full.txt に出す。 */
  llms: boolean;
  /** /raw を生成し、HTML から alternate を出す。 */
  raw: boolean;
}

export type VisibilityInput = Partial<Visibility>;

export const DEFAULT_VISIBILITY: Visibility = {
  build: true,
  index: true,
  noindex: false,
  graph: true,
  links: "resolve",
  feed: true,
  llms: true,
  raw: true,
};

/** 部分指定に既定値を埋め、build: false のときの矛盾を解消する。 */
export function normalizeVisibility(input: VisibilityInput | undefined): Visibility {
  const visibility: Visibility = { ...DEFAULT_VISIBILITY, ...input };

  if (!visibility.build) {
    visibility.index = false;
    visibility.graph = false;
    visibility.feed = false;
    visibility.llms = false;
    visibility.raw = false;
    visibility.links = "missing";
  }

  return visibility;
}

export function isRoutable(visibility: Visibility, dev = import.meta.env.DEV): boolean {
  return visibility.build || dev;
}

export function isListed(visibility: Visibility): boolean {
  return visibility.build && visibility.index;
}

export function isIndexable(visibility: Visibility): boolean {
  return visibility.build && !visibility.noindex;
}

export function isLinkable(visibility: Visibility): boolean {
  return visibility.build && visibility.links === "resolve";
}

export function isFeedable(visibility: Visibility): boolean {
  return visibility.build && visibility.feed;
}

export function isLlms(visibility: Visibility): boolean {
  return visibility.build && visibility.llms;
}

export function isRaw(visibility: Visibility): boolean {
  return visibility.build && visibility.raw;
}

export function isGraph(visibility: Visibility): boolean {
  return visibility.build && visibility.graph;
}
