import type { MiddlewareHandler } from "astro";

export function htmlResponse(
  transform: (html: string) => string | Promise<string>,
): MiddlewareHandler {
  return async (_context, next) => {
    const response = await next();
    const contentType = response.headers.get("content-type") ?? "";

    if (!contentType.includes("text/html") || !response.body) return response;

    const html = await transform(await response.text());

    const headers = new Headers(response.headers);
    headers.delete("content-length");

    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}
