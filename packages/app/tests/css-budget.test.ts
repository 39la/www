import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { analyze } from "@projectwallace/css-analyzer";
import {
  atrules,
  colors,
  font_sizes,
  selectors,
  specificity,
  summarize_specificity,
  z_indexes,
} from "@projectwallace/css-analyzer/collectors";

const stylesRoot = path.resolve(import.meta.dir, "../src/styles");

function compose(entry: string): { text: string; files: string[] } {
  const seen = new Set<string>();
  const files: string[] = [];
  const chunks: string[] = [];

  function walk(file: string) {
    if (seen.has(file) || !fs.existsSync(file)) return;
    seen.add(file);
    files.push(path.relative(stylesRoot, file));

    const css = fs.readFileSync(file, "utf8");
    for (const match of css.matchAll(/@import\s+(?:url\()?\s*["']([^"']+)["']\s*\)?[^;]*;/g)) {
      walk(path.resolve(path.dirname(file), match[1]!));
    }
    chunks.push(css);
  }

  walk(path.join(stylesRoot, entry));
  return { text: chunks.join("\n"), files };
}

const { text: css, files } = compose("index.css");
const result = analyze(css, {
  specificity: specificity(),
  colors: colors(),
  font_sizes: font_sizes(),
  z: z_indexes(),
  selectors: selectors(),
  atrules: atrules(),
});

const complexity = summarize_specificity(result.specificity);

describe("CSS の予算", () => {
  test("index.css から辿れる CSS をすべて合成できている", () => {
    expect(files.length).toBeGreaterThan(25);
    expect(files[0]).toBe("index.css");
  });

  test("ID セレクタを使わない", () => {
    expect(complexity.sum[0], "ID セレクタが混ざっている").toBe(0);
  });

  test("詳細度は (0,3,1) を超えない", () => {
    const [ids, classes, types] = complexity.max;

    expect([ids, classes, types], "セレクタの詳細度が上がっている").toEqual([0, 3, 1]);
  });

  test("色は 97 種類を超えない", () => {
    expect(result.colors.total_unique, "色が増えている").toBeLessThanOrEqual(97);
  });

  test("font-size は 19 種類を超えない", () => {
    expect(result.font_sizes.total_unique, "font-size が増えている").toBeLessThanOrEqual(19);
  });

  test("z-index はトークン 3 種類まで", () => {
    const values = [...result.z.unique.keys()].sort();

    expect(values.length, "z-index が増えている").toBeLessThanOrEqual(3);
    for (const value of values) {
      expect(value, "z-index はトークン以外を使わない").toMatch(/^var\(--z-|^1$/);
    }
  });

  test("未知の at-rule を使わない", () => {
    const known = new Set([
      "layer",
      "import",
      "font-face",
      "media",
      "supports",
      "container",
      "keyframes",
      "view-transition",
      "starting-style",
      "position-try",
      "property",
      "scope",
    ]);

    for (const rule of result.atrules.unique.keys()) {
      expect(known, `${rule} は想定していない at-rule`).toContain(rule);
    }
  });
});
