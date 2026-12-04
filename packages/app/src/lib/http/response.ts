import { SECURITY_HEADERS } from "./policy";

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
  return respond(JSON.stringify(value), {
    headers: mergeHeaders({ "Content-Type": "application/json; charset=utf-8" }, headers),
  });
}

export function image(bytes: Uint8Array, type: string, headers: HeadersInit = {}): Response {
  return respond(bytes as unknown as BodyInit, {
    headers: mergeHeaders({ "Content-Type": type }, headers),
  });
}
