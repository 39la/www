import { getContent } from "./config";
import {
  createVisibilityResolver,
  type Visibility,
  type VisibilityResolver,
} from "@saqula/astro-visibility";

let resolver: VisibilityResolver | undefined;

/** site.config.json の `content.visibility` を使う、プロセス内で共有のリゾルバ。 */
function getVisibilityResolver(): VisibilityResolver {
  resolver ??= createVisibilityResolver(getContent().visibility);
  return resolver;
}

export function resolvePageVisibility(
  input: Parameters<VisibilityResolver["resolve"]>[0],
): ReturnType<VisibilityResolver["resolve"]> {
  return getVisibilityResolver().resolve(input);
}

/** 区間マーカーの定義。サイト設定の読み口をここに寄せる。 */
export const siteMarkers = getContent().visibility.markers;

/**
 * ページとして配信する対象。
 *
 * production では build、dev の all プレビューでは pageInfo が既定値
 * （build: true）を返すので、どちらもこの述語だけで足りる。
 */
export function isRoutable(visibility: Visibility): boolean {
  return visibility.build;
}

/** トップ一覧・サイト内検索に出すページ。 */
export function isListed(visibility: Visibility): boolean {
  return visibility.build && visibility.index;
}

/** sitemap に出すページ。 */
export function isIndexable(visibility: Visibility): boolean {
  return visibility.build && !visibility.noindex;
}

/** ビルドに含めるページ。フィード / llms / raw はすべてこれを見る。 */
export function isPublished(visibility: Visibility): boolean {
  return visibility.build;
}

/**
 * グラフ / 被リンクにノード・辺を出すページ。
 * `links: "resolve"` のページだけが対象（グラフとリンクの扱いは同じ）。
 */
export function isGraph(visibility: Visibility): boolean {
  return visibility.build && visibility.links === "resolve";
}
