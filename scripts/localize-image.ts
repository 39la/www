import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { detectImageType } from "../packages/app/src/lib/media/store";

const contentDir = path.join(process.cwd(), "content");
const mediaDir = path.join(contentDir, "_media");
const backupRoot = path.join(process.cwd(), ".cache", "localize-image-backup");
const skipDirs = new Set(["scripts", "_media", "node_modules", ".git"]);

async function collectFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || skipDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await collectFiles(full)));
    else if (/\.(md|mdx|csn)$/.test(entry.name)) files.push(full);
  }
  return files;
}

async function backup(file: string): Promise<void> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = path.join(backupRoot, stamp, path.relative(contentDir, file));
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, await readFile(file));
}

async function cachedBytes(url: string): Promise<Uint8Array | undefined> {
  try {
    const index: unknown = JSON.parse(
      await readFile(path.join(process.cwd(), "packages/app/.cache/media/index.json"), "utf8"),
    );
    if (!isRecord(index) || !isRecord(index.sources)) return undefined;

    const source = index.sources[url];
    const cached = isRecord(source) && typeof source.path === "string" ? source.path : undefined;
    if (!cached) return undefined;
    return new Uint8Array(
      await readFile(path.join(process.cwd(), "packages/app/.cache/media", path.basename(cached))),
    );
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function localize(url: string): Promise<{ name: string; files: string[] }> {
  const files = await collectFiles(contentDir);
  const targets: { file: string; text: string }[] = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    if (text.includes(url)) targets.push({ file, text });
  }
  if (targets.length === 0) return { name: "", files: [] };

  const cached = await cachedBytes(url);
  let bytes: Uint8Array;
  if (cached) {
    bytes = cached;
  } else {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  const type = await detectImageType(bytes, null);
  if (!type) throw new Error("画像として判定できませんでした");

  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  const name = `${hash}.${type.extension}`;

  await mkdir(mediaDir, { recursive: true });
  await writeFile(path.join(mediaDir, name), bytes);
  await writeFile(path.join(mediaDir, `${hash}.json`), `${JSON.stringify({ source: url })}\n`);

  const changed: string[] = [];

  for (const { file, text } of targets) {
    let next: string;

    if (file.endsWith(".csn")) {
      next = text.split(`[${url}]`).join(`[:/media/${name}]`);
    } else {
      const relative = path
        .relative(path.dirname(file), path.join(mediaDir, name))
        .split(path.sep)
        .join("/");
      next = text
        .split(`](${url})`)
        .join(`](${relative})`)
        .replaceAll(`src="${url}"`, `src="/media/${name}"`);
    }

    if (next === text) continue;
    await backup(file);
    await writeFile(file, next);
    changed.push(path.relative(process.cwd(), file));
  }

  return { name, files: changed };
}

const urls = process.argv.slice(2);
if (urls.length === 0) {
  console.error("usage: bun scripts/localize-image.ts <url> [url...]");
  process.exit(1);
}

for (const url of urls) {
  try {
    const { name, files } = await localize(url);
    if (!name) {
      console.log(`${url} skipped (no reference)`);
      continue;
    }
    console.log(`${url} -> content/_media/${name} (${files.length} files)`);
    for (const file of files) console.log(`  ${file}`);
  } catch (error) {
    console.error(`${url} failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
