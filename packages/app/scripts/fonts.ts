/**
 * 本文で使う字だけを切り出した Web フォントを作る。
 *
 * 和文フォントは 1 ウェイト 15MB ある。丸ごと配ると初回表示が壊れるので、
 *   1. コンテンツと UI の文字を集め、
 *   2. 多くのページに出る字（common）と、ごく一部のページにしか出ない字（buckets）に分け、
 *   3. unicode-range 付きの @font-face として public/fonts に置く。
 *
 * ブラウザは unicode-range に当たる字が画面に出たときだけ、そのファイルを取りに行く。
 * buckets はページのハッシュで分ける。1 ページにしか出ない字は、そのページの
 * bucket にだけ入るので、そのページは数 KB のファイル 1 枚を足すだけで済む。
 *
 * 生成物はコンテンツ依存なので git には入れない（scripts が dev/build の前に走る）。
 * フォント源は .cache/fonts に落とす。無ければ Google Fonts のリポジトリから取る。
 * 取れなくてもビルドは止めず、OS の明朝にフォールバックする。
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import subsetFont from "subset-font";
import { glob } from "tinyglobby";
import { createIgnoreRules } from "../src/lib/content/ignore";
import { getContent, getSite, resolveContentPath } from "../src/lib/site/config";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
process.chdir(packageDir);

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const cacheDir = path.join(repoRoot, ".cache", "fonts");
const publicDir = path.join(packageDir, "public", "fonts");
const cssPath = path.join(packageDir, "src", "styles", "fonts.generated.css");

const FAMILY = "Shippori Mincho B1";
const SLUG = "shippori-mincho-b1";

/** この数以上のページに出る漢字は common に置く。common は毎ページ落ちてくる。 */
const COMMON_MIN_PAGES = 20;
/** 本文の明朝を何枚に分けるか。小さいほど 1 ファイルは軽いが、リクエストと CSS が増える。 */
const BUCKETS = 32;
/** ゴシックは見出しの字が中心なので、明朝より粗く分けてリクエストを抑える。 */
const DISPLAY_BUCKETS = 8;

/** 見出し・UI 用のゴシック。表示面に出る字だけを 1 ファイルに切る。 */
const DISPLAY = {
  family: "M PLUS 1",
  slug: "m-plus-1",
  file: "MPLUS1[wght].ttf",
  url: "https://raw.githubusercontent.com/google/fonts/main/ofl/mplus1/MPLUS1%5Bwght%5D.ttf",
  axes: { wght: { min: 400, max: 700, default: 700 } },
};

const SOURCES = [
  {
    weight: 400,
    file: "ShipporiMinchoB1-Regular.ttf",
    url: "https://raw.githubusercontent.com/google/fonts/main/ofl/shipporiminchob1/ShipporiMinchoB1-Regular.ttf",
  },
  {
    weight: 700,
    file: "ShipporiMinchoB1-Bold.ttf",
    url: "https://raw.githubusercontent.com/google/fonts/main/ofl/shipporiminchob1/ShipporiMinchoB1-Bold.ttf",
  },
] as const;

const DEFAULT_INCLUDE: Record<string, string[]> = {
  markdown: ["**/*.{md,mdx}"],
  cosense: ["**/*.csn"],
  link: ["**/*.ln"],
};

interface Group {
  name: string;
  codepoints: number[];
}

interface Page {
  /** ページを分けるための相対パス。 */
  id: string;
  chars: Set<number>;
  /** 見出し・タイトル・ラベルなど、ゴシックで描く字。 */
  display: Set<number>;
}

function sha256(value: string | Uint8Array): string {
  return new Bun.CryptoHasher("sha256").update(value).digest("hex");
}

function isCjk(cp: number): boolean {
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0xf900 && cp <= 0xfaff)
  );
}

function isCore(cp: number): boolean {
  return (
    (cp >= 0x20 && cp <= 0x7e) ||
    (cp >= 0x3041 && cp <= 0x3096) ||
    (cp >= 0x30a1 && cp <= 0x30fa) ||
    (cp >= 0x30fb && cp <= 0x30ff) ||
    (cp >= 0x3000 && cp <= 0x303f) ||
    (cp >= 0x2000 && cp <= 0x206f) ||
    (cp >= 0xff00 && cp <= 0xffef) ||
    (cp >= 0x00a0 && cp <= 0x024f) ||
    (cp >= 0x2100 && cp <= 0x27bf)
  );
}

