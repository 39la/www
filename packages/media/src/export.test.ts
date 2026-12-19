import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createMedia, isManagedMediaFile } from "./index";

const roots: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "saqula-media-export-"));
  roots.push(dir);
  return dir;
}

afterAll(async () => {
  await Promise.all(roots.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("createMedia の同期", () => {
  test("prune は管理下のファイルだけを消し、利用者のファイルは残す", async () => {
    const dir = await tempDir();
    const media = createMedia({ cacheDir: path.join(dir, "cache") });
    const target = path.join(dir, "dist", "media");
    await mkdir(target, { recursive: true });
    await mkdir(media.root, { recursive: true });

    const keep = "aaaaaaaaaaaaaaaaaaaaaaaa.webp";
    const stale = "bbbbbbbbbbbbbbbbbbbbbbbb.webp";
    const variant = "bbbbbbbbbbbbbbbbbbbbbbbb-400q82.webp";
    await writeFile(path.join(media.root, keep), "keep");
    await writeFile(path.join(target, stale), "stale");
    await writeFile(path.join(target, variant), "variant");
    await writeFile(path.join(target, "user-file.txt"), "user");

    const withoutPrune = await media.syncMediaFiles(target, [`/media/${keep}`]);
    expect(withoutPrune).toEqual({ copied: 1, removed: 0 });
    expect((await readdir(target)).sort()).toEqual([keep, stale, "user-file.txt", variant].sort());

    const withPrune = await media.syncMediaFiles(target, [`/media/${keep}`], { prune: true });
    expect(withPrune).toEqual({ copied: 0, removed: 2 });
    expect((await readdir(target)).sort()).toEqual([keep, "user-file.txt"].sort());
  });

  test("空の指定でも prune なら管理下のファイルを片付ける", async () => {
    const dir = await tempDir();
    const media = createMedia({ cacheDir: path.join(dir, "cache") });
    const target = path.join(dir, "out", "media");
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, "cccccccccccccccccccccccc.png"), "stale");
    await writeFile(path.join(target, "notes.txt"), "mine");

    const result = await media.syncMediaFiles(target, [], { prune: true });

    expect(result).toEqual({ copied: 0, removed: 1 });
    expect(await readdir(target)).toEqual(["notes.txt"]);
  });

  test("管理下のファイル名だけを対象にする", () => {
    expect(isManagedMediaFile("aaaaaaaaaaaaaaaaaaaaaaaa.webp")).toBe(true);
    expect(isManagedMediaFile("aaaaaaaaaaaaaaaaaaaaaaaa-400q82.avif")).toBe(true);
    expect(isManagedMediaFile("stale.webp")).toBe(false);
    expect(isManagedMediaFile("user.txt")).toBe(false);
  });
});
