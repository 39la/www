import { describe, expect, test } from "bun:test";
import { cosenseTitle } from "@saqula/content/cosense";
import { markdownTitle, resolveSlug, resolveTitle } from "../src/lib/content/naming";

describe("markdownTitle", () => {
  test("最初の h1 を返す", () => {
    expect(markdownTitle(["# 見出し", "", "本文", "# 次"].join("\n"))).toBe("見出し");
  });

  test("h1 が無ければ undefined", () => {
    expect(markdownTitle(["## h2", "### h3"].join("\n"))).toBeUndefined();
  });

  test("h1 より前の h2 は読み飛ばす", () => {
    expect(markdownTitle(["## 前書き", "# 本題"].join("\n"))).toBe("本題");
  });

  test("閉じ # を落とし、語尾の # は残す", () => {
    expect(markdownTitle("# 見出し ###")).toBe("見出し");
    expect(markdownTitle("# C#")).toBe("C#");
  });

  test("3 文字までのインデントを許す", () => {
    expect(markdownTitle("   # 見出し")).toBe("見出し");
  });

  test("コードブロックの中の # は見出しにしない", () => {
    const body = ["```md", "# コード中の見出し", "```", "", "# 本文の見出し"].join("\n");

    expect(markdownTitle(body)).toBe("本文の見出し");
  });

  test("情報文字列付きの閉じ行ではコードブロックを閉じない", () => {
    const body = ["```md", "```js", "# コード中の見出し", "```", "# 本文の見出し"].join("\n");

    expect(markdownTitle(body)).toBe("本文の見出し");
  });

  test("空の見出しは無視する", () => {
    expect(markdownTitle("#   \n# 実体")).toBe("実体");
  });
});

describe("resolveTitle", () => {
  test("本文の見出しが frontmatter より強い", () => {
    expect(resolveTitle({ heading: "本文", frontmatterTitle: "fm" }, "file")).toEqual({
      title: "本文",
      fromBody: true,
    });
  });

  test("見出しが無ければ frontmatter", () => {
    expect(resolveTitle({ frontmatterTitle: "fm" }, "file")).toEqual({
      title: "fm",
      fromBody: false,
    });
  });

  test("どちらも無ければファイル名", () => {
    expect(resolveTitle({}, "file")).toEqual({ title: "file", fromBody: false });
  });

  test("空白だけの値は使わない", () => {
    expect(resolveTitle({ heading: "  ", frontmatterTitle: " " }, "file")).toEqual({
      title: "file",
      fromBody: false,
    });
  });
});

describe("cosenseTitle", () => {
  test("1 行目をタイトルにする", () => {
    expect(cosenseTitle(["見出し", "\t本文"].join("\n"))).toBe("見出し");
  });

  test("1 行目が空なら undefined", () => {
    expect(cosenseTitle("")).toBeUndefined();
  });
});

describe("resolveSlug", () => {
  test("frontmatter がファイル名より強い", () => {
    expect(resolveSlug("from-fm", "from-file")).toBe("from-fm");
  });

  test("前後のスラッシュは落とす", () => {
    expect(resolveSlug("/from-fm/", "from-file")).toBe("from-fm");
  });

  test("無ければファイル名", () => {
    expect(resolveSlug(undefined, "from-file")).toBe("from-file");
    expect(resolveSlug("  ", "from-file")).toBe("from-file");
  });
});
