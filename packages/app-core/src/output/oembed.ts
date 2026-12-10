import { trimSlashes } from "@saqula/content";
import type { Page } from "../content/loader";
import type { SiteInfo } from "../site";

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

function absolute(site: SiteInfo, pathname: string): string {
  return new URL(pathname, `${site.url}/`).href;
}

export interface OembedResponse {
  version: "1.0";
  type: "link";
  title: string;
  author_name: string;
  author_url: string;
  provider_name: string;
  provider_url: string;
  thumbnail_url: string;
  thumbnail_width: number;
  thumbnail_height: number;
  cache_age: number;
}

export function oembedPath(pagePath: string): string {
  const trimmed = trimSlashes(pagePath);
  return trimmed ? `/oembed/${trimmed}.json` : "/oembed.json";
}

export function siteOembed(site: SiteInfo): OembedResponse {
  return {
    version: "1.0",
    type: "link",
    author_name: site.author,
    author_url: absolute(site, "/about/"),
    provider_name: site.name,
    provider_url: absolute(site, "/"),
    thumbnail_width: OG_WIDTH,
    thumbnail_height: OG_HEIGHT,
    cache_age: 86400,
    title: site.name,
    thumbnail_url: absolute(site, "/og.webp"),
  };
}

export function pageOembed(page: Page, site: SiteInfo): OembedResponse {
  return {
    ...siteOembed(site),
    title: page.title,
    thumbnail_url: absolute(site, `${page.path}og.webp`),
  };
}
