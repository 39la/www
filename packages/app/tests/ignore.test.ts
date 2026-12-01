import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createIgnoreRules } from "../src/lib/content/ignore";

const workspace = path.resolve(import.meta.dir, "../../..");
const sandbox = path.join(workspace, ".tmp", "ignore-test");

let root = "";
let missing: string[] = [];

beforeEach(async () => {
  await fs.mkdir(sandbox, { recursive: true });
  root = await fs.mkdtemp(path.join(sandbox, "case-"));
  missing = [];
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function write(file: string, body: string): Promise<void> {
  const full = path.join(root, file);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, body);
}

async function rules(ignoreFiles?: string[], extra: string[] = []) {
  return createIgnoreRules(root, ignoreFiles, extra, (file) => missing.push(file));
}

describe("createIgnoreRules", () => {
  test(".contentignore が無くても既定の除外は効く", async () => {
    const subject = await rules();

    expect(subject.ignores("a/node_modules/b.md")).toBe(true);
    expect(subject.ignores("a/b.md")).toBe(false);
    expect(missing).toEqual([]);
  });

  test("ルートの .contentignore を読む", async () => {
    await write(".contentignore", "drafts/\n*.tmp\n");
    const subject = await rules();

    expect(subject.ignores("drafts/a.md")).toBe(true);
    expect(subject.ignores("x/y.tmp")).toBe(true);
    expect(subject.ignores("x/y.md")).toBe(false);
  });

  test("サブディレクトリの .contentignore はその階層から相対で効く", async () => {
    await write("02_scraps/.contentignore", "drafts/\n*.tmp\n");
    const subject = await rules();

    expect(subject.ignores("02_scraps/drafts/a.md")).toBe(true);
    expect(subject.ignores("02_scraps/x.tmp")).toBe(true);
    // 置いたディレクトリの外には効かない。
    expect(subject.ignores("03_tech/x.tmp")).toBe(false);
    expect(subject.ignores("drafts/a.md")).toBe(false);
  });

  test("深い階層の指定が浅い階層より優先される", async () => {
    await write(".contentignore", "*.tmp\n");
    await write("notes/.contentignore", "!keep.tmp\n");
    const subject = await rules();

    expect(subject.ignores("notes/keep.tmp")).toBe(false);
    expect(subject.ignores("notes/other.tmp")).toBe(true);
    expect(subject.ignores("keep.tmp")).toBe(true);
  });

  test("除外されたディレクトリの中の ignore ファイルは読まない", async () => {
    await write(".contentignore", "drafts/\n");
    await write("drafts/.contentignore", "!ok.md\n");
    const subject = await rules();

    expect(subject.ignores("drafts/ok.md")).toBe(true);
  });

  test("名前指定は全階層、パス指定はその 1 ファイルだけ読む", async () => {
    await write(".contentignore", "*.md\n");
    await write("conf/ignore.txt", "*.tmp\n");

    const named = await rules();
    expect(named.ignores("a.md")).toBe(true);

    const fixed = await rules(["conf/ignore.txt"]);
    expect(fixed.ignores("a.md")).toBe(false);
    expect(fixed.ignores("a.tmp")).toBe(true);
  });

  test("設定の ignore は ignore ファイルより優先される", async () => {
    await write(".contentignore", "*\n!keep.md\n");
    const subject = await rules(undefined, ["keep.md"]);

    expect(subject.ignores("keep.md")).toBe(true);
    expect(subject.ignores("other.md")).toBe(true);
  });

  test("明示指定が見つからなければ onMissing で知らせる", async () => {
    const subject = await rules([".missingignore"]);

    expect(subject.ignores("a.md")).toBe(false);
    expect(missing).toEqual([".missingignore"]);
  });

  test("globIgnore はネストしたパターンを基準ディレクトリ付きで返す", async () => {
    await write("02_scraps/.contentignore", "_draft/\n");
    const subject = await rules();

    expect(subject.globIgnore).toContain("02_scraps/**/_draft");
    expect(subject.globIgnore).toContain("02_scraps/**/_draft/**");
  });

  test("否定パターンを含むファイルは glob へ変換しない", async () => {
    await write("02_scraps/.contentignore", "_draft/\n!keep.md\n");
    const subject = await rules();

    expect(subject.globIgnore).not.toContain("02_scraps/**/_draft");
    expect(subject.ignores("02_scraps/_draft/a.md")).toBe(true);
  });
});
