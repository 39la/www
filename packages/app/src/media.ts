import { rewriteHtmlImages } from "./lib/media/render";
import { copyMediaTo } from "./lib/media/store";

export async function rewriteMedia(html: string): Promise<string> {
  const { html: next, used } = await rewriteHtmlImages(html);
  await copyMediaTo("dist", used);
  return next;
}
