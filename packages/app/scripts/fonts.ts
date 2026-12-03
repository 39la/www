import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import subsetFont from "subset-font";
import { glob } from "tinyglobby";
import { listContentFiles } from "../src/lib/content/files";
import { getSite } from "../src/lib/site/config";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const cacheDir = path.join(repoRoot, ".cache", "fonts");
const publicDir = path.join(packageDir, "public", "fonts");
const cssPath = path.join(packageDir, "src", "styles", "fonts.generated.css");
const manifestPath = path.join(cacheDir, "manifest.json");
const PIPELINE_VERSION = "v5";

export type GlyphSet = "body" | "display";

interface VariationAxes {
  [axis: string]: { min: number; max: number; default: number };
}

interface FontSource {
  label: string;
  weight: string;
  file: string;
  url: string;
  axes?: VariationAxes;
}

export interface FamilyPlan {
  key: string;
  family: string;
  slug: string;
  glyphs: GlyphSet;
  buckets: number;
  commonMinPages: number;
  extraCommon: number[];
  sources: FontSource[];
  licenses: string[];
}

export interface Page {
  id: string;
  body: Set<number>;
  display: Set<number>;
}

export interface Group {
  name: string;
  codepoints: number[];
}

interface Face {
  group: Group;
  file: string;
  weight: string;
}

interface FamilyState {
  hash: string;
  faces: Face[];
}

interface Manifest {
  version: string;
  families: Record<string, FamilyState>;
}

const CORE_RANGES: [number, number][] = [
  [0x20, 0x7e],
  [0x3041, 0x3096],
  [0x30a1, 0x30fa],
  [0x30fb, 0x30ff],
  [0x3000, 0x303f],
];

const EXTRA_RANGES: [number, number][] = [
  [0x2000, 0x206f],
  [0xff00, 0xffef],
  [0x00a0, 0x024f],
  [0x2100, 0x27bf],
];

const FAMILIES: FamilyPlan[] = [
  {
    key: "mincho",
    family: "Shippori Mincho B1",
    slug: "shippori-mincho-b1",
    glyphs: "body",
    buckets: 32,
    commonMinPages: 20,
    extraCommon: [],
    licenses: ["OFL.txt"],
    sources: [
      {
        label: "400",
        weight: "400",
        file: "ShipporiMinchoB1-Regular.ttf",
        url: "https://raw.githubusercontent.com/google/fonts/main/ofl/shipporiminchob1/ShipporiMinchoB1-Regular.ttf",
      },
      {
        label: "700",
        weight: "700",
        file: "ShipporiMinchoB1-Bold.ttf",
        url: "https://raw.githubusercontent.com/google/fonts/main/ofl/shipporiminchob1/ShipporiMinchoB1-Bold.ttf",
      },
    ],
  },
  {
    key: "display",
    family: "M PLUS 1",
    slug: "m-plus-1",
    glyphs: "display",
    buckets: 8,
    commonMinPages: 20,
    extraCommon: [0x00a9, 0x2197],
    licenses: ["OFL-MPLUS1.txt"],
    sources: [
      {
        label: "400-700",
        weight: "400 700",
        file: "MPLUS1[wght].ttf",
        url: "https://raw.githubusercontent.com/google/fonts/main/ofl/mplus1/MPLUS1%5Bwght%5D.ttf",
        axes: { wght: { min: 400, max: 700, default: 700 } },
      },
    ],
  },
];

function sha256(value: string | Uint8Array): string {
  return new Bun.CryptoHasher("sha256").update(value).digest("hex");
}

function inRanges(cp: number, ranges: [number, number][]): boolean {
  return ranges.some(([from, to]) => cp >= from && cp <= to);
}

export function isCjk(cp: number): boolean {
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0xf900 && cp <= 0xfaff)
  );
}

export function isCore(cp: number): boolean {
  return inRanges(cp, CORE_RANGES) || inRanges(cp, EXTRA_RANGES);
}

function addCore(target: Set<number>): void {
  for (const [from, to] of CORE_RANGES) {
    for (let cp = from; cp <= to; cp++) target.add(cp);
  }
}

export function collectDisplayText(text: string, file: string, display: Set<number>): void {
  const add = (value: string): void => {
    for (const ch of value) {
      const cp = ch.codePointAt(0);
      if (cp !== undefined) display.add(cp);
    }
  };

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

  const body = frontmatter ? text.slice(frontmatter[0].length) : text;
  const first = body.split(/\r?\n/).find((line) => line.trim() && !line.startsWith("---"));
  if (first) {
    add(
      first
        .trim()
        .replace(/^\[?\*+\s*/, "")
        .replace(/\]$/, ""),
    );
  }
}

async function collectUiChars(): Promise<Set<number>> {
  const chars = new Set<number>();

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
      if (cp !== undefined && cp > 0x7f) chars.add(cp);
    }
  }

  return chars;
}

