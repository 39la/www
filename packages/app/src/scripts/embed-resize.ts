/**
 * X の埋め込みをコンテンツの高さに合わせる。
 *
 * X の embed iframe は `twttr.private.resize` を postMessage で送ってくる。
 * 高さを固定すると、短い投稿では余白、長い投稿ではスクロールになるため、
 * 送られてきた height をそのまま iframe に反映する。
 * ダークテーマのときは iframe の URL に `theme=dark` を足して白いカードを避ける。
 */

const X_ORIGINS = new Set(["https://platform.twitter.com", "https://twitter.com"]);
const X_FRAME = 'figure[data-provider="x"] iframe';
const DARK_SCHEME = "(prefers-color-scheme: dark)";

function init(): void {
  applyTheme();
  window.addEventListener("message", onMessage);
}

function applyTheme(): void {
  if (!window.matchMedia?.(DARK_SCHEME).matches) return;

  for (const frame of document.querySelectorAll<HTMLIFrameElement>(X_FRAME)) {
    try {
      const url = new URL(frame.src);
      if (url.searchParams.get("theme") === "dark") continue;
      url.searchParams.set("theme", "dark");
      frame.src = url.href;
    } catch {
      // src が読めない iframe はそのままにする。
    }
  }
}

function onMessage(event: MessageEvent): void {
  if (!X_ORIGINS.has(event.origin)) return;

  const frame = findFrame(event.source);
  if (!frame) return;

  const height = readHeight(event.data);
  if (!height) return;

  frame.style.aspectRatio = "auto";
  frame.style.height = `${Math.min(Math.max(Math.round(height), 120), 5000)}px`;
}

function findFrame(source: MessageEventSource | null): HTMLIFrameElement | null {
  if (!source) return null;

  for (const frame of document.querySelectorAll<HTMLIFrameElement>(X_FRAME)) {
    if (frame.contentWindow === source) return frame;
  }

  return null;
}

/** X の `twttr.embed` メッセージから resize の height を拾う。 */
function readHeight(data: unknown): number | null {
  let value = data;
  if (typeof value === "string") {
    const start = value.indexOf("{");
    const json = start >= 0 ? value.slice(start) : value;
    try {
      value = JSON.parse(json);
    } catch {
      return null;
    }
  }

  if (!value || typeof value !== "object") return null;

  const queue: unknown[] = [value];
  for (let index = 0; index < queue.length && index < 32; index += 1) {
    const current = queue[index];
    if (!current || typeof current !== "object") continue;

    if (Array.isArray(current)) {
      queue.push(...current);
      continue;
    }

    if (!isRecord(current)) continue;
    const record = current;
    const method = record.method;
    if (typeof method === "string" && method.includes("resize")) {
      const height = findHeight(record.params) ?? findHeight(record);
      if (height) return height;
    }

    for (const key of Object.keys(record)) {
      const next = record[key];
      if (next && typeof next === "object") queue.push(next);
    }
  }

  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function findHeight(value: unknown, depth = 0): number | null {
  if (depth > 4 || !value || typeof value !== "object") return null;

  if (Array.isArray(value)) {
    for (const item of value) {
      const height = findHeight(item, depth + 1);
      if (height) return height;
    }
    return null;
  }

  if (!isRecord(value)) return null;
  const record = value;
  const height = record.height;
  if (typeof height === "number" && Number.isFinite(height)) return height;
  if (typeof height === "string") {
    const parsed = Number.parseFloat(height);
    if (Number.isFinite(parsed)) return parsed;
  }

  for (const key of ["params", "data", "payload"]) {
    const nested = findHeight(record[key], depth + 1);
    if (nested) return nested;
  }

  return null;
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
