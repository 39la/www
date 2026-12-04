import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";

const stylesRoot = path.resolve(import.meta.dir, "../src/styles");

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return full.endsWith(".css") ? [full] : [];
  });
}

function stripComments(css: string) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function variables(css: string) {
  return [...css.matchAll(/var\((--[-\w]+)/g)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );
}

const css = new Map(
  walk(stylesRoot).map((file) => [
    path.relative(stylesRoot, file).split(path.sep).join("/"),
    stripComments(fs.readFileSync(file, "utf8")),
  ]),
);

function cssFile(name: string): string {
  const value = css.get(name);
  if (value === undefined) throw new Error(`${name} がありません`);
  return value;
}

const LAYERS = ["reset", "base", "patterns", "palette", "components", "override"];

test("レイヤー順は index.css だけが決める", () => {
  const match = cssFile("index.css").match(/@layer\s+([^;]+);/);
  const order = (match?.[1] ?? "").split(",").map((name) => name.trim());
  expect(order).toEqual(LAYERS);

  for (const [file, text] of css) {
    for (const match of text.matchAll(/@layer\s+([\w-]+)/g)) {
      const layer = match[1];
      if (layer === undefined) continue;
      expect(LAYERS, `${file} が未宣言のレイヤー ${layer} を使っている`).toContain(layer);
    }
  }
});

test("base は自分の契約だけを読む", () => {
  const contract = new Set(
    [...cssFile("base.css").matchAll(/(--[-\w]+)\s*:/g)].flatMap((match) =>
      match[1] === undefined ? [] : [match[1]],
    ),
  );
  // フローの距離は flow.css が要素ごとに --flow-space を差し替えて読む。
  contract.add("--flow-space");

  for (const [file, text] of css) {
    if (!file.startsWith("base.css")) continue;
    const outside = variables(text).filter((name) => !contract.has(name));
    expect(outside, `${file} が契約外のトークンを読んでいる`).toEqual([]);
  }
});

test("生のパレット値は palette/ の外から読まない", () => {
  const raw = /^--(rp|ct|co|bt)-/;
  for (const [file, text] of css) {
    if (file.startsWith("palette/")) continue;
    const leaked = variables(text).filter((name) => raw.test(name));
    expect(leaked, `${file} がパレットの生値を読んでいる`).toEqual([]);
  }
});

test("palette/ は base と UI のトークンを読まない", () => {
  const ui =
    /^--(topbar|brand|control|label|index|card|preview|toc|astro-code)-|^--line-(dot|text|hover|guide|indent|gutter)-/;
  for (const [file, text] of css) {
    if (!file.startsWith("palette/")) continue;
    const leaked = variables(text).filter((name) => ui.test(name));
    expect(leaked, `${file} が上位のUIトークンを読んでいる`).toEqual([]);
  }
});

test("!important は base の印刷・モーションと reset の [hidden] だけ", () => {
  for (const [file, text] of css) {
    if (file === "base.css") continue;
    // [hidden] は reset の一部なので例外的に許す。
    const rest = file === "reset.css" ? text.replace(/\[hidden\]\s*\{[^}]*\}/, "") : text;
    expect(rest.includes("!important"), `${file} が !important を使っている`).toBe(false);
  }
});

test("reset / base / patterns / palette はレイヤーを持たず、読み込み側で付ける", () => {
  const layered = [
    "reset.css",
    "base.css",
    "patterns.css",
    "palette/index.css",
    "palette/rosepine.css",
  ];
  for (const file of layered) {
    expect(css.get(file), `${file} が @layer を持っている`).not.toMatch(/@layer/);
  }
  // palette/index.css は index.css から layer(palette) で読まれる。
  // 中でさらに layer() を付けると子レイヤーができ、同じ層の既定値に負ける。
  expect(
    cssFile("palette/index.css"),
    "palette/index.css がレイヤーを二重に付けている",
  ).not.toMatch(/layer\(/);
  const entry = cssFile("index.css");
  for (const layer of ["reset", "base", "patterns", "palette"]) {
    expect(entry, `index.css が ${layer} を layer() で読んでいない`).toContain(`layer(${layer})`);
  }
});

test("font-size / font-weight は base の契約だけを使う", () => {
  for (const [file, text] of css) {
    if (file === "base.css" || file === "fonts.generated.css") continue;
    for (const match of text.matchAll(/font-size:\s*([^;]+);/g)) {
      const value = match[1]?.trim() ?? "";
      expect(
        value.startsWith("var(") || /^\d+(?:\.\d+)?%$/.test(value),
        `${file} が生の font-size を書いている`,
      ).toBe(true);
    }
    for (const match of text.matchAll(/font-weight:\s*([^;]+);/g)) {
      expect(
        match[1]?.includes("var(--font-weight-") ?? false,
        `${file} が生の font-weight を書いている`,
      ).toBe(true);
    }
  }
});

test("色は palette/ の外で定義しない", () => {
  const rawColor =
    /(?<!color-mix\(in )\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|light-dark)\(|#[0-9a-fA-F]{3,8}\b/;
  for (const [file, text] of css) {
    if (file.startsWith("palette/") || file === "fonts.generated.css") continue;
    expect(text, `${file} が palette の外で色を定義している`).not.toMatch(rawColor);
  }
});

test("base はプロジェクト固有のクラス・属性を読まない", () => {
  const text = cssFile("base.css");
  const classes = new Set(
    [...text.matchAll(/\.([a-z][\w-]*)/g)].flatMap((match) =>
      match[1] === undefined ? [] : [match[1]],
    ),
  );
  expect([...classes].sort(), "base.css が固有クラスを読んでいる").toEqual([]);
  expect(text, "base.css が data-* を読んでいる").not.toMatch(/\[data-/);
});
