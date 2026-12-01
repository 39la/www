import { describe, expect, test } from "bun:test";
import {
  filterFragmentBody,
  planFragments,
  redactFragmentBody,
} from "@saqula/astro-visibility/fragments";
import { cosenseSyntax } from "@saqula/astro-cosense/fragments";
import { markdownSyntax } from "@saqula/astro-visibility/markdown";
import { mergeFragmentPolicy, normalizeFragmentPolicy } from "@saqula/astro-visibility";

describe("planFragments > markdown", () => {
  test("マーカーは開始・終了行も含めて消す", () => {
    const body = [
      "a",
      "<!-- visibility:private -->",
      "secret",
      "<!-- /visibility:private -->",
      "b",
    ].join("\n");

    const plan = planFragments({
      body,
      syntax: markdownSyntax,
      markers: { private: { render: false } },
    });

    expect(filterFragmentBody(body, plan)).toBe(["a", "b"].join("\n"));
    expect(redactFragmentBody(body, plan).body).toBe(["a", "[redacted]", "b"].join("\n"));
  });

  test("マーカーの空白と大文字小文字を許す", () => {
    const body = [
      "a",
      "<!-- Visibility : private -->",
      "secret",
      "<!-- /visibility : private -->",
      "b",
    ].join("\n");

    const plan = planFragments({
      body,
      syntax: markdownSyntax,
      markers: { private: { render: false } },
    });

    expect(filterFragmentBody(body, plan)).toBe(["a", "b"].join("\n"));
  });

  test("コードフェンス内のマーカーは無視する", () => {
    const body = ["```", "<!-- visibility:private -->", "hidden?", "```", "visible"].join("\n");

    const plan = planFragments({
      body,
      syntax: markdownSyntax,
      markers: { private: { render: false } },
    });

    expect(plan.spans).toHaveLength(0);
    expect(plan.markerLines.size).toBe(0);
    expect(filterFragmentBody(body, plan)).toBe(body);
  });

  test("未定義のマーカーは安全側で隠す", () => {
    const body = [
      "a",
      "<!-- visibility:unknown -->",
      "secret",
      "<!-- /visibility:unknown -->",
    ].join("\n");

    const plan = planFragments({ body, syntax: markdownSyntax });

    expect(filterFragmentBody(body, plan)).toBe("a");
    expect(plan.warnings.join("\n")).toContain("unknown");
  });

  test("ネストしたマーカーを閉じる", () => {
    const body = [
      "a",
      "<!-- visibility:outer -->",
      "b",
      "<!-- visibility:inner -->",
      "c",
      "<!-- /visibility:outer -->",
      "d",
    ].join("\n");

    const plan = planFragments({
      body,
      syntax: markdownSyntax,
      markers: {
        outer: { render: false },
        inner: { render: false },
      },
    });

    expect(filterFragmentBody(body, plan)).toBe(["a", "d"].join("\n"));
  });
});

describe("planFragments > cosense", () => {
  test("タグはその行とインデントされた子を隠す", () => {
    const body = ["タイトル", "公開", "#private", "  隠す", "    子", "続き"].join("\n");

    const plan = planFragments({
      body,
      syntax: cosenseSyntax,
      markers: { private: { render: false } },
    });

    expect(filterFragmentBody(body, plan)).toBe(["タイトル", "公開", "続き"].join("\n"));
  });
});

describe("fragment policy", () => {
  test("render: false は本文から消える", () => {
    const policy = normalizeFragmentPolicy({ render: false });
    expect(policy.render).toBe(false);
    expect(policy.media).toBe("show");
  });

  test("重なった区間は狭い方を採用する", () => {
    const base = normalizeFragmentPolicy({ render: true });
    const merged = mergeFragmentPolicy(base, { render: false, media: "hide" });

    expect(merged.render).toBe(false);
    expect(merged.media).toBe("hide");
  });

  test("render: false の区間は要約にも出ない", () => {
    const body = ["a", "<!-- visibility:offrecord -->", "b", "<!-- /visibility:offrecord -->"].join(
      "\n",
    );
    const plan = planFragments({
      body,
      syntax: markdownSyntax,
      markers: { offrecord: { render: false } },
    });

    expect(filterFragmentBody(body, plan)).toBe("a");
  });
});

describe("planFragments > custom syntax", () => {
  test("構文アダプタを差し替えられる", () => {
    const plan = planFragments({
      body: "a\nb",
      syntax: {
        name: "test",
        scan: () => ({
          markers: [{ start: 1, end: 2, names: ["x"], controlLines: [] }],
          controlLines: [],
          warnings: [],
        }),
      },
      markers: { x: { render: false } },
    });

    expect(plan.policies[1]?.render).toBe(false);
    expect(plan.policies[2]?.render).toBe(false);
  });
});
