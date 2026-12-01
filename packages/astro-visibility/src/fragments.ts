import {
  DEFAULT_FRAGMENT_POLICY,
  mergeFragmentPolicy,
  normalizeFragmentPolicy,
  type FragmentPolicy,
  type NormalizedFragmentPolicy,
} from "./index";

/** 構文アダプタが返すマーカー範囲。 */
export interface FragmentMarker {
  /** 1-based, inclusive. */
  start: number;
  /** 1-based, inclusive. */
  end: number;
  names: string[];
  /** マーカー行そのもの。内容ではないので常に全出力から消す。 */
  controlLines: number[];
  /** 定義されていないマーカー。安全側で非表示にする。 */
  unknown?: boolean;
}

export interface FragmentScan {
  markers: FragmentMarker[];
  controlLines: number[];
  warnings: string[];
}

/**
 * 構文ごとの区間スキャナ。
 *
 * `markers` を渡すのは、Cosense のタグのように「設定した名前だけが制御構文」
 * という構文があるため。Markdown のコメントマーカーのように常に制御構文なら
 * `unknown` を立てて、コア側で安全側に倒す。
 */
export interface FragmentSyntax {
  name: string;
  scan(body: string, markers: Record<string, FragmentPolicy>): FragmentScan;
}

export interface FragmentPlanInput {
  body: string;
  syntax: FragmentSyntax;
  /** site.config.json の `content.visibility.markers`。 */
  markers?: Record<string, FragmentPolicy>;
}

export interface FragmentSpan {
  /** 1-based, inclusive. */
  start: number;
  /** 1-based, inclusive. */
  end: number;
  policy: NormalizedFragmentPolicy;
  label?: string;
}

export interface FragmentPlan {
  /** 1-based。index 0 は未使用。 */
  policies: NormalizedFragmentPolicy[];
  spans: FragmentSpan[];
  /** 制御用のマーカー行。常にすべての公開面から消す。 */
  markerLines: ReadonlySet<number>;
  warnings: string[];
  lineCount: number;
}

/**
 * 本文を区間（fragment）に分割し、行ごとの可視性を返す。
 *
 * - 構文アダプタが返すマーカー範囲だけを扱う。区間は本文中で直接指定する。
 * - 区間は狭める方向にだけ合成する（`render: true` で親を広げ直せない）。
 * - マーカー行そのものは制御構文なので、常に全出力から消す。
 */
export function planFragments(input: FragmentPlanInput): FragmentPlan {
  const lines = input.body.split(/\r?\n/);
  const lineCount = lines.length;
  const policies = Array.from({ length: lineCount + 1 }, () => ({
    ...DEFAULT_FRAGMENT_POLICY,
  }));
  const markerLines = new Set<number>();
  const warnings: string[] = [];
  const markers = input.markers ?? {};
  const scanned = input.syntax.scan(input.body, markers);
  const spans: FragmentSpan[] = [];

  for (const marker of scanned.markers) {
    for (const line of marker.controlLines) markerLines.add(line);

    if (marker.unknown) {
      for (const name of marker.names) {
        warnings.push(`未定義のマーカーです: ${name}（非表示として扱います）`);
      }
      spans.push({
        start: marker.start,
        end: marker.end,
        policy: normalizeFragmentPolicy({ render: false }),
        label: marker.names.join(","),
      });
      continue;
    }

    const active = marker.names.filter((name) => name in markers);
    if (active.length === 0) continue;

    const policy = active
      .map((name) => normalizeFragmentPolicy(markers[name]))
      .reduce(
        (merged, next) => mergeFragmentPolicy(merged, next),
        normalizeFragmentPolicy(undefined),
      );

    spans.push({
      start: marker.start,
      end: marker.end,
      policy,
      label: active.join(","),
    });
  }

  warnings.push(...scanned.warnings);

  for (const span of spans) {
    const start = Math.max(1, span.start);
    const end = Math.min(lineCount, span.end);

    for (let line = start; line <= end; line += 1) {
      policies[line] = mergeFragmentPolicy(policies[line]!, span.policy);
    }
  }

  // マーカー行は内容の一部ではない。どの出力にも出さない。
  for (const line of markerLines) {
    if (line >= 1 && line <= lineCount) {
      policies[line] = normalizeFragmentPolicy({ render: false });
    }
  }

  return {
    policies,
    spans,
    markerLines,
    warnings: [...new Set(warnings)],
    lineCount,
  };
}

/** 非表示の区間を除いた本文を返す。 */
export function filterFragmentBody(body: string, plan: FragmentPlan): string {
  if (plan.spans.length === 0 && plan.markerLines.size === 0) return body;

  return body
    .split(/\r?\n/)
    .filter((_, index) => plan.policies[index + 1]?.render ?? true)
    .join("\n");
}

/**
 * 隠れた連続行を `[redacted]` に置き換える。
 * 元の本文に戻せる情報は残さない。
 */
export function redactFragmentBody(
  body: string,
  plan: FragmentPlan,
): { body: string; removed: number } {
  if (plan.spans.length === 0 && plan.markerLines.size === 0) {
    return { body, removed: 0 };
  }

  const out: string[] = [];
  let removed = 0;
  let inRedacted = false;

  body.split(/\r?\n/).forEach((line, index) => {
    const visible = plan.policies[index + 1]?.render ?? true;

    if (visible) {
      inRedacted = false;
      out.push(line);
      return;
    }

    removed += 1;
    if (!inRedacted) {
      out.push("[redacted]");
      inRedacted = true;
    }
  });

  return { body: out.join("\n"), removed };
}
