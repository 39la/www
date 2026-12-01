/**
 * ビルド時の HTTP 取得。
 *
 * Astro の dev / build では `globalThis.fetch` が undici に差し替わることがあり、
 * Cloudflare のボット判定で 200 + チャレンジ HTML を返されることがある。
 * Bun で動いているときは Bun 自身の fetch を使い、素の TLS の指紋で取得する。
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export function fetchUrl(input: URL | string, init: RequestInit): Promise<Response> {
  if (typeof Bun !== "undefined" && typeof Bun.fetch === "function") {
    return Bun.fetch(input, init);
  }

  return fetch(input, init);
}

/**
 * Node の fetch / https は TLS の指紋で Cloudflare のチャレンジを返すことがある。
 * その場合は curl にフォールバックする。URL は呼び出し側で検証済みのものだけを渡す。
 */
export async function fetchTextWithCurl(
  input: URL | string,
  options: { headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<string | null> {
  const url = typeof input === "string" ? input : input.href;
  const seconds = Math.max(1, Math.ceil((options.timeoutMs ?? 8_000) / 1000));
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
