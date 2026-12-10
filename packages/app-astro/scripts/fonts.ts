import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SubsetFontOptions } from "subset-font";
import { glob } from "tinyglobby";
import { fontFaceRule, subsetWoff2, writeWoff2 } from "./lib/font-face";
import { writeFileAtomic } from "../src/lib/cache";
import { discoverSourceFiles, readSourceFiles } from "@saqula/app-core";
import { getContent, getSite, resolveContentPath } from "../src/lib/site/config";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const cacheDir = path.join(repoRoot, ".cache", "fonts");
const publicDir = path.join(packageDir, "public", "fonts");
const cssPath = path.join(packageDir, "src", "styles", "fonts.generated.css");
const manifestPath = path.join(cacheDir, "manifest.json");
const PIPELINE_VERSION = "v5";

export type GlyphSet = "body" | "display";

type VariationAxes = Record<string, { min: number; max: number; default: number }>;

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

export interface ScannedFile {
  absolutePath: string;
  relativePath: string;
  mtimeMs: number;
  size: number;
}

interface Page {
  id: string;
  body: Set<number>;
  display: Set<number>;
}

export interface Group {
  name: string;
  codepoints: number[];
}

type Face = { group: Group; file: string; weight: string };
type FamilyState = { hash: string; faces: Face[] };
type Manifest = {
  version: string;
  content?: string;
  families: Record<string, FamilyState | undefined>;
};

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

const googleFont =
  (dir: string) =>
  (label: string, weight: string, file: string, axes?: VariationAxes): FontSource => ({
    label,
    weight,
    file,
    url: `https://raw.githubusercontent.com/google/fonts/main/ofl/${dir}/${encodeURI(file)}`,
    axes,
  });

const minchoSource = googleFont("shipporiminchob1");
const displaySource = googleFont("mplus1");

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
      minchoSource("400", "400", "ShipporiMinchoB1-Regular.ttf"),
      minchoSource("700", "700", "ShipporiMinchoB1-Bold.ttf"),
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
      displaySource("400-700", "400 700", "MPLUS1[wght].ttf", {
        wght: { min: 400, max: 700, default: 700 },
      }),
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

function codepointsOf(text: string): Set<number> {
  const codepoints = new Set<number>();
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) codepoints.add(cp);
  }
  return codepoints;
}

export function collectDisplayText(text: string, file: string, display: Set<number>): void {
  const add = (value: string): void => {
    for (const cp of codepointsOf(value)) display.add(cp);
  };
  const addMatches = (pattern: RegExp): void => {
    for (const match of text.matchAll(pattern)) {
      if (match[1] !== undefined) add(match[1]);
    }
  };

  add(path.basename(file).replace(/\.(?:md|mdx|csn|ln)$/i, ""));

  const frontmatter = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const title = frontmatter?.[1]?.match(/^title:\s*["']?(.+?)["']?\s*$/m);
  const titleValue = title?.[1];
  if (titleValue !== undefined) add(titleValue);

  addMatches(/^#{1,6}\s+(.+)$/gm);
  addMatches(/^:::\s*(\S+)/gm);
  addMatches(/^\s*\[\*{1,6}\s+([^\]]+)\]/gm);
  for (const match of text.matchAll(/^>\s*\[!([^\]]+)\]\s*(.*)$/gm)) {
    if (match[1]) add(match[1]);
    const value = match[2];
    if (value !== undefined) add(value);
  }

  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length - 1; index++) {
    const row = lines[index];
    const rule = lines[index + 1];
    if (row === undefined || rule === undefined) continue;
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
    for (const cp of codepointsOf(source)) {
      if (cp > 0x7f) chars.add(cp);
    }
  }

  return chars;
}

async function scan(): Promise<{ files: ScannedFile[]; signature: string }> {
  const files: ScannedFile[] = [];

  for (const source of getContent().sources) {
    const dir = resolveContentPath(source.dir);
    const found = await discoverSourceFiles(source, dir, undefined);

    for (const absolutePath of found.files) {
      const info = await stat(absolutePath);
      files.push({
        absolutePath,
        relativePath: path.relative(dir, absolutePath),
        mtimeMs: info.mtimeMs,
        size: info.size,
      });
    }
  }

  files.sort((a, b) => a.absolutePath.localeCompare(b.absolutePath));

  return {
    files,
    signature: sha256(
      files.map((file) => `${file.absolutePath}\0${file.mtimeMs}\0${file.size}`).join("\n"),
    ).slice(0, 16),
  };
}