/** 見出し・タイトル・ラベルに出る字を集める。ゴシックのサブセット用。 */
function collectDisplayText(text: string, file: string, display: Set<number>): void {
  const add = (value: string): void => {
    for (const ch of value) {
      const cp = ch.codePointAt(0);
      if (cp !== undefined) display.add(cp);
    }
  };

  // ファイル名はページタイトルの既定値。
  add(path.basename(file).replace(/\.(?:md|mdx|csn|ln)$/i, ""));

  const frontmatter = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const title = frontmatter?.[1].match(/^title:\s*["']?(.+?)["']?\s*$/m);
  if (title) add(title[1]);

  for (const match of text.matchAll(/^#{1,6}\s+(.+)$/gm)) add(match[1]);
  for (const match of text.matchAll(/^>\s*\[!([^\]]+)\]\s*(.*)$/gm)) {
    add(match[1]);
    add(match[2]);
  }
  for (const match of text.matchAll(/^:::\s*(\S+)/gm)) add(match[1]);
  for (const match of text.matchAll(/^\s*\[\*{1,6}\s+([^\]]+)\]/gm)) add(match[1]);

  // Markdown の表ヘッダーは th にそのまま出る。
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length - 1; index++) {
    const row = lines[index];
    const rule = lines[index + 1];
    if (
      /^\s*\|.*\|\s*$/.test(row) &&
      /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(rule)
    ) {
      for (const cell of row.split("|")) add(cell);
    }
  }

  // CSN は 1 行目がタイトル。`.ln` は移動先の名前だけを持つ。
  const first = text.split(/\r?\n/).find((line) => line.trim() && !line.startsWith("---"));
  if (first)
    add(
      first
        .trim()
        .replace(/^\[?\*+\s*/, "")
        .replace(/\]$/, ""),
    );
}

/** コンテンツのページと、UI の文字を集める。 */
async function collect(): Promise<{
  pages: Page[];
  uiChars: Set<number>;
  files: number;
}> {
  const pages: Page[] = [];
  const uiChars = new Set<number>();

  for (const source of getContent().sources) {
    const root = resolveContentPath(source.dir);
    if (!existsSync(root)) continue;

    const rules = await createIgnoreRules(root, source.ignoreFiles, source.ignore ?? []);
    const include =
      source.include && source.include.length > 0
        ? source.include
        : (source.formats ?? ["markdown", "cosense", "link"]).flatMap(
            (format) => DEFAULT_INCLUDE[format] ?? [],
          );

    const matches = await glob(include, {
      cwd: root,
      absolute: true,
      onlyFiles: true,
      dot: true,
      followSymbolicLinks: false,
      caseSensitiveMatch: false,
      ignore: rules.globIgnore,
    });

    for (const file of matches) {
      const relative = path.relative(root, file).split(path.sep).join("/");
      if (rules.ignores(relative)) continue;

      const text = await readFile(file, "utf8");
      const chars = new Set<number>();
      for (const ch of text) {
        const cp = ch.codePointAt(0);
        if (cp !== undefined) chars.add(cp);
      }
      const display = new Set<number>();
      collectDisplayText(text, file, display);
      pages.push({ id: `${source.name}/${relative}`, chars, display });
    }
  }

  // UI の文言は毎ページ出るので、コンテンツに無くても common に入れる。
  // コメントまで拾うと使わない漢字で common が膨らむので、先に落とす。
  for (const file of await glob("src/**/*.{astro,ts,tsx,js,mdx}", {
    cwd: packageDir,
    absolute: true,
  })) {
    const source = (await readFile(file, "utf8"))
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/\/\/[^\n]*/g, " ");
    for (const ch of source) {
      const cp = ch.codePointAt(0);
      if (cp !== undefined && cp > 0x7f) uiChars.add(cp);
    }
  }

  const site = getSite();
  for (const ch of `${site.name} ${site.description ?? ""}`) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) uiChars.add(cp);
  }

  return { pages, uiChars, files: pages.length };
}

/** ページを均等な枚数に割る。同じページの字は同じ bucket に集まる。 */
function pageBucket(id: string, count: number): number {
  let hash = 0;
  for (const ch of id) hash = (Math.imul(hash, 31) + ch.codePointAt(0)!) >>> 0;
  return hash % count;
}

