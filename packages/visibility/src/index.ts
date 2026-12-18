import ignore, { type Ignore } from "ignore";

export const VISIBILITY_LINKS = ["resolve", "missing", "text"] as const;
export type VisibilityLinks = (typeof VISIBILITY_LINKS)[number];

/** ページ内の画像・動画・埋め込みの扱い。 */
export const VISIBILITY_MEDIA = ["show", "hide", "link"] as const;
export type VisibilityMedia = (typeof VISIBILITY_MEDIA)[number];

export interface Visibility {
  /** 本番ビルドに含める。false は非公開。 */
  build: boolean;
  /** トップ一覧・サイト内検索に出さない。 */
  unlisted: boolean;
  /** 検索エンジンに noindex を出す。sitemap からも外す。 */
  noindex: boolean;
  /** このページへのリンクの扱い。`resolve` のページだけグラフに載る。 */
  links: VisibilityLinks;
  /** 画像・動画・埋め込みの扱い。 */
  media: VisibilityMedia;
}

export type VisibilityInput = Partial<Visibility>;

/**
 * 区間（fragment）単位の可視性。
 *
 * `render: false` はその区間の本文をすべての公開面（HTML / 要約 / グラフ / llms / raw）から外す。
 * 公開面ごとの出し分けはしない。
 */
export interface FragmentPolicy {
  /** その区間を本文・要約・グラフ・llms・raw に含める。 */
  render?: boolean;
  /** 画像・動画・埋め込みの扱い。 */
  media?: VisibilityMedia;
}

export interface NormalizedFragmentPolicy {
  render: boolean;
  media: VisibilityMedia;
}

export const DEFAULT_FRAGMENT_POLICY: NormalizedFragmentPolicy = {
  render: true,
  media: "show",
};

/** 区間の部分指定に既定値を埋める。 */
export function normalizeFragmentPolicy(
  input: FragmentPolicy | undefined,
): NormalizedFragmentPolicy {
  return { ...DEFAULT_FRAGMENT_POLICY, ...input };
}

/** 重なった区間は「狭い方」を採用する。render: false が最強。 */
export function mergeFragmentPolicy(
  base: NormalizedFragmentPolicy,
  override: FragmentPolicy,
): NormalizedFragmentPolicy {
  return normalizeFragmentPolicy({
    render: base.render && (override.render ?? true),
    media: stricterMedia(base.media, override.media ?? "show"),
  });
}

function stricterMedia(a: VisibilityMedia, b: VisibilityMedia): VisibilityMedia {
  const rank: Record<VisibilityMedia, number> = { show: 0, link: 1, hide: 2 };
  return rank[a] >= rank[b] ? a : b;
}

export const VISIBILITY_KEYS = [
  "build",
  "unlisted",
  "noindex",
  "links",
  "media",
] as const satisfies readonly (keyof Visibility)[];

export type VisibilityKey = (typeof VISIBILITY_KEYS)[number];

export const DEFAULT_VISIBILITY: Visibility = {
  build: true,
  unlisted: false,
  noindex: false,
  links: "resolve",
  media: "show",
};

/** 部分指定に既定値を埋め、build: false のときの矛盾を解消する。 */
export function normalizeVisibility(input: VisibilityInput | undefined): Visibility {
  const visibility: Visibility = { ...DEFAULT_VISIBILITY, ...input };

  if (!visibility.build) {
    visibility.unlisted = true;
    visibility.links = "missing";
  }

  return visibility;
}

/** 1 層分の可視性。`locked` はページ / 区間からの上書きを禁止する。 */
export interface VisibilityScope {
  visibility: VisibilityInput;
  locked?: boolean;
}

export interface VisibilityResolution {
  /** 解決済みの可視性。 */
  visibility: Visibility;
  /** ロックされていて無視したページ指定のキー。 */
  ignored: VisibilityKey[];
}

/**
 * 低い層から高い層へ並べたスコープをマージする。
 *
 * - 指定されたキーだけ上書きする（部分マージ）。
 * - `build: false` の派生フラグは最後に `normalizeVisibility` で一度だけ解決する。
 *   途中で固定しないので、内側の層が `build: true` に戻したときに他のキーは
 *   既定へ戻る（親の `noindex` などは明示されていれば残る）。
 * - `locked` されたキーは `page` から変更できない。
 */
export function resolveVisibilityScopes(
  scopes: readonly VisibilityScope[],
  page?: VisibilityInput,
): VisibilityResolution {
  const merged: VisibilityInput = {};
  const locked = new Set<VisibilityKey>();

  const merge = (source: VisibilityInput): void => {
    for (const key of VISIBILITY_KEYS) {
      const value = source[key];
      if (value === undefined) continue;
      Object.assign(merged, { [key]: value });
    }
  };

  for (const scope of scopes) {
    merge(scope.visibility);
    if (scope.locked) {
      for (const key of VISIBILITY_KEYS) {
        if (scope.visibility[key] !== undefined) locked.add(key);
      }
    }
  }

  const ignored: VisibilityKey[] = [];

  if (page) {
    for (const key of VISIBILITY_KEYS) {
      const value = page[key];
      if (value === undefined) continue;

      if (locked.has(key) && merged[key] !== value) {
        ignored.push(key);
        continue;
      }

      Object.assign(merged, { [key]: value });
    }
  }

  return {
    visibility: normalizeVisibility(merged),
    ignored,
  };
}

