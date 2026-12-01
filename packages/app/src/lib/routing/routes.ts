/*
 * システムが占有している URL の一覧。
 *
 * `src/pages` の静的ルートと `public/` を実際に走査して作るので、
 * ルートを足せば予約リストも自動で増える（手で保つリストは持たない）。
 * 動的ルート（`[slug]` など）は個々の URL が決まらないため対象外。
 */

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

export interface SystemPath {
  /** 正規化したパス。先頭は `/`、末尾の `/` は落とす（ルートは `/`）。 */
  path: string;
  /** 衝突したときに出す発生元（例: `src/pages/robots.txt.ts`）。 */
  origin: string;
}

const caches = new Map<string, Map<string, SystemPath>>();

/**
 * システムが占有しているパス。先頭の `/` 以外を正規化したキーで引ける。
 *
 * `root` は `src/pages` と `public/` を持つディレクトリ。省略時は cwd。
 */
export function systemPaths(root = process.cwd()): Map<string, SystemPath> {
  let cache = caches.get(root);
  if (!cache) {
    cache = collect(root);
    caches.set(root, cache);
  }
  return cache;
}

export function findSystemPath(urlPath: string, root = process.cwd()): SystemPath | undefined {
  return systemPaths(root).get(normalizeUrlPath(urlPath));
}

/** `/foo/` と `/foo` を同じキーに畳む。 */
export function normalizeUrlPath(urlPath: string): string {
  const leading = urlPath.startsWith("/") ? urlPath : `/${urlPath}`;
  const trimmed = leading.replace(/\/+$/, "");
  return trimmed || "/";
}

function collect(root: string): Map<string, SystemPath> {
  const paths = new Map<string, SystemPath>();

  const add = (urlPath: string, origin: string): void => {
    const normalized = normalizeUrlPath(urlPath);
    // トップは index.astro が持つが、ページと衝突しないので登録しない。
    if (normalized === "/") return;
    if (!paths.has(normalized)) paths.set(normalized, { path: normalized, origin });
  };

  const pagesDir = path.join(root, "src/pages");
  for (const file of walk(pagesDir)) {
    const relative = toPosix(path.relative(pagesDir, file));
    if (relative.includes("[")) continue;

    if (relative.endsWith(".astro")) {
      const name = relative.slice(0, -".astro".length);
      // Astro の 404 は `/404.html` に出る。
      if (name === "404") {
        add("/404.html", `src/pages/${relative}`);
      } else if (name.endsWith("/index")) {
        add(`/${name.slice(0, -"/index".length)}`, `src/pages/${relative}`);
      } else if (name !== "index") {
        add(`/${name}`, `src/pages/${relative}`);
      }
      continue;
    }

    if (relative.endsWith(".ts")) {
      add(`/${relative.slice(0, -".ts".length)}`, `src/pages/${relative}`);
    }
  }

  const publicDir = path.join(root, "public");
  for (const file of walk(publicDir)) {
    const relative = toPosix(path.relative(publicDir, file));
    add(`/${relative}`, `public/${relative}`);
  }

  return paths;
}

function* walk(dir: string): Generator<string> {
  if (!existsSync(dir)) return;

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

function toPosix(value: string): string {
  return value.split(path.sep).join("/");
}