async function collect(
  files: ScannedFile[],
): Promise<{ pages: Page[]; uiChars: Set<number>; files: number }> {
  const pages: Page[] = [];
  const contents = await readSourceFiles(files.map((file) => file.absolutePath));

  for (const file of files) {
    const text = contents.get(file.absolutePath);
    if (typeof text !== "string") continue;
    const display = new Set<number>();
    collectDisplayText(text, file.absolutePath, display);
    pages.push({
      id: file.relativePath,
      body: codepointsOf(text),
      display,
    });
  }

  pages.sort((a, b) => a.id.localeCompare(b.id));

  const uiChars = await collectUiChars();
  const site = getSite();
  for (const cp of codepointsOf(`${site.name} ${site.description ?? ""}`)) uiChars.add(cp);

  return { pages, uiChars, files: pages.length };
}

export function pageBucket(id: string, count: number): number {
  let hash = 0;
  for (const ch of id) {
    const codepoint = ch.codePointAt(0);
    if (codepoint !== undefined) hash = (Math.imul(hash, 31) + codepoint) >>> 0;
  }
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
  const buckets = Array.from({ length: count }, () => new Set<number>());
  const bucketOf = new Map(ordered.map((page) => [page.id, pageBucket(page.id, count)]));

  for (const cp of [...rest].sort((a, b) => (df.get(b) ?? 0) - (df.get(a) ?? 0) || a - b)) {
    const votes = new Map<number, number>();
    for (const page of ordered) {
      if (!(glyphs === "body" ? page.body : page.display).has(cp)) continue;
      const bucket = bucketOf.get(page.id);
      if (bucket === undefined) continue;
      votes.set(bucket, (votes.get(bucket) ?? 0) + 1);
    }

    let best = 0;
    let bestVotes = -1;
    for (const [bucket, value] of votes) {
      const bucketSet = buckets[bucket];
      const bestSet = buckets[best];
      if (!bucketSet || !bestSet) continue;
      const size = bucketSet.size;
      const bestSize = bestSet.size;
      if (
        value > bestVotes ||
        (value === bestVotes && (size < bestSize || (size === bestSize && bucket < best)))
      ) {
        best = bucket;
        bestVotes = value;
      }
    }
    buckets[best]?.add(cp);
  }

  return buckets
    .map((bucket, index) => ({
      name: `b${String(index).padStart(2, "0")}`,
      codepoints: [...bucket].sort((a, b) => a - b),
    }))
    .filter((group) => group.codepoints.length > 0);
}

export function planFamily(plan: FamilyPlan, pages: Page[], uiChars: Set<number>): Group[] {
  const ordered = [...pages].sort((a, b) => a.id.localeCompare(b.id));
  const df = new Map<number, number>();

  for (const page of ordered) {
    for (const cp of plan.glyphs === "body" ? page.body : page.display) {
      df.set(cp, (df.get(cp) ?? 0) + 1);
    }
  }

  const common = new Set<number>();
  const rest = new Set<number>();
  addCore(common);
  for (const cp of plan.extraCommon) common.add(cp);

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
  const sorted = [...codepoints].sort((a, b) => a - b);
  if (sorted.length === 0) return "";

  const hex = (cp: number): string => cp.toString(16).toUpperCase().padStart(4, "0");
  const runs: [number, number][] = [];
  for (const cp of sorted) {
    const last = runs.at(-1);
    if (last && cp === last[1] + 1) last[1] = cp;
    else runs.push([cp, cp]);
  }

  return runs
    .map(([from, to]) => (from === to ? `U+${hex(from)}` : `U+${hex(from)}-${hex(to)}`))
    .join(", ");
}