export interface VisibilityRule {
  /** 適用する source。省略時は全 source。 */
  source?: string;
  /** source ルートからのディレクトリ。サブツリーに適用する。 */
  dir?: string;
  /** source ルートからの gitignore 形式のパターン。 */
  match?: string;
  /** `presets` の名前。 */
  preset?: string;
  /** preset に重ねる直接指定。 */
  visibility?: VisibilityInput;
  /** ページ / 区間からの上書きを禁止する。 */
  locked?: boolean;
}

export interface VisibilityRuleSet {
  default?: VisibilityInput;
  presets?: Record<string, VisibilityInput>;
  rules?: readonly VisibilityRule[];
}

export interface VisibilityResolveInput {
  source: string;
  /** source ルートからの相対パス（POSIX）。 */
  path: string;
  /** source 全体の既定値。 */
  sourceDefault?: VisibilityInput;
  /** ページ frontmatter の指定。 */
  page?: VisibilityInput;
}

export interface ResolvedPageVisibility extends VisibilityResolution {
  /** 一致したルール。診断用。 */
  matched: readonly VisibilityRule[];
}

export interface VisibilityResolver {
  resolve(input: VisibilityResolveInput): ResolvedPageVisibility;
}

interface CompiledRule {
  rule: VisibilityRule;
  matcher: Ignore;
}

/**
 * site.config.json のルールから、パス単位の可視性リゾルバを作る。
 *
 * パターンは gitignore と同じ書式（`.contentignore` と揃える）。
 * `dir` は `dir/` のサブツリー、`match` はそのままパターンとして扱う。
 */
export function createVisibilityResolver(config: VisibilityRuleSet): VisibilityResolver {
  const compiled = (config.rules ?? []).map(compileRule);

  return {
    resolve(input) {
      const scopes: VisibilityScope[] = [];

      if (config.default) scopes.push({ visibility: config.default });
      if (input.sourceDefault) scopes.push({ visibility: input.sourceDefault });

      const matched: VisibilityRule[] = [];

      for (const item of compiled) {
        if (!matches(item.rule, item.matcher, input)) continue;
        matched.push(item.rule);

        const visibility = ruleVisibility(item.rule, config.presets);
        if (visibility) {
          scopes.push({ visibility, locked: item.rule.locked });
        }
      }

      const resolved = resolveVisibilityScopes(scopes, input.page);
      return { ...resolved, matched };
    },
  };
}

function compileRule(rule: VisibilityRule): CompiledRule {
  const pattern = rule.dir !== undefined ? directoryPattern(rule.dir) : rule.match;
  if (!pattern) {
    throw new Error("可視性ルールに dir か match がありません");
  }

  return {
    rule,
    matcher: ignore({ ignorecase: false }).add(normalizePattern(pattern)),
  };
}

function matches(rule: VisibilityRule, matcher: Ignore, input: VisibilityResolveInput): boolean {
  if (rule.source && rule.source !== input.source) return false;

  try {
    return matcher.ignores(normalizeRelativePath(input.path));
  } catch {
    // 空パスや絶対パスなど、ignore が扱えない入力は一致しないものとする。
    return false;
  }
}

function ruleVisibility(
  rule: VisibilityRule,
  presets: Record<string, VisibilityInput> | undefined,
): VisibilityInput | undefined {
  const result: VisibilityInput = {};

  if (rule.preset) {
    const preset = presets?.[rule.preset];
    if (preset) Object.assign(result, preset);
  }

  if (rule.visibility) Object.assign(result, rule.visibility);

  return VISIBILITY_KEYS.some((key) => result[key] !== undefined) ? result : undefined;
}

/** `diary` → `diary/`。gitignore のディレクトリ指定として扱う。 */
function directoryPattern(value: string): string {
  const dir = normalizeRelativePath(value).replace(/\/+$/, "");
  return dir ? `${dir}/` : "";
}

function normalizePattern(value: string): string {
  return value.replace(/\\/g, "/").normalize("NFC");
}

function normalizeRelativePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "").normalize("NFC");
}
export interface VisibilityConfig extends VisibilityRuleSet {
  markers?: Record<string, FragmentPolicy>;
}

export function parseVisibilityInput(value: unknown): VisibilityInput | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const input = value as Record<string, unknown>;
  const result: VisibilityInput = {};

  if (typeof input.build === "boolean") result.build = input.build;
  if (typeof input.unlisted === "boolean") result.unlisted = input.unlisted;
  if (typeof input.noindex === "boolean") result.noindex = input.noindex;
  if (typeof input.links === "string" && VISIBILITY_LINKS.includes(input.links as never)) {
    result.links = input.links as VisibilityLinks;
  }
  if (typeof input.media === "string" && VISIBILITY_MEDIA.includes(input.media as never)) {
    result.media = input.media as VisibilityMedia;
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

export {
  filterFragmentBody,
  planFragments,
  redactFragmentBody,
  type FragmentPlan,
  type FragmentScan,
  type FragmentSpan,
  type FragmentSyntax,
} from "./fragments";
export { fenceLines, markdownSyntax } from "./markdown";