/** 残りの字を、ページのまとまり（bucket）へ割り当てる。 */
function bucketize(
  pages: Page[],
  rest: Set<number>,
  df: Map<number, number>,
  charsOf: (page: Page) => Set<number>,
  prefix: string,
  count: number,
): Group[] {
  const buckets: Set<number>[] = Array.from({ length: count }, () => new Set());
  const byDf = [...rest].sort((a, b) => (df.get(b) ?? 0) - (df.get(a) ?? 0));
  const bucketOf = new Map(pages.map((page) => [page.id, pageBucket(page.id, count)]));

  for (const cp of byDf) {
    const votes = new Map<number, number>();
    for (const page of pages) {
      if (!charsOf(page).has(cp)) continue;
      const bucket = bucketOf.get(page.id)!;
      votes.set(bucket, (votes.get(bucket) ?? 0) + 1);
    }

    let best = 0;
    let bestVotes = -1;
    for (const [bucket, count] of votes) {
      if (count > bestVotes || (count === bestVotes && buckets[bucket].size < buckets[best].size)) {
        best = bucket;
        bestVotes = count;
      }
    }
    buckets[best].add(cp);
  }

  return buckets
    .map((bucket, index) => ({
      name: `${prefix}${String(index).padStart(2, "0")}`,
      codepoints: [...bucket].sort((a, b) => a - b),
    }))
    .filter((group) => group.codepoints.length > 0);
}

/** 本文用の明朝。common（毎ページ）とページ単位の buckets に分ける。 */
function split(pages: Page[], uiChars: Set<number>): Group[] {
  const df = new Map<number, number>();
  for (const page of pages) for (const cp of page.chars) df.set(cp, (df.get(cp) ?? 0) + 1);

  const common = new Set<number>();
  const rest = new Set<number>();

  // かな・欧文・約物は、コンテンツに出てこなくても常に持つ（動的な文言のため）。
  for (let cp = 0x20; cp <= 0x7e; cp++) common.add(cp);
  for (let cp = 0x3041; cp <= 0x3096; cp++) common.add(cp);
  for (let cp = 0x30a1; cp <= 0x30fa; cp++) common.add(cp);
  for (let cp = 0x30fb; cp <= 0x30ff; cp++) common.add(cp);
  for (let cp = 0x3000; cp <= 0x303f; cp++) common.add(cp);

  for (const cp of df.keys()) {
    if (isCore(cp)) common.add(cp);
    else if (isCjk(cp)) {
      if ((df.get(cp) ?? 0) >= COMMON_MIN_PAGES || uiChars.has(cp)) common.add(cp);
      else rest.add(cp);
    }
    // CJK 以外（絵文字・韓国語・アラビア語など）はフォントに無いことも多いので
    // @font-face に含めない。ブラウザが OS のフォントで描く。
  }
  for (const cp of uiChars) if (isCjk(cp)) common.add(cp);

  return [
    { name: "common", codepoints: [...common].sort((a, b) => a - b) },
    ...bucketize(pages, rest, df, (page) => page.chars, "b", BUCKETS),
  ];
}

/** 見出し・UI 用のゴシック。common とページ単位の buckets に分ける。 */
function splitDisplay(pages: Page[], uiChars: Set<number>): Group[] {
  const df = new Map<number, number>();
  for (const page of pages) for (const cp of page.display) df.set(cp, (df.get(cp) ?? 0) + 1);

  const common = new Set<number>();
  for (let cp = 0x20; cp <= 0x7e; cp++) common.add(cp);
  for (let cp = 0x3041; cp <= 0x3096; cp++) common.add(cp);
  for (let cp = 0x30a1; cp <= 0x30fa; cp++) common.add(cp);
  for (let cp = 0x30fb; cp <= 0x30ff; cp++) common.add(cp);
  for (let cp = 0x3000; cp <= 0x303f; cp++) common.add(cp);
  // フッターの著作表示と外部リンクの矢印。
  common.add(0x00a9);
  common.add(0x2197);

  // サイト名は全ページのヘッダーに出る。
  const site = getSite();
  for (const ch of `${site.name} ${site.description ?? ""}`) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) common.add(cp);
  }

  for (const cp of df.keys()) {
    if (isCore(cp)) common.add(cp);
    else if ((df.get(cp) ?? 0) >= COMMON_MIN_PAGES) common.add(cp);
  }
  // UI のラベルはコンテンツの見出しに出てこないことがある（目次・関連ページなど）。
  for (const cp of uiChars) common.add(cp);

  const rest = new Set([...df.keys()].filter((cp) => !common.has(cp)));

  return [
    { name: "d-common", codepoints: [...common].sort((a, b) => a - b) },
    ...bucketize(pages, rest, df, (page) => page.display, "d", DISPLAY_BUCKETS),
  ];
}

