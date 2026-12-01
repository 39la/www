/**
 * リモート画像のホストが、他オリジンからの埋め込みを拒否しているかを調べる。
 *
 * `Cross-Origin-Resource-Policy: same-origin` を返すホストの画像は、ページに
 * COEP が無くても `no-cors` の `<img>` では読み込めない。Scrapbox のように
 * 302 のレスポンスだけにヘッダを付けている場合があるので、リダイレクト前後を
 * 両方見る。判定はホスト単位で `.cache/media/hosts.json` に保存する。
 *
 * 失敗したときは「拒否していない」とみなす。ビルドを止めるより、そのまま
 * ホットリンクしてブラウザに判断させるほうが被害が小さい。
 */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fetchUrl } from "../links/network";

const CACHE_PATH = path.join(process.cwd(), ".cache", "media", "hosts.json");
const CHECK_TTL = 7 * 24 * 60 * 60 * 1000;
const PROBE_TIMEOUT = 5_000;

interface HostState {
  blocked: boolean;
  checkedAt: number;
}

/** 既知のホスト。初回のプローブを省き、すぐにローカル化する。 */
const SEEDED: Record<string, boolean> = {
  "scrapbox.io": true,
  "cosen.se": true,
  "preview.colorkit.co": true,
};

const memory = new Map<string, HostState>(seedStates());
const pending = new Map<string, Promise<boolean>>();
let loaded: Promise<void> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

/** そのホストの画像をローカル化すべきか。 */
export async function hostBlocksImages(host: string, sampleUrl: string): Promise<boolean> {
  const current = memory.get(host);
  if (current) {
    if (Date.now() - current.checkedAt < CHECK_TTL) return current.blocked;

    // 期限切れでも、今回のリクエストは前回の判定を使う。更新は裏で行う。
    void refresh(host, sampleUrl);
    return current.blocked;
  }

  await loadCache();
  const cached = memory.get(host);
  if (cached && Date.now() - cached.checkedAt < CHECK_TTL) return cached.blocked;

  return refresh(host, sampleUrl);
}

function refresh(host: string, sampleUrl: string): Promise<boolean> {
  const running = pending.get(host);
  if (running) return running;

  const task = probe(sampleUrl)
    .catch(() => false)
    .then((blocked) => {
      memory.set(host, { blocked, checkedAt: Date.now() });
      queueSave();
      return blocked;
    })
    .finally(() => pending.delete(host));

  pending.set(host, task);
  return task;
}

async function probe(url: string): Promise<boolean> {
  const manual = await request(url, "HEAD", "manual");
  if (manual && policyBlocked(manual)) return true;

  if (manual && isRedirect(manual)) {
    const followed = await request(url, "HEAD", "follow");
    if (followed && policyBlocked(followed)) return true;
    if (followed && followed.status < 400) return false;
  } else if (manual && manual.status < 400) {
    return false;
  }

  // HEAD を許さないホスト向け。Range が無視されてもヘッダを読んだ時点で切る。
  const ranged = await request(url, "GET", "manual", { Range: "bytes=0-0" });
  if (ranged && policyBlocked(ranged)) return true;

  if (ranged && isRedirect(ranged)) {
    const followed = await request(url, "GET", "follow", { Range: "bytes=0-0" });
    if (followed && policyBlocked(followed)) return true;
  }

  return false;
}

async function request(
  url: string,
  method: "GET" | "HEAD",
  redirect: "follow" | "manual",
  headers: Record<string, string> = {},
): Promise<Response | undefined> {
  try {
    const response = await fetchUrl(url, {
      method,
      redirect,
      headers: { Accept: "image/*,*/*;q=0.8", ...headers },
      signal: AbortSignal.timeout(PROBE_TIMEOUT),
    });

    // ヘッダだけ見ればよい。本文はダウンロードしない。
    await response.body?.cancel().catch(() => {});
    return response;
  } catch {
    return undefined;
  }
}

function policyBlocked(response: Response): boolean {
  const policy = response.headers.get("cross-origin-resource-policy")?.toLowerCase();
  // 未設定と cross-origin だけが、他オリジンからの no-cors 読み込みを許す。
  // same-site も、このサイトとは別サイトになるので同じ扱いにする。
  return Boolean(policy) && policy !== "cross-origin";
}

function isRedirect(response: Response): boolean {
  return response.status >= 300 && response.status < 400;
}

async function loadCache(): Promise<void> {
  loaded ??= (async () => {
    try {
      const raw = await readFile(CACHE_PATH, "utf8");
      const parsed = JSON.parse(raw) as Record<string, HostState>;
      for (const [host, state] of Object.entries(parsed)) {
        if (typeof state?.blocked !== "boolean" || typeof state?.checkedAt !== "number") continue;
        if (!memory.has(host)) memory.set(host, state);
      }
    } catch {
      // キャッシュが無い・壊れている場合は、プローブからやり直す。
    }
  })();

  await loaded;
}

function queueSave(): void {
  if (saveTimer) return;

  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    void saveCache();
  }, 200);
}

async function saveCache(): Promise<void> {
  const values = Object.fromEntries([...memory].sort(([a], [b]) => a.localeCompare(b))) as Record<
    string,
    HostState
  >;

  try {
    await mkdir(path.dirname(CACHE_PATH), { recursive: true });
    const temporary = `${CACHE_PATH}.tmp`;
    await writeFile(temporary, `${JSON.stringify(values, null, 2)}\n`);
    await rename(temporary, CACHE_PATH);
  } catch {
    // キャッシュは最適化でしかない。
  }
}

function seedStates(): [string, HostState][] {
  const now = Date.now();
  return Object.entries(SEEDED).map(([host, blocked]) => [host, { blocked, checkedAt: now }]);
}
