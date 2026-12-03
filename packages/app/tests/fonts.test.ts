import { describe, expect, test } from "bun:test";
import {
  bucketize,
  collectDisplayText,
  pageBucket,
  planFamily,
  toUnicodeRange,
  type FamilyPlan,
  type Page,
} from "../scripts/fonts.ts";

function page(id: string, body: number[], display = body): Page {
  return { id, body: new Set(body), display: new Set(display) };
}

function codepointsOf(groups: { codepoints: number[] }[]): number[] {
  return groups.flatMap((group) => group.codepoints).sort((a, b) => a - b);
}

describe("toUnicodeRange", () => {
  test("連続する符号位置をまとめる", () => {
    expect(toUnicodeRange([0x20, 0x21, 0x23])).toBe("U+0020-0021, U+0023");
  });

  test("1文字なら単独で出す", () => {
    expect(toUnicodeRange([0x4e00])).toBe("U+4E00");
  });

  test("空なら空文字", () => {
    expect(toUnicodeRange([])).toBe("");
  });
});

describe("pageBucket", () => {
  test("同じ id と同じ枚数なら同じ bucket", () => {
    expect(pageBucket("notes/a.md", 8)).toBe(pageBucket("notes/a.md", 8));
  });
});

describe("bucketize", () => {
  const pages = [
    page("a", [0x41, 0x4e00, 0x4e01]),
    page("b", [0x41, 0x4e02]),
    page("c", [0x41, 0x4e03, 0x4e04]),
  ];
  const df = new Map([
    [0x4e00, 1],
    [0x4e01, 1],
    [0x4e02, 1],
    [0x4e03, 1],
    [0x4e04, 1],
  ]);
  const rest = new Set(df.keys());

  test("rest の字を重複なく分割する", () => {
    const groups = bucketize(pages, rest, df, "body", 2);
    expect(codepointsOf(groups)).toEqual([...rest].sort((a, b) => a - b));
    expect(new Set(codepointsOf(groups)).size).toBe(rest.size);
  });

  test("ページの順序が変わっても同じ結果", () => {
    const a = bucketize(pages, rest, df, "body", 2);
    const b = bucketize([...pages].reverse(), rest, df, "body", 2);
    expect(a).toEqual(b);
  });
});

describe("planFamily", () => {
  const plan: FamilyPlan = {
    key: "test",
    family: "Test",
    slug: "test",
    glyphs: "body",
    buckets: 2,
    commonMinPages: 2,
    extraCommon: [],
    sources: [],
    licenses: [],
  };

  const pages = [
    page("a", [0x41, 0x4e00, 0x4e01]),
    page("b", [0x41, 0x4e00, 0x4e02]),
    page("c", [0x41, 0x4e03]),
  ];

  test("よく出る字は common、残りは buckets", () => {
    const groups = planFamily(plan, pages, new Set(), new Set());
    const common = groups.find((group) => group.name === "common")!;

    expect(common.codepoints).toContain(0x41);
    expect(common.codepoints).toContain(0x4e00);
    expect(common.codepoints).not.toContain(0x4e03);

    const buckets = groups.filter((group) => group.name !== "common");
    expect(buckets.flatMap((group) => group.codepoints).sort((a, b) => a - b)).toEqual([
      0x4e01, 0x4e02, 0x4e03,
    ]);
  });

  test("common と buckets は重複しない", () => {
    const groups = planFamily(plan, pages, new Set(), new Set());
    const all = codepointsOf(groups);
    expect(new Set(all).size).toBe(all.length);
  });

  test("ページの順序が変わっても同じ結果", () => {
    const a = planFamily(plan, pages, new Set(), new Set());
    const b = planFamily(plan, [...pages].reverse(), new Set(), new Set());
    expect(a).toEqual(b);
  });
});

describe("planFamily (display)", () => {
  const plan: FamilyPlan = {
    key: "display",
    family: "Display",
    slug: "display",
    glyphs: "display",
    buckets: 1,
    commonMinPages: 2,
    extraCommon: [0x00a9],
    sources: [],
    licenses: [],
  };

  const pages = [
    page("a", [0x41], [0x41, 0x4e00]),
    page("b", [0x41], [0x41, 0x4e00]),
    page("c", [0x41], [0x41, 0x0410]),
  ];

  test("非CJKもbucketに入り、UI文字はcommon", () => {
    const groups = planFamily(plan, pages, new Set([0x3053]), new Set());
    const common = groups.find((group) => group.name === "common")!;
    const buckets = groups.filter((group) => group.name !== "common");

    expect(common.codepoints).toContain(0x00a9);
    expect(common.codepoints).toContain(0x3053);
    expect(common.codepoints).toContain(0x4e00);
    expect(common.codepoints).not.toContain(0x0410);
    expect(buckets.flatMap((group) => group.codepoints)).toContain(0x0410);
  });
});

describe("collectDisplayText", () => {
  test("タイトル・見出し・callout・表ヘッダー・1行目を拾う", () => {
    const text = [
      "---",
      'title: "題名"',
      "---",
      "",
      "# 見出し",
      "",
      "> [!NOTE] 注記",
      "",
      "| 列A | 列B |",
      "| --- | --- |",
      "| 値 | 値 |",
      "",
      "本文",
    ].join("\n");

    const collected = new Set<number>();
    collectDisplayText(text, "foo.md", collected);
    const chars = [...collected].map((cp) => String.fromCodePoint(cp)).join("");

    expect(chars).toContain("題名");
    expect(chars).toContain("見出し");
    expect(chars).toContain("NOTE");
    expect(chars).toContain("注記");
    expect(chars).toContain("列A");
    expect(chars).toContain("#");
  });
});
