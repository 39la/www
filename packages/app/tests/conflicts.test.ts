import { describe, expect, spyOn, test } from "bun:test";
import { detectPageConflicts, reportConflicts, type PageRef } from "../src/lib/routing/conflicts";

function page(slug: string): PageRef {
  return { source: `${slug}.md`, slug, url: `/${slug}/` };
}

const noSystemPath = () => undefined;

describe("detectPageConflicts", () => {
  test("システムのパスと衝突する", () => {
    const conflicts = detectPageConflicts([page("robots.txt")], {
      systemPath: (urlPath) => (urlPath === "/robots.txt" ? "src/pages/robots.txt.ts" : undefined),
    });

    expect(conflicts).toHaveLength(1);
    const conflict = conflicts[0];
    expect(conflict?.kind).toBe("system-path");
    if (conflict?.kind !== "system-path") return;
    expect(conflict.drop).toBe("robots.txt.md");
  });

  test("衝突がなければ空", () => {
    expect(detectPageConflicts([page("hello")], { systemPath: noSystemPath })).toHaveLength(0);
  });

  test("ドット入りの slug もシステムパスとだけ比較される", () => {
    expect(detectPageConflicts([page("p5.js")], { systemPath: noSystemPath })).toHaveLength(0);
  });
});

describe("reportConflicts", () => {
  test("error はまとめて投げる", () => {
    const conflicts = detectPageConflicts([page("robots.txt")], {
      systemPath: () => "src/pages/robots.txt.ts",
    });

    expect(() => reportConflicts(conflicts, () => "error")).toThrow(/robots\.txt/);
  });

  test("skip は drop を返して警告する", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const conflicts = detectPageConflicts([page("robots.txt")], {
      systemPath: () => "src/pages/robots.txt.ts",
    });

    const dropped = reportConflicts(conflicts, () => "skip");

    expect([...dropped]).toEqual(["robots.txt.md"]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
