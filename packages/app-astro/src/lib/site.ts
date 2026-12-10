import type { SiteInfo } from "@saqula/app-core";
import { getSite } from "./config";

const siteConfig = getSite();

export const SITE_URL = (import.meta.env.SITE || siteConfig.url).replace(/\/+$/, "");
export const SITE_NAME = siteConfig.name;
const SITE_DESCRIPTION = siteConfig.description;
const SITE_AUTHOR = siteConfig.author ?? siteConfig.name;
export const SITE_ME = siteConfig.me ?? [];
export const SITE_LICENSE = siteConfig.license;
export const SITE_TWITTER_SITE = siteConfig.twitter?.site;
export const SITE_TWITTER_CREATOR = siteConfig.twitter?.creator;
export const SITE_HOST = new URL(SITE_URL).host;

export const SITE_LANGUAGE = "ja";

export const siteInfo: SiteInfo = {
  url: SITE_URL,
  name: SITE_NAME,
  description: SITE_DESCRIPTION,
  author: SITE_AUTHOR,
};

export function absoluteUrl(path: string): string {
  return new URL(path, `${SITE_URL}/`).href;
}