/** CSS の unicode-range にする。連続する符号位置はまとめる。 */
function toUnicodeRange(codepoints: number[]): string {
  const sorted = [...codepoints].sort((a, b) => a - b);
  const runs: string[] = [];
  const hex = (cp: number): string => cp.toString(16).toUpperCase().padStart(4, "0");

  let start = sorted[0];
  let prev = start;
  const push = (): void => {
    runs.push(start === prev ? `U+${hex(start)}` : `U+${hex(start)}-${hex(prev)}`);
  };

  for (const cp of sorted.slice(1)) {
    if (cp === prev + 1) {
      prev = cp;
      continue;
    }
    push();
    start = cp;
    prev = cp;
  }
  push();
  return runs.join(", ");
}

async function ensureSource(file: string, url: string): Promise<string> {
  const cached = path.join(cacheDir, file);
  if (existsSync(cached)) return cached;

  console.log(`[fonts] ${file} を取得中…`);
  await download(url, cached);
  return cached;
}

async function download(url: string, destination: string): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 1_000_000) throw new Error(`${buffer.length} bytes しかない`);

  await mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.tmp`;
  await writeFile(temporary, buffer);
  await rename(temporary, destination);
}

/** CSS が参照しているフォントがすべて存在するか。 */
async function targetsExist(css: string): Promise<boolean> {
  for (const [, url] of css.matchAll(/url\("(\/fonts\/[^"]+)"\)/g)) {
    if (!existsSync(path.join(packageDir, "public", url))) return false;
  }
  return true;
}

/** 既存の generated CSS が今の文字集合と一致し、参照先も揃っていれば作り直さない。 */
async function isFresh(hash: string): Promise<boolean> {
  if (!existsSync(cssPath)) return false;

  const css = await readFile(cssPath, "utf8");
  if (!css.includes(`charset:${hash}`)) return false;
  return targetsExist(css);
}

interface DisplayRule {
  group: Group;
  file: string;
}

function renderCss(
  hash: string,
  rules: { weight: number; group: Group; file: string }[],
  displayRules: DisplayRule[],
): string {
  const header = [
    `/* Generated by scripts/fonts.ts. Do not edit. charset:${hash} */`,
    `/* ${FAMILY} — SIL Open Font License 1.1. See /fonts/OFL.txt */`,
    `/* ${DISPLAY.family} — SIL Open Font License 1.1. See /fonts/OFL-MPLUS1.txt */`,
    "",
  ];

  const faces = rules.map(({ weight, group, file }) =>
    [
      "@font-face {",
      `  font-family: "${FAMILY}";`,
      "  font-style: normal;",
      `  font-weight: ${weight};`,
      "  font-display: swap;",
      `  src: url("/fonts/${file}") format("woff2");`,
      `  unicode-range: ${toUnicodeRange(group.codepoints)};`,
      "}",
      "",
    ].join("\n"),
  );

  const display = displayRules.map(({ group, file }) =>
    [
      "@font-face {",
      `  font-family: "${DISPLAY.family}";`,
      "  font-style: normal;",
      "  font-weight: 400 700;",
      "  font-display: swap;",
      `  src: url("/fonts/${file}") format("woff2");`,
      `  unicode-range: ${toUnicodeRange(group.codepoints)};`,
      "}",
      "",
    ].join("\n"),
  );

  return [...header, ...display, ...faces].join("\n");
}

async function removeStale(keep: Set<string>): Promise<void> {
  if (!existsSync(publicDir)) return;
  for (const file of await readdir(publicDir)) {
    if (file === "OFL.txt" || file === "OFL-MPLUS1.txt") continue;
    if (keep.has(file)) continue;
    await rm(path.join(publicDir, file), { force: true });
  }
}

/** 見出し・UI 用の M PLUS 1。common とページ単位の buckets を切る。 */
async function generateDisplay(groups: Group[]): Promise<{ rules: DisplayRule[]; bytes: number }> {
  const buffer = Buffer.from(await readFile(await ensureSource(DISPLAY.file, DISPLAY.url)));
  const rules: DisplayRule[] = [];
  let bytes = 0;

  for (const group of groups) {
    const text = String.fromCodePoint(...group.codepoints);
    const subset = Buffer.from(
      await subsetFont(buffer, text, {
        targetFormat: "woff2",
        variationAxes: DISPLAY.axes,
      } as Parameters<typeof subsetFont>[2]),
    );

    const file = `${DISPLAY.slug}-${group.name}.${sha256(subset).slice(0, 8)}.woff2`;
    await writeFile(path.join(publicDir, file), subset);
    rules.push({ group, file });
    bytes += subset.length;
  }

  return { rules, bytes };
}

async function generate(): Promise<void> {
  const { pages, uiChars, files } = await collect();
  const groups = split(pages, uiChars);
  const displayGroups = splitDisplay(pages, uiChars);
  const hash = sha256(
    [
      "v4",
      ...groups.map((group) => `${group.name}:${group.codepoints.join(",")}`),
      ...displayGroups.map((group) => `${group.name}:${group.codepoints.join(",")}`),
    ].join("|"),
  ).slice(0, 16);

  if (await isFresh(hash)) {
    console.log(
      `[fonts] 変更なし（明朝 ${groups[0].codepoints.length} + ${groups.length - 1} 枚 / ゴシック ${displayGroups[0].codepoints.length} + ${displayGroups.length - 1} 枚）`,
    );
    return;
  }

  console.log(
    `[fonts] ${files} ページ → 明朝 common ${groups[0].codepoints.length} 字 + ${groups.length - 1} 枚 / ゴシック common ${displayGroups[0].codepoints.length} 字 + ${displayGroups.length - 1} 枚`,
  );

  await mkdir(publicDir, { recursive: true });

  const rules: { weight: number; group: Group; file: string }[] = [];
  const keep = new Set<string>();

  let displayRules: DisplayRule[] = [];
  try {
    const display = await generateDisplay(displayGroups);
    displayRules = display.rules;
    for (const rule of displayRules) keep.add(rule.file);
    console.log(
      `[fonts] ${DISPLAY.family}: ${(display.bytes / 1024 / 1024).toFixed(2)}MB / ${displayRules.length} 枚`,
    );
  } catch (error) {
    console.warn(`[fonts] M PLUS 1 を作れませんでした。OS のゴシックで組みます: ${String(error)}`);
  }

  try {
    for (const source of SOURCES) {
      const buffer = Buffer.from(await readFile(await ensureSource(source.file, source.url)));
      let bytes = 0;

      for (const group of groups) {
        const text = String.fromCodePoint(...group.codepoints);
        const subset = Buffer.from(await subsetFont(buffer, text, { targetFormat: "woff2" }));
        const digest = sha256(subset).slice(0, 8);
        const file = `${SLUG}-${source.weight}-${group.name}.${digest}.woff2`;

        await writeFile(path.join(publicDir, file), subset);
        keep.add(file);
        rules.push({ weight: source.weight, group, file });
        bytes += subset.length;
      }

      console.log(
        `[fonts] ${source.weight}: ${(bytes / 1024 / 1024).toFixed(2)}MB / ${groups.length} 枚`,
      );
    }
  } catch (error) {
    if (existsSync(cssPath) && (await targetsExist(await readFile(cssPath, "utf8")))) {
      console.warn(`[fonts] 明朝を作れませんでした。既存の生成物を使います: ${String(error)}`);
      return;
    }

    console.warn(`[fonts] 明朝を作れませんでした。OS の明朝で組みます: ${String(error)}`);
    await writeFile(
      cssPath,
      "/* Generated by scripts/fonts.ts. charset:fallback */\n/* フォント源を取得できなかった。システムの明朝で組む。 */\n",
    );
    return;
  }

  await removeStale(keep);
  await writeFile(cssPath, renderCss(hash, rules, displayRules));
  console.log(`[fonts] ${path.relative(packageDir, cssPath)} を更新`);
}

await generate();
