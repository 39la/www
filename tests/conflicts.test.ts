import { describe, expect, spyOn, test } from "bun:test";
import { detectPageConflicts, reportConflicts, type PageRef } from "../src/lib/conflicts";

function page(slug: string, language = "ja"): PageRef {
  return { source: `${slug}.md`, slug, url: `/${slug}/`, language };
}

const noSystemPath = () => undefined;

describe("detectPageConflicts", () => {
  test("システムのパスと衝突する", () => {
    const conflicts = detectPageConflicts([page("robots.txt")], {
      defaultLanguage: "ja",
      systemPath: (urlPath) => (urlPath === "/robots.txt" ? "src/pages/robots.txt.ts" : undefined),
    });

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.kind).toBe("system-path");
    expect(conflicts[0]?.drop).toBe("robots.txt.md");
  });

  test("既定言語の slug が言語プレフィックスと衝突する", () => {
    const conflicts = detectPageConflicts([page("en"), page("hello", "en")], {
      defaultLanguage: "ja",
      systemPath: noSystemPath,
    });

    expect(conflicts.map((conflict) => conflict.kind)).toEqual(["language-prefix"]);
    expect(conflicts[0]?.subject).toBe("/en/");
  });

  test("言語が使われていなければ同じ slug でも衝突しない", () => {
    expect(
      detectPageConflicts([page("fr")], { defaultLanguage: "ja", systemPath: noSystemPath }),
    ).toHaveLength(0);
  });

  test("ドット入りの slug はシステムパスとだけ比較される", () => {
    expect(
      detectPageConflicts([page("p5.js")], { defaultLanguage: "ja", systemPath: noSystemPath }),
    ).toHaveLength(0);
  });

  test("非既定言語のページは言語プレフィックスと衝突しない", () => {
    expect(
      detectPageConflicts([page("en", "fr"), page("hello", "en")], {
        defaultLanguage: "ja",
        systemPath: noSystemPath,
      }),
    ).toHaveLength(0);
  });
});

describe("reportConflicts", () => {
  test("error はまとめて投げる", () => {
    const conflicts = detectPageConflicts([page("robots.txt")], {
      defaultLanguage: "ja",
      systemPath: () => "src/pages/robots.txt.ts",
    });

    expect(() => reportConflicts(conflicts, () => "error")).toThrow(/robots\.txt/);
  });

  test("skip は drop を返して警告する", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const conflicts = detectPageConflicts([page("robots.txt")], {
      defaultLanguage: "ja",
      systemPath: () => "src/pages/robots.txt.ts",
    });

    const dropped = reportConflicts(conflicts, () => "skip");

    expect([...dropped]).toEqual(["robots.txt.md"]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