async function ensureSource(file: string, url: string): Promise<string> {
  const cached = path.join(cacheDir, file);
  if (existsSync(cached)) return cached;

  console.log(`[fonts] ${file} を取得中…`);
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 1_000_000) throw new Error(`${buffer.length} bytes しかない`);

  await writeFileAtomic(cached, buffer);
  return cached;
}

function familyHash(plan: FamilyPlan, groups: Group[]): string {
  const { key, family, slug, glyphs, buckets, commonMinPages, extraCommon, sources } = plan;

  return sha256(
    JSON.stringify({
      version: PIPELINE_VERSION,
      key,
      family,
      slug,
      glyphs,
      buckets,
      commonMinPages,
      extraCommon,
      sources,
      groups,
    }),
  ).slice(0, 16);
}

async function readManifest(): Promise<Manifest> {
  try {
    const value: unknown = JSON.parse(await readFile(manifestPath, "utf8"));
    if (!isRecord(value) || value.version !== PIPELINE_VERSION || !isRecord(value.families)) {
      return { version: PIPELINE_VERSION, families: {} };
    }

    const families: Manifest["families"] = {};
    for (const [key, family] of Object.entries(value.families)) {
      if (isFamilyState(family)) families[key] = family;
    }

    return {
      version: PIPELINE_VERSION,
      ...(typeof value.content === "string" ? { content: value.content } : {}),
      families,
    };
  } catch {
    return { version: PIPELINE_VERSION, families: {} };
  }
}

function isFamilyState(value: unknown): value is FamilyState {
  if (!isRecord(value)) return false;
  if (typeof value.hash !== "string" || !Array.isArray(value.faces)) return false;

  return value.faces.every(isFace);
}

function isFace(value: unknown): value is Face {
  if (!isRecord(value) || typeof value.file !== "string" || typeof value.weight !== "string") {
    return false;
  }
  return isGroup(value.group);
}

function isGroup(value: unknown): value is Group {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    Array.isArray(value.codepoints) &&
    value.codepoints.every((codepoint) => typeof codepoint === "number")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function writeManifest(manifest: Manifest): Promise<void> {
  await writeFileAtomic(manifestPath, JSON.stringify(manifest));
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
      const options: SubsetFontOptions = source.axes ? { variationAxes: source.axes } : {};
      const subset = await subsetWoff2(buffer, String.fromCodePoint(...group.codepoints), options);
      const file = `${plan.slug}-${source.label}-${group.name}.${sha256(subset).slice(0, 8)}.woff2`;

      await writeWoff2(publicDir, file, subset);
      faces.push({ group, file, weight: source.weight });
    }
  }

  return faces;
}

function renderCss(outputs: { plan: FamilyPlan; faces: Face[] }[]): string {
  const rules = outputs.flatMap(({ plan, faces }) =>
    faces.map((face) =>
      fontFaceRule(
        plan.family,
        face.weight,
        `/fonts/${face.file}`,
        toUnicodeRange(face.group.codepoints),
      ),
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

  const scanned = await scan();
  const manifest = await readManifest();
  const upToDate =
    manifest.content === scanned.signature &&
    existsSync(cssPath) &&
    FAMILIES.every((plan) => {
      const state = manifest.families[plan.key];
      return Boolean(state && facesExist(state.faces));
    });

  if (check) {
    console.log(upToDate ? "[fonts] 最新" : "[fonts] 生成物が古い");
    return upToDate;
  }

  if (upToDate) return true;

  const { pages, uiChars, files } = await collect(scanned.files);
  const outputs: { plan: FamilyPlan; faces: Face[] }[] = [];
  const states: Record<string, FamilyState> = {};
  let stale = !existsSync(cssPath);

  for (const plan of FAMILIES) {
    const groups = planFamily(plan, pages, uiChars);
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
  await writeManifest({ version: PIPELINE_VERSION, content: scanned.signature, families: states });

  const summary = outputs.map(({ plan, faces }) => `${plan.key}:${faces.length}`).join(" ");
  console.log(`[fonts] ${files} ページ ${summary}`);
  return true;
}

if (import.meta.main) {
  const ok = await generate(process.argv.includes("--check"));
  if (!ok) process.exit(1);
}
