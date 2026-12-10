import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const dist = path.join(root, "packages/app/dist");
const baselineFile = path.join(root, "packages/app/vnu.baseline.json");

interface Baseline {
  messages: { pattern: string; note: string }[];
  pages: Record<string, { pattern: string; note: string }[]>;
}

interface Message {
  type: "error" | "info" | "warning";
  url: string;
  message: string;
  extract?: string;
  lastLine?: number;
  firstColumn?: number;
}

function findJava(): string | undefined {
  const homebrew = ["/opt/homebrew/opt", "/usr/local/opt"].flatMap((base) => {
    try {
      return readdirSync(base)
        .filter((name) => name.startsWith("openjdk"))
        .sort()
        .reverse()
        .map((name) => path.join(base, name, "bin/java"));
    } catch {
      return [];
    }
  });

  const candidates = [
    process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, "bin/java"),
    ...homebrew,
    "/opt/homebrew/bin/java",
    "/usr/local/bin/java",
    "/usr/bin/java",
  ].filter((candidate): candidate is string => Boolean(candidate));

  return candidates.find((candidate) => {
    try {
      return spawnSync(candidate, ["-version"], { stdio: "ignore" }).status === 0;
    } catch {
      return false;
    }
  });
}

function resolveJar(): string {
  const require = createRequire(import.meta.url);
  const manifest = require.resolve("vnu-jar/package.json");
  return path.join(path.dirname(manifest), "build/dist/vnu.jar");
}

function pagePath(url: string): string {
  const raw = url.replace(/^file:/, "").replace(/^\/\//, "/");
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  return path
    .relative(dist, decoded)
    .replace(/\\/g, "/")
    .replace(/\/[^/]*$/, "");
}

function normalize(message: string): string {
  return message.replace(/“[^”]*”/g, "“…”");
}

function runVnu(java: string, jar: string): Message[] {
  const result = spawnSync(
    java,
    ["-jar", jar, "--errors-only", "--format", "json", "--stdout", "--skip-non-html", dist],
    { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 },
  );

  const output = result.stdout?.trim() || result.stderr?.trim() || "";

  if (!output) {
    if (result.status === 0) return [];
    throw new Error(`vnu が出力を返しませんでした (exit ${result.status})`);
  }

  const parsed: unknown = JSON.parse(output);
  if (!isRecord(parsed) || !Array.isArray(parsed.messages)) {
    throw new Error("vnu の JSON に messages 配列がありません");
  }
  return parsed.messages.filter(isMessage);
}

function isAccepted(baseline: Baseline, message: Message): boolean {
  const page = pagePath(message.url);
  const text = message.message;

  for (const entry of baseline.messages) {
    if (text.includes(entry.pattern)) return true;
  }

  for (const entry of baseline.pages[page] ?? []) {
    if (text.includes(entry.pattern)) return true;
  }

  return false;
}

function readBaseline(): Baseline {
  try {
    const parsed: unknown = JSON.parse(readFileSync(baselineFile, "utf8"));
    if (!isRecord(parsed)) return { messages: [], pages: {} };

    const messages = Array.isArray(parsed.messages) ? parsed.messages.filter(isBaselineEntry) : [];
    const pages = isRecord(parsed.pages)
      ? Object.fromEntries(
          Object.entries(parsed.pages).map(([page, entries]) => [
            page,
            Array.isArray(entries) ? entries.filter(isBaselineEntry) : [],
          ]),
        )
      : {};

    return { messages, pages };
  } catch {
    return { messages: [], pages: {} };
  }
}

function isMessage(value: unknown): value is Message {
  return (
    isRecord(value) &&
    (value.type === "error" || value.type === "info" || value.type === "warning") &&
    typeof value.url === "string" &&
    typeof value.message === "string"
  );
}

function isBaselineEntry(value: unknown): value is Baseline["messages"][number] {
  return isRecord(value) && typeof value.pattern === "string" && typeof value.note === "string";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

if (!existsSync(dist)) {
  console.error(
    `${dist.replace(root + "/", "")} がありません。先に \`bun run build\` を実行してください。`,
  );
  process.exit(1);
}

const java = findJava();

if (!java) {
  console.error(
    "Java が見つかりません。`brew install openjdk` か `mise use java` で入れてください。",
  );
  process.exit(1);
}

const messages = runVnu(java, resolveJar());
const baseline = readBaseline();
const unaccepted = messages.filter((message) => !isAccepted(baseline, message));

const counts = new Map<string, number>();
for (const message of messages) {
  const key = normalize(message.message);
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

console.log(`vnu: ${dist.replace(root + "/", "")} の HTML を検証`);
console.log(
  `${messages.length} 件（除外 ${messages.length - unaccepted.length} / 未処理 ${unaccepted.length}）`,
);
for (const [message, count] of [...counts].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(count).padStart(5)}  ${message}`);
}

if (unaccepted.length === 0) process.exit(0);

const byPage = new Map<string, Message[]>();
for (const message of unaccepted) {
  const page = pagePath(message.url);
  byPage.set(page, [...(byPage.get(page) ?? []), message]);
}

console.error(`\n未処理の指摘: ${byPage.size} ページ`);
for (const [page, items] of [...byPage].slice(0, 20)) {
  console.error(`\n${page}`);
  for (const item of items.slice(0, 5)) {
    console.error(`  ${item.lastLine ?? "?"}:${item.firstColumn ?? "?"}  ${item.message}`);
    if (item.extract) console.error(`    ${item.extract.slice(0, 120)}`);
  }
}

process.exit(1);
