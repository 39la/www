import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  fileStem,
  markdownTitle,
  resolveSlug,
  resolveTitle,
  sectionLabel,
} from "../src/lib/content/naming";
import {
  fallbackTitle,
  isExternalUrl,
  linkAttributes,
  normalizeUrl,
  parseWebUrl,
  sameUrl,
} from "../src/lib/links/url";
import { routeSlug, trimSlashes } from "../src/lib/routing/slug";

const SITE = "https://example.test";
const RESERVED = /[%#?]/;

describe("routeSlug", () => {
  test("予約文字を残さない", () => {
    fc.assert(
      fc.property(fc.string(), (slug) => {
        expect(routeSlug(slug)).not.toMatch(RESERVED);
      }),
    );
  });

  test("二度かけても変わらない", () => {
    fc.assert(
      fc.property(fc.string(), (slug) => {
        expect(routeSlug(routeSlug(slug))).toBe(routeSlug(slug));
      }),
    );
  });

  test("空白を残さない", () => {
    fc.assert(
      fc.property(fc.string(), (slug) => {
        expect(routeSlug(slug)).not.toMatch(/\s/);
      }),
    );
  });

  test("予約文字が無ければ入力をそのまま返す", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[^%#? ]*$/u), (slug) => {
        expect(routeSlug(slug)).toBe(slug);
      }),
    );
  });
});

describe("trimSlashes", () => {
  test("前後にスラッシュを残さない", () => {
    fc.assert(
      fc.property(fc.string(), (value) => {
        const trimmed = trimSlashes(value);

        expect(trimmed.startsWith("/")).toBe(false);
        expect(trimmed.endsWith("/")).toBe(false);
      }),
    );
  });

  test("二度かけても変わらない", () => {
    fc.assert(
      fc.property(fc.string(), (value) => {
        expect(trimSlashes(trimSlashes(value))).toBe(trimSlashes(value));
      }),
    );
  });

  test("外側に足したスラッシュは落ちる", () => {
    fc.assert(
      fc.property(fc.string(), (value) => {
        expect(trimSlashes(`/${value}/`)).toBe(trimSlashes(value));
      }),
    );
  });
});

describe("resolveSlug", () => {
  test("明示が無ければファイル名を使う", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (fallback) => {
        expect(resolveSlug(undefined, fallback)).toBe(fallback);
      }),
    );
  });

  test("明示があれば前後の空白とスラッシュを落とす", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[\w-]+$/u), (explicit) => {
        expect(resolveSlug(` ${explicit} `, "fallback")).toBe(explicit);
        expect(resolveSlug(`/${explicit}/`, "fallback")).toBe(explicit);
      }),
    );
  });
});

describe("markdownTitle", () => {
  test("見出しが無ければ undefined", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z ]*$/u), (body) => {
        expect(markdownTitle(body)).toBeUndefined();
      }),
    );
  });

  test("見出し本文をそのまま返す", () => {
    fc.assert(
      fc.property(
        fc
          .string({ minLength: 1 })
          .map((value) => value.replace(/[\r\n]/g, " ").trim())
          .filter((value) => value !== "" && !/[ \t]#/u.test(value)),
        (title) => {
          expect(markdownTitle(`# ${title}`)).toBe(title);
        },
      ),
    );
  });

  test("複数行を返さない", () => {
    fc.assert(
      fc.property(fc.string(), (body) => {
        const title = markdownTitle(body);
        if (title !== undefined) expect(title).not.toContain("\n");
      }),
    );
  });
});

describe("resolveTitle", () => {
  test("どちらも無ければ fallback", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (fallback) => {
        expect(resolveTitle({}, fallback)).toEqual({ title: fallback, fromBody: false });
      }),
    );
  });

  test("本文の見出しがあるときだけ fromBody が立つ", () => {
    fc.assert(
      fc.property(fc.string(), fc.string({ minLength: 1 }), (heading, fallback) => {
        const result = resolveTitle({ heading }, fallback);

        expect(result.fromBody).toBe(heading.trim() !== "");
        expect(result.title).not.toBe("");
      }),
    );
  });
});

describe("fileStem", () => {
  test("拡張子を落とし、最後のセグメントだけを返す", () => {
    fc.assert(
      fc.property(
        fc.array(fc.stringMatching(/^[\w-]+$/u), { minLength: 1, maxLength: 3 }),
        fc.stringMatching(/^[\w-]+$/u),
        (dirs, name) => {
          for (const separator of ["/", "\\"]) {
            const path = [...dirs, `${name}.md`].join(separator);
            expect(fileStem(path)).toBe(name);
          }
        },
      ),
    );
  });
});

describe("sectionLabel", () => {
  test("空文字を返さない", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (section) => {
        expect(sectionLabel(section)).not.toBe("");
      }),
    );
  });

  test("二度かけても変わらない", () => {
    fc.assert(
      fc.property(fc.string(), (section) => {
        expect(sectionLabel(sectionLabel(section))).toBe(sectionLabel(section));
      }),
    );
  });
});

describe("normalizeUrl", () => {
  test("二度かけても変わらない", () => {
    fc.assert(
      fc.property(fc.webUrl(), (value) => {
        const once = normalizeUrl(new URL(value));
        expect(normalizeUrl(once).href).toBe(once.href);
      }),
    );
  });

  test("ハッシュと追跡クエリを残さない", () => {
    fc.assert(
      fc.property(fc.webUrl(), fc.webUrl(), (value, tracking) => {
        const url = new URL(value);
        url.hash = "section";

        const spy = new URL(tracking);
        for (const key of spy.searchParams.keys()) url.searchParams.set(`utm_${key}`, "1");

        const normalized = normalizeUrl(url);

        expect(normalized.hash).toBe("");
        for (const key of normalized.searchParams.keys()) {
          expect(key.toLowerCase().startsWith("utm_")).toBe(false);
        }
      }),
    );
  });
});

describe("URL 判定", () => {
  test("どんな入力でも例外を投げない", () => {
    fc.assert(
      fc.property(fc.string(), (href) => {
        expect(() => parseWebUrl(href, SITE)).not.toThrow();
        expect(() => isExternalUrl(href, SITE)).not.toThrow();
        expect(() => linkAttributes(href, SITE)).not.toThrow();
      }),
    );
  });

  test("外部リンクだけが target と rel を持つ", () => {
    fc.assert(
      fc.property(fc.webUrl(), (href) => {
        const attributes = linkAttributes(href, SITE);
        const url = new URL(href);

        if (url.origin === SITE) expect(attributes).toEqual({});
        else expect(Object.keys(attributes).sort()).toEqual(["rel", "target"]);
      }),
    );
  });

  test("同一性は反射的かつ対称", () => {
    fc.assert(
      fc.property(fc.webUrl(), fc.webUrl(), (left, right) => {
        expect(sameUrl(left, left)).toBe(true);
        expect(sameUrl(left, right)).toBe(sameUrl(right, left));
      }),
    );
  });
});

describe("fallbackTitle", () => {
  test("どんな http(s) URL でも空にしない", () => {
    fc.assert(
      fc.property(fc.webUrl(), (value) => {
        expect(fallbackTitle(new URL(value))).not.toBe("");
      }),
    );
  });
});
