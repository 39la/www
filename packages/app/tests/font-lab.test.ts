import { describe, expect, test } from "bun:test";
import { fontLabAsset } from "../src/lib/dev/preview/font-lab";

describe("fontLabAsset", () => {
  test("/font-lab 配下の woff2 と css を返す", () => {
    expect(fontLabAsset("/font-lab/font-lab.css")?.type).toBe("text/css; charset=utf-8");
    expect(fontLabAsset("/font-lab/hackgen-400.woff2")?.type).toBe("font/woff2");
    expect(
      fontLabAsset("/font-lab/hackgen-400.woff2")?.file.endsWith(
        "/.cache/font-lab/hackgen-400.woff2",
      ),
    ).toBe(true);
  });

  test("/font-lab 以外と配下でないパスは対象外", () => {
    expect(fontLabAsset("/font-lab/")).toBeUndefined();
    expect(fontLabAsset("/media/a.png")).toBeUndefined();
    expect(fontLabAsset("/font-lab/../secret.css")).toBeUndefined();
    expect(fontLabAsset("/font-lab/%2e%2e/secret.css")).toBeUndefined();
    expect(fontLabAsset("/font-lab/font-lab.txt")).toBeUndefined();
  });
});
