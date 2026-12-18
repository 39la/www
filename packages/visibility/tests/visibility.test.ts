import { describe, expect, test } from "bun:test";
import {
  createVisibilityResolver,
  filterFragmentBody,
  markdownSyntax,
  parseVisibilityInput,
  planFragments,
} from "../src";

describe("parseVisibilityInput", () => {
  test("既知のキーだけを読む", () => {
    expect(
      parseVisibilityInput({
        build: false,
        unlisted: true,
        noindex: true,
        links: "text",
        media: "hide",
        unknown: 1,
      }),
    ).toEqual({ build: false, unlisted: true, noindex: true, links: "text", media: "hide" });
  });

  test("不正な値と非オブジェクトは無視する", () => {
    expect(parseVisibilityInput("hidden")).toBeUndefined();
    expect(parseVisibilityInput({ links: "nope", media: 1 })).toBeUndefined();
  });
});

describe("createVisibilityResolver", () => {
  test("source / path rules / preset / lock を順に適用する", () => {
    const resolver = createVisibilityResolver({
      default: { unlisted: true },
      presets: { hidden: { build: false } },
      rules: [
        { source: "notes", dir: "drafts", preset: "hidden", locked: true },
        { source: "notes", match: "secret/**", visibility: { noindex: true } },
      ],
    });

    const drafts = resolver.resolve({
      source: "notes",
      path: "drafts/a.md",
      page: { build: true },
    });
    expect(drafts.visibility.build).toBe(false);
    expect(drafts.visibility.unlisted).toBe(true);
    expect(drafts.ignored).toEqual(["build"]);

    const secret = resolver.resolve({ source: "notes", path: "secret/a.md" });
    expect(secret.visibility.noindex).toBe(true);
    expect(secret.matched).toHaveLength(1);

    const otherSource = resolver.resolve({ source: "other", path: "drafts/a.md" });
    expect(otherSource.visibility.build).toBe(true);
  });
});

describe("fragment visibility", () => {
  test("HTML comment marker で区間を隠し、マーカー行も消す", () => {
    const body = [
      "before",
      "<!-- visibility:hidden -->",
      "secret",
      "<!-- /visibility:hidden -->",
      "after",
    ].join("\n");
    const plan = planFragments({
      body,
      syntax: markdownSyntax,
      markers: { hidden: { render: false } },
    });

    expect(filterFragmentBody(body, plan)).toBe("before\nafter");
  });

  test("コードフェンス内のマーカーは制御構文にしない", () => {
    const body = ["```md", "<!-- visibility:hidden -->", "```", "visible"].join("\n");
    const plan = planFragments({
      body,
      syntax: markdownSyntax,
      markers: { hidden: { render: false } },
    });

    expect(filterFragmentBody(body, plan)).toBe(body);
  });

  test("未定義マーカーは安全側で隠す", () => {
    const body = "before\n<!-- visibility:unknown -->\nsecret\n<!-- /visibility:unknown -->";
    const plan = planFragments({ body, syntax: markdownSyntax });

    expect(filterFragmentBody(body, plan)).toBe("before");
    expect(plan.warnings).toContain("未定義のマーカーです: unknown（非表示として扱います）");
  });

  test("Cosense専用のタグ構文は解釈しない", () => {
    const body = "[#hidden]\nsecret\n[/#hidden]";
    const plan = planFragments({
      body,
      syntax: markdownSyntax,
      markers: { hidden: { render: false } },
    });

    expect(filterFragmentBody(body, plan)).toBe(body);
  });
});