async function collect(): Promise<{ pages: Page[]; uiChars: Set<number>; files: number }> {
  const pages: Page[] = [];

  for (const file of await listContentFiles(["markdown", "cosense", "link"])) {
    const text = await readFile(file.absolutePath, "utf8");
    const body = new Set<number>();
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp !== undefined) body.add(cp);
    }

    const display = new Set<number>();
    collectDisplayText(text, file.absolutePath, display);
    pages.push({ id: `${file.sourceName}/${file.relativePath}`, body, display });
  }

  pages.sort((a, b) => a.id.localeCompare(b.id));

  const uiChars = await collectUiChars();
  const site = getSite();
  for (const ch of `${site.name} ${site.description ?? ""}`) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) uiChars.add(cp);
  }

  return { pages, uiChars, files: pages.length };
}

export function pageBucket(id: string, count: number): number {
  let hash = 0;
  for (const ch of id) hash = (Math.imul(hash, 31) + ch.codePointAt(0)!) >>> 0;
  return hash % count;
}

export function bucketize(
  pages: Page[],
  rest: Set<number>,
  df: Map<number, number>,
  glyphs: GlyphSet,
  count: number,
): Group[] {
  const ordered = [...pages].sort((a, b) => a.id.localeCompare(b.id));
  const buckets: Set<number>[] = Array.from({ length: count }, () => new Set());
  const byDf = [...rest].sort((a, b) => (df.get(b) ?? 0) - (df.get(a) ?? 0) || a - b);
  const bucketOf = new Map(ordered.map((page) => [page.id, pageBucket(page.id, count)]));

  for (const cp of byDf) {
    const votes = new Map<number, number>();
    for (const page of ordered) {
      const chars = glyphs === "body" ? page.body : page.display;
      if (!chars.has(cp)) continue;
      const bucket = bucketOf.get(page.id)!;
      votes.set(bucket, (votes.get(bucket) ?? 0) + 1);
    }

    let best = 0;
    let bestVotes = -1;
    for (const [bucket, value] of votes) {
      const smaller = buckets[bucket].size < buckets[best].size;
      if (
        value > bestVotes ||
        (value === bestVotes &&
          (smaller || (buckets[bucket].size === buckets[best].size && bucket < best)))
      ) {
        best = bucket;
        bestVotes = value;
      }
    }
    buckets[best].add(cp);
  }

  return buckets
    .map((bucket, index) => ({
      name: `b${String(index).padStart(2, "0")}`,
      codepoints: [...bucket].sort((a, b) => a - b),
    }))
    .filter((group) => group.codepoints.length > 0);
}

export function planFamily(
  plan: FamilyPlan,
  pages: Page[],
  uiChars: Set<number>,
  siteChars: Set<number>,
): Group[] {
  const ordered = [...pages].sort((a, b) => a.id.localeCompare(b.id));
  const df = new Map<number, number>();

  for (const page of ordered) {
    const chars = plan.glyphs === "body" ? page.body : page.display;
    for (const cp of chars) df.set(cp, (df.get(cp) ?? 0) + 1);
  }

  const common = new Set<number>();
  const rest = new Set<number>();
  addCore(common);
  for (const cp of plan.extraCommon) common.add(cp);
  if (plan.glyphs === "display") {
    for (const cp of siteChars) common.add(cp);
  }

  const eligible = plan.glyphs === "body" ? isCjk : () => true;

  for (const cp of df.keys()) {
    if (isCore(cp)) common.add(cp);
    else if ((df.get(cp) ?? 0) >= plan.commonMinPages) common.add(cp);
    else if (eligible(cp)) rest.add(cp);
  }

  for (const cp of uiChars) {
    if (plan.glyphs === "display" || isCjk(cp)) common.add(cp);
  }

  return [
    { name: "common", codepoints: [...common].sort((a, b) => a - b) },
    ...bucketize(ordered, rest, df, plan.glyphs, plan.buckets),
  ];
}

export function toUnicodeRange(codepoints: number[]): string {
  if (codepoints.length === 0) return "";

  const sorted = [...codepoints].sort((a, b) => a - b);
  const hex = (cp: number): string => cp.toString(16).toUpperCase().padStart(4, "0");
  const runs: string[] = [];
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
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 1_000_000) throw new Error(`${buffer.length} bytes しかない`);

  await mkdir(path.dirname(cached), { recursive: true });
  const temporary = `${cached}.tmp`;
  await writeFile(temporary, buffer);
  await rename(temporary, cached);
  return cached;
}

function familyHash(plan: FamilyPlan, groups: Group[]): string {
  return sha256(
    JSON.stringify({
      version: PIPELINE_VERSION,
      key: plan.key,
      family: plan.family,
      slug: plan.slug,
      glyphs: plan.glyphs,
      buckets: plan.buckets,
      commonMinPages: plan.commonMinPages,
      extraCommon: plan.extraCommon,
      sources: plan.sources,
      groups,
    }),
  ).slice(0, 16);
}

async function readManifest(): Promise<Manifest> {
  try {
    const value = JSON.parse(await readFile(manifestPath, "utf8")) as Manifest;
    if (value.version === PIPELINE_VERSION && value.families) return value;
  } catch {
    return { version: PIPELINE_VERSION, families: {} };
  }
  return { version: PIPELINE_VERSION, families: {} };
}

