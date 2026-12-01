import type { APIRoute } from "astro";
import { getSite } from "../../lib/site/config";
import { SITE_URL } from "../../lib/site";

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * `/.well-known/security.txt`（RFC 9116）。
 *
 * `site.security` が未設定でも、サイト URL を Contact にして常に有効な形で出す。
 * 連絡先を載せたい場合は `site.config.json` の `site.security.contact` に
 * `mailto:` か `https:` の URI を書く。
 */
export const GET: APIRoute = () => {
  const security = getSite().security;
  const contacts = security?.contact?.length ? security.contact : [`${SITE_URL}/`];
  const expires = validDate(security?.expires) ?? new Date(Date.now() + ONE_YEAR_MS).toISOString();

  const lines = [
    ...contacts.map((contact) => `Contact: ${contact}`),
    `Expires: ${expires}`,
    ...(security?.policy ? [`Policy: ${security.policy}`] : []),
    ...(security?.preferredLanguages?.length
      ? [`Preferred-Languages: ${security.preferredLanguages.join(", ")}`]
      : []),
    ...(security?.canonical ? [`Canonical: ${security.canonical}`] : []),
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};

/** `Expires` はタイムゾーン付きの ISO 8601 でないと RFC 9116 に合わない。 */
function validDate(value: string | undefined): string | undefined {
  if (!value) return undefined;

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    console.warn(`[security.txt] Expires を日付として読めません: ${value}`);
    return undefined;
  }
  return parsed.toISOString();
}
