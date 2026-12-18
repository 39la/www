import { describe, expect, test } from "bun:test";
import { routeSlug } from "../src/slug";

describe("routeSlug", () => {
  test("URL の予約文字を全角の見た目に置き換える", () => {
    expect(routeSlug("#プロセカ")).toBe("＃プロセカ");
    expect(routeSlug("C#")).toBe("C＃");
    expect(routeSlug("100%?")).toBe("100％？");
    expect(routeSlug("[Live] 100%?")).toBe("［Live］-100％？");
  });

  test("空白は - にまとめる", () => {
    expect(routeSlug("After Effects")).toBe("After-Effects");
    expect(routeSlug("After   Effects")).toBe("After-Effects");
    expect(routeSlug("筆記用具　時計")).toBe("筆記用具-時計");
  });

  test("通常の slug は変えない", () => {
    expect(routeSlug("ふつうのページ")).toBe("ふつうのページ");
    expect(routeSlug("foo/bar")).toBe("foo/bar");
  });

  test("置換後の URL は一度のデコードでファイル名に戻る", () => {
    const slug = routeSlug("#プロセカ?");
    const path = `/${slug}/`;

    expect(encodeURI(path)).not.toMatch(/%23|%3F|%25/);
    expect(decodeURI(encodeURI(path))).toBe(path);
  });
});
