import { describe, expect, test } from "bun:test";
import { sectionLabel } from "../src/lib/content/sections";

describe("sectionLabel", () => {
  test("先頭の番号を落として読みやすくする", () => {
    expect(sectionLabel("02_scraps")).toBe("Scraps");
    expect(sectionLabel("01_diary")).toBe("Diary");
    expect(sectionLabel("03_tech")).toBe("Tech");
  });

  test("番号が無いセクションも扱う", () => {
    expect(sectionLabel("slashpages")).toBe("Slashpages");
    expect(sectionLabel("scripts")).toBe("Scripts");
  });

  test("空なら元の値を返す", () => {
    expect(sectionLabel("")).toBe("");
  });
});
