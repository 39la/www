import { describe, expect, test } from "bun:test";
import {
  createVisibilityResolver,
  normalizeVisibility,
  resolveVisibilityScopes,
} from "@saqula/astro-visibility";

describe("normalizeVisibility", () => {
  test("build: false は index と links を閉じる", () => {
    const visibility = normalizeVisibility({
      build: false,
      index: true,
      noindex: false,
      links: "resolve",
    });

    expect(visibility).toMatchObject({
      build: false,
      index: false,
      links: "missing",
    });
  });
});

describe("resolveVisibilityScopes", () => {
  test("キー単位でマージする", () => {
    const { visibility } = resolveVisibilityScopes([
      { visibility: { noindex: true } },
      { visibility: { index: false } },
    ]);

    expect(visibility.noindex).toBe(true);
    expect(visibility.index).toBe(false);
    expect(visibility.links).toBe("resolve");
  });

  test("build: false の派生は最後に一度だけ解決する", () => {
    const inherited = resolveVisibilityScopes([{ visibility: { build: false } }]);
    expect(inherited.visibility.links).toBe("missing");

    const restored = resolveVisibilityScopes([{ visibility: { build: false } }], { build: true });
    expect(restored.visibility.build).toBe(true);
    expect(restored.visibility.links).toBe("resolve");
    expect(restored.visibility.index).toBe(true);
  });

  test("明示された noindex は build: true に戻しても残る", () => {
    const { visibility } = resolveVisibilityScopes(
      [{ visibility: { build: false, noindex: true } }],
      { build: true },
    );

    expect(visibility.build).toBe(true);
    expect(visibility.noindex).toBe(true);
  });

  test("locked のキーはページから上書きできない", () => {
    const result = resolveVisibilityScopes([{ visibility: { build: false }, locked: true }], {
      build: true,
      index: true,
    });

    expect(result.visibility.build).toBe(false);
    expect(result.visibility.index).toBe(false);
    expect(result.ignored).toEqual(["build"]);
  });

  test("locked でも同じ値なら無視しない", () => {
    const result = resolveVisibilityScopes([{ visibility: { noindex: true }, locked: true }], {
      noindex: true,
    });

    expect(result.visibility.noindex).toBe(true);
    expect(result.ignored).toEqual([]);
  });
});

describe("createVisibilityResolver", () => {
  const resolver = createVisibilityResolver({
    presets: {
      unlisted: { build: true, index: false, noindex: true },
      private: { build: false },
    },
    rules: [
      { source: "notes", dir: "diary", preset: "private", locked: true },
      { source: "notes", match: "diary/public-*.md", preset: "unlisted" },
      { match: "**/*.en.md", visibility: { noindex: true } },
    ],
  });

  test("dir はサブツリーだけに一致する", () => {
    const diary = resolver.resolve({ source: "notes", path: "diary/2024-01.md" });
    const diary2 = resolver.resolve({ source: "notes", path: "diary2/2024-01.md" });

    expect(diary.visibility.build).toBe(false);
    expect(diary2.visibility.build).toBe(true);
  });

  test("source 指定が一致しないルールは適用しない", () => {
    const other = resolver.resolve({ source: "docs", path: "diary/2024-01.md" });
    expect(other.visibility.build).toBe(true);
  });

  test("後ろのルールが前のルールを上書きする", () => {
    const exception = resolver.resolve({ source: "notes", path: "diary/public-2024.md" });

    // build は locked されていないので公開に戻り、unlisted の noindex は残る。
    expect(exception.visibility.build).toBe(true);
    expect(exception.visibility.noindex).toBe(true);
    expect(exception.visibility.index).toBe(false);
  });

  test("ページの上書きはロックされたキーだけ無視する", () => {
    const result = resolver.resolve({
      source: "notes",
      path: "diary/private.md",
      page: { build: true, index: true },
    });

    expect(result.visibility.build).toBe(false);
    expect(result.visibility.index).toBe(false);
    expect(result.ignored).toEqual(["build"]);
  });

  test("source 既定値はパスルールより下位", () => {
    const result = resolver.resolve({
      source: "notes",
      path: "public/foo.md",
      sourceDefault: { noindex: true },
    });

    expect(result.visibility.noindex).toBe(true);
  });

  test("match は gitignore と同じく任意の深さに一致する", () => {
    const result = resolver.resolve({ source: "notes", path: "deep/foo.en.md" });
    expect(result.visibility.noindex).toBe(true);
  });

  test("preset の上に visibility を重ねる", () => {
    const presetResolver = createVisibilityResolver({
      presets: { base: { noindex: true, index: false } },
      rules: [{ dir: "x", preset: "base", visibility: { index: true } }],
    });

    const result = presetResolver.resolve({ source: "notes", path: "x/foo.md" });
    expect(result.visibility.noindex).toBe(true);
    expect(result.visibility.index).toBe(true);
  });

  test("default は source 既定より下位", () => {
    const defaultResolver = createVisibilityResolver({ default: { noindex: true } });
    const result = defaultResolver.resolve({
      source: "notes",
      path: "foo.md",
      sourceDefault: { noindex: false },
    });

    expect(result.visibility.noindex).toBe(false);
  });

  test("NFC / NFD の違いを吸収する", () => {
    const unicodeResolver = createVisibilityResolver({
      rules: [{ dir: "café", preset: "private" }],
      presets: { private: { build: false } },
    });

    const result = unicodeResolver.resolve({
      source: "notes",
      path: "cafe\u0301/foo.md",
    });

    expect(result.visibility.build).toBe(false);
  });
});
