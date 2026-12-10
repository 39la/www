import type { APIRoute } from "astro";
import { isPreviewMode } from "./contract";
import { clearPreviewRouteCache } from "./route-cache";
import { currentPreviewMode, setPreviewMode } from "./state";

/**
 * dev 専用の切り替え口なので prerender しない。
 * static output でも dev では on-demand の endpoint として動く。
 */
export const prerender = false;

/** dev toolbar が現在のモードを確認するための読み口。 */
export const GET: APIRoute = () => {
  return Response.json({ mode: currentPreviewMode() });
};

/** dev toolbar からの切り替え。dev サーバーのプロセス状態を書き換える。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const POST: APIRoute = async ({ request }) => {
  let value: unknown;
  const raw = await request.text();
  try {
    value = JSON.parse(raw);
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }

  const mode = isRecord(value) ? value.mode : undefined;
  if (!isPreviewMode(mode)) {
    return Response.json({ error: "mode must be 'all' or 'visibility'" }, { status: 400 });
  }

  setPreviewMode(mode);
  clearPreviewRouteCache();

  return Response.json({ mode });
};
