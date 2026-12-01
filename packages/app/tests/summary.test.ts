import { describe, expect, test } from "bun:test";
import { stripBareUrls } from "../src/lib/content/summary";

describe("stripBareUrls", () => {
  test("裸の URL を落とす", () => {
    expect(stripBareUrls("https://example.com これは本文")).toBe("これは本文");
    expect(stripBareUrls("https://a.example/x https://b.example/y 本文")).toBe("本文");
  });

  test("URL が無ければそのまま", () => {
    expect(stripBareUrls("本文だけ")).toBe("本文だけ");
  });

  test("URL だけなら空文字", () => {
    expect(stripBareUrls("https://example.com/a.png")).toBe("");
  });
});
