import { describe, expect, test } from "bun:test";
import { findLinkProblems, parseLinkTarget } from "../src/lib/content/link";

describe("parseLinkTarget", () => {
  test("1 行の slug をそのまま返す", () => {
    expect(parseLinkTarget("foo\n", "foo.ln")).toBe("foo");
  });

  test("前後の空行と空白は落とす", () => {
    expect(parseLinkTarget("\n  foo  \n\n", "foo.ln")).toBe("foo");
  });

  test("前後のスラッシュは落とす", () => {
    expect(parseLinkTarget("/foo/", "foo.ln")).toBe("foo");
  });

  test("BOM を落とす", () => {
    expect(parseLinkTarget("\uFEFFfoo", "foo.ln")).toBe("foo");
  });

  test("NFC に正規化する", () => {
    expect(parseLinkTarget("か\u3099", "foo.ln")).toBe("が");
  });

  test("空のファイルはエラー", () => {
    expect(() => parseLinkTarget("\n  \n", "foo.ln")).toThrow(/slug/);
  });

  test("2 行以上はエラー", () => {
    expect(() => parseLinkTarget("foo\nbar", "foo.ln")).toThrow(/1 行/);
  });

  test("パスはエラー", () => {
    expect(() => parseLinkTarget("dir/foo", "foo.ln")).toThrow(/slug/);
  });

  test("ブラケットはエラー", () => {
    expect(() => parseLinkTarget("[[foo]]", "foo.ln")).toThrow(/ブラケット/);
    expect(() => parseLinkTarget("[foo]", "foo.ln")).toThrow(/ブラケット/);
  });
});

describe("findLinkProblems", () => {
  const resolve = (target: string): string | undefined =>
    ["foo", "bar"].includes(target) ? `/${target}/` : undefined;

  test("移動先が実在すれば空", () => {
    expect(findLinkProblems([{ source: "old.ln", self: "old", target: "foo" }], resolve)).toEqual(
      [],
    );
  });

  test("移動先が無い", () => {
    const problems = findLinkProblems([{ source: "old.ln", self: "old", target: "nope" }], resolve);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("nope");
  });

  test("自分自身を指す", () => {
    const problems = findLinkProblems([{ source: "foo.ln", self: "foo", target: "foo" }], resolve);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("自分自身");
  });

  test("複数の問題をまとめて返す", () => {
    const problems = findLinkProblems(
      [
        { source: "a.ln", self: "a", target: "nope" },
        { source: "b.ln", self: "b", target: "b" },
      ],
      resolve,
    );
    expect(problems).toHaveLength(2);
  });
});