async function writeManifest(manifest: Manifest): Promise<void> {
  await mkdir(path.dirname(manifestPath), { recursive: true });
  await writeFile(manifestPath, JSON.stringify(manifest));
}

function facesExist(faces: Face[] | undefined): boolean {
  return (
    Array.isArray(faces) &&
    faces.length > 0 &&
    faces.every((face) => existsSync(path.join(publicDir, face.file)))
  );
}

async function generateFamily(plan: FamilyPlan, groups: Group[]): Promise<Face[]> {
  await mkdir(publicDir, { recursive: true });

  const faces: Face[] = [];
  for (const source of plan.sources) {
    const buffer = Buffer.from(await readFile(await ensureSource(source.file, source.url)));

    for (const group of groups) {
      const options = {
        targetFormat: "woff2",
        ...(source.axes ? { variationAxes: source.axes } : {}),
      };
      const subset = Buffer.from(
        await subsetFont(
          buffer,
          String.fromCodePoint(...group.codepoints),
          options as Parameters<typeof subsetFont>[2],
        ),
      );
      const file = `${plan.slug}-${source.label}-${group.name}.${sha256(subset).slice(0, 8)}.woff2`;

      await writeFile(path.join(publicDir, file), subset);
      faces.push({ group, file, weight: source.weight });
    }
  }

  return faces;
}

function renderCss(outputs: { plan: FamilyPlan; faces: Face[] }[]): string {
  const rules = outputs.flatMap(({ plan, faces }) =>
    faces.map((face) =>
      [
        "@font-face {",
        `  font-family: "${plan.family}";`,
        "  font-style: normal;",
        `  font-weight: ${face.weight};`,
        "  font-display: swap;",
        `  src: url("/fonts/${face.file}") format("woff2");`,
        `  unicode-range: ${toUnicodeRange(face.group.codepoints)};`,
        "}",
      ].join("\n"),
    ),
  );

  return `${rules.join("\n\n")}\n`;
}

async function removeStale(keep: Set<string>, licenses: Set<string>): Promise<void> {
  if (!existsSync(publicDir)) return;

  for (const file of await readdir(publicDir)) {
    if (licenses.has(file) || keep.has(file)) continue;
    await rm(path.join(publicDir, file), { force: true });
  }
}

export async function generate(check = false): Promise<boolean> {
  process.chdir(packageDir);

  const { pages, uiChars, files } = await collect();
  const site = getSite();
  const siteChars = new Set<number>();
  for (const ch of `${site.name} ${site.description ?? ""}`) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) siteChars.add(cp);
  }

  const manifest = await readManifest();
  const outputs: { plan: FamilyPlan; faces: Face[] }[] = [];
  const states: Record<string, FamilyState> = {};
  let stale = !existsSync(cssPath);

  for (const plan of FAMILIES) {
    const groups = planFamily(plan, pages, uiChars, siteChars);
    const hash = familyHash(plan, groups);
    const previous = manifest.families[plan.key];

    if (previous && previous.hash === hash && facesExist(previous.faces)) {
      states[plan.key] = previous;
      outputs.push({ plan, faces: previous.faces });
      continue;
    }

    stale = true;
    if (check) continue;

    try {
      const faces = await generateFamily(plan, groups);
      states[plan.key] = { hash, faces };
      outputs.push({ plan, faces });
      console.log(`[fonts] ${plan.key}: 生成`);
    } catch (error) {
      console.warn(`[fonts] ${plan.family}: ${String(error)}`);

      if (previous && facesExist(previous.faces)) {
        states[plan.key] = previous;
        outputs.push({ plan, faces: previous.faces });
      }
    }
  }

  if (check) {
    console.log(stale ? "[fonts] 生成物が古い" : "[fonts] 最新");
    return !stale;
  }

  const missing = FAMILIES.filter((plan) => !states[plan.key]);
  if (missing.length > 0 && existsSync(cssPath)) {
    console.warn(
      `[fonts] ${missing.map((plan) => plan.family).join(", ")} を作れませんでした。既存の CSS を使います`,
    );
    return false;
  }

  if (outputs.length === 0 && existsSync(cssPath)) {
    console.warn("[fonts] 生成できませんでした。既存の CSS を使います");
    return false;
  }

  const keep = new Set(outputs.flatMap(({ faces }) => faces.map((face) => face.file)));
  const licenses = new Set(FAMILIES.flatMap((plan) => plan.licenses));

  await mkdir(publicDir, { recursive: true });
  await removeStale(keep, licenses);
  await writeFile(cssPath, renderCss(outputs));
  await writeManifest({ version: PIPELINE_VERSION, families: states });

  const summary = outputs.map(({ plan, faces }) => `${plan.key}:${faces.length}`).join(" ");
  console.log(`[fonts] ${files} ページ ${summary}`);
  return true;
}

if (import.meta.main) {
  const ok = await generate(process.argv.includes("--check"));
  if (!ok) process.exit(1);
}
