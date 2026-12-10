import { writeFile } from "node:fs/promises";
import type { AstroIntegration } from "astro";
import { renderHeadersFile, SECURITY_HEADERS } from "@saqula/app-core";

function mergeHeaders(base: HeadersInit, extra: HeadersInit): Headers {
  const headers = new Headers(base);
  new Headers(extra).forEach((value, name) => headers.set(name, value));
  return headers;
}

export function respond(body: BodyInit | null, init: ResponseInit = {}): Response {
  return new Response(body, {
    ...init,
    headers: mergeHeaders(SECURITY_HEADERS, init.headers ?? {}),
  });
}

export function text(body: string, headers: HeadersInit = {}): Response {
  return respond(body, {
    headers: mergeHeaders({ "Content-Type": "text/plain; charset=utf-8" }, headers),
  });
}

export function xml(
  body: string,
  type = "application/xml; charset=utf-8",
  headers: HeadersInit = {},
): Response {
  return respond(body, {
    headers: mergeHeaders({ "Content-Type": type }, headers),
  });
}

export function json(value: unknown, headers: HeadersInit = {}): Response {
  const body = JSON.stringify(value);
  if (body === undefined) throw new TypeError("JSON にできない値です");

  return respond(body, {
    headers: mergeHeaders({ "Content-Type": "application/json; charset=utf-8" }, headers),
  });
}

export function image(
  bytes: Uint8Array<ArrayBuffer>,
  type: string,
  headers: HeadersInit = {},
): Response {
  return respond(bytes, {
    headers: mergeHeaders({ "Content-Type": type }, headers),
  });
}

export function staticHeaders(): AstroIntegration {
  return {
    name: "static-headers",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        await writeFile(new URL("./_headers", dir), renderHeadersFile());
        logger.info("_headers を生成しました");
      },
    },
  };
}
