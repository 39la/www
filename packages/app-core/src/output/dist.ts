import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, renameSync } from "node:fs";
import path from "node:path";

const TRASH_PREFIX = "dist-trash-";

function removeStale(root: string): void {
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return;
  }

  for (const name of names) {
    if (!name.startsWith(TRASH_PREFIX)) continue;
    spawn("rm", ["-rf", path.join(root, name)], { detached: true, stdio: "ignore" }).unref();
  }
}

export function rotateOutDir(outDir: string): void {
  const root = path.resolve(".tmp");
  mkdirSync(root, { recursive: true });
  removeStale(root);

  const trash = path.join(root, `${TRASH_PREFIX}${process.pid}-${Date.now()}`);
  try {
    renameSync(path.resolve(outDir), trash);
  } catch {
    return;
  }

  spawn("rm", ["-rf", trash], { detached: true, stdio: "ignore" }).unref();
}
