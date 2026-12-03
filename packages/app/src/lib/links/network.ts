import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isChallengeHtml } from "./html-meta";

const run = promisify(execFile);

const TIMEOUT = 8_000;
const MAX_BYTES = 512 * 1024;
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const BASE_HEADERS = {
  "accept-language": "ja,en;q=0.8",
  "user-agent": USER_AGENT,
};
const HTML_ACCEPT = "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8";
const JSON_ACCEPT = "application/json,text/html;q=0.9,*/*;q=0.8";

export interface FetchHtmlOptions {
  accept?: string;
  maxBytes?: number;
  retryWhen?: (html: string) => boolean;
  fallbackToCurl?: boolean;
}

export interface FetchedHtml {
  html: string;
  finalUrl: string;
}

export function fetchUrl(input: URL | string, init: RequestInit): Promise<Response> {
  if (typeof Bun !== "undefined" && typeof Bun.fetch === "function") {
    return Bun.fetch(input, init);
  }

  return fetch(input, init);
}

export async function fetchTextWithCurl(
  input: URL | string,
  options: { headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<string | null> {
  const url = typeof input === "string" ? input : input.href;
  const seconds = Math.max(1, Math.ceil((options.timeoutMs ?? TIMEOUT) / 1000));
  const args = [
    "-q",
    "--silent",
    "--show-error",
    "--location",
    "--compressed",
    "--proto",
    "=https,http",
    "--proto-redir",
    "=https,http",
    "--max-time",
    String(seconds),
  ];

  for (const [key, value] of Object.entries(options.headers ?? {})) {
    args.push("--header", `${key}: ${value}`);
  }
  args.push("--", url);

  try {
    const { stdout } = await run("curl", args, { maxBuffer: 8 * 1024 * 1024 });
    return stdout;
  } catch {
    return null;
  }
}

export async function fetchHtml(
  input: URL | string,
  options: FetchHtmlOptions = {},
): Promise<FetchedHtml | null> {
  const headers = { ...BASE_HEADERS, accept: options.accept ?? HTML_ACCEPT };
  const maxBytes = options.maxBytes ?? MAX_BYTES;
  const retryWhen = options.retryWhen ?? isChallengeHtml;

  let html: string | null = null;
  let finalUrl = String(input);

  try {
    const response = await fetchUrl(input, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT),
      headers,
    });

    if (response.ok && isHtmlResponse(response)) {
      html = await readBody(response, maxBytes);
      if (html) finalUrl = response.url || finalUrl;
    }
  } catch {
    html = null;
  }

  const retry = html === null ? options.fallbackToCurl === true : retryWhen(html);
  if (!retry) return html === null ? null : { html, finalUrl };

  const retried = await fetchTextWithCurl(input, { headers, timeoutMs: TIMEOUT });
  if (!retried || retryWhen(retried)) return null;

  return { html: retried, finalUrl: String(input) };
}

export async function fetchJson<T>(input: URL | string): Promise<T | null> {
  try {
    const response = await fetchUrl(input, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT),
      headers: { ...BASE_HEADERS, accept: JSON_ACCEPT },
    });
    if (!response.ok) return null;

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType && !/json|html/i.test(contentType)) return null;

    const text = await readBody(response, MAX_BYTES);
    if (!text) return null;

    try {
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

function isHtmlResponse(response: Response): boolean {
  const contentType = response.headers.get("content-type") ?? "";
  return !contentType || /html/i.test(contentType);
}

async function readBody(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    chunks.push(value);
    total += value.byteLength;
    if (total >= maxBytes) {
      await reader.cancel().catch(() => undefined);
      break;
    }
  }

  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return decodeHtmlBytes(buffer, response.headers.get("content-type"));
}

function decodeHtmlBytes(buffer: Uint8Array, contentType: string | null): string {
  const head = new TextDecoder("latin1").decode(buffer.subarray(0, 4096));
  const charset =
    /charset\s*=\s*["']?([\w-]+)/i.exec(contentType ?? "")?.[1] ??
    /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];

  try {
    return new TextDecoder(charset ?? "utf-8").decode(buffer);
  } catch {
    return new TextDecoder().decode(buffer);
  }
}
