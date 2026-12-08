import { searchHref as defaultSearchHref } from "@saqula/content";
import type { CalloutKind, SatteriDialectsOptions, WikiLinksOptions } from "./types";

export interface ResolvedContainerOptions {
  message: boolean;
  details: boolean;
  note: boolean;
  unknown: "render" | "drop";
  detailsFallbackTitle: string;
}

export interface ResolvedCalloutOptions {
  github: boolean;
  obsidian: boolean;
  titles: Record<CalloutKind, string>;
  showTitle: boolean;
}

export interface ResolvedWikiLinksOptions {
  resolve: WikiLinksOptions["resolve"];
  missing: "link" | "text";
  searchHref: (target: string) => string;
}

export interface ResolvedFigureOptions {
  zenn: boolean;
}

export const DEFAULT_CALLOUT_TITLES: Record<CalloutKind, string> = {
  note: "Note",
  tip: "Tip",
  important: "Important",
  warning: "Warning",
  caution: "Caution",
  abstract: "Abstract",
  info: "Info",
  todo: "Todo",
  success: "Success",
  question: "Question",
  failure: "Failure",
  danger: "Danger",
  bug: "Bug",
  example: "Example",
  quote: "Quote",
};

export function resolveContainerOptions(
  input: SatteriDialectsOptions["containers"],
): ResolvedContainerOptions | null {
  if (input === false) return null;

  const options = input === true || input === undefined ? {} : input;

  return {
    message: options.message ?? true,
    details: options.details ?? true,
    note: options.note ?? true,
    unknown: options.unknown ?? "render",
    detailsFallbackTitle: options.detailsFallbackTitle ?? "Details",
  };
}

export function resolveInlineFootnotes(input: SatteriDialectsOptions["footnotes"]): boolean {
  if (input === false) return false;

  const options = input === true || input === undefined ? {} : input;
  return options.inline ?? true;
}

export function resolveFigureOptions(
  input: SatteriDialectsOptions["figures"],
): ResolvedFigureOptions | null {
  if (input === false) return null;

  const options = input === true || input === undefined ? {} : input;
  return { zenn: options.zenn ?? true };
}

export function resolveWikiLinksOptions(
  input: SatteriDialectsOptions["wikiLinks"],
): ResolvedWikiLinksOptions | null {
  if (!input) return null;

  return {
    resolve: input.resolve,
    missing: input.missing ?? "link",
    searchHref: input.searchHref ?? defaultSearchHref,
  };
}

export function resolveCalloutOptions(
  input: SatteriDialectsOptions["callouts"],
): ResolvedCalloutOptions | null {
  if (input === false) return null;

  const options = input === true || input === undefined ? {} : input;

  return {
    github: options.github ?? true,
    obsidian: options.obsidian ?? true,
    titles: { ...DEFAULT_CALLOUT_TITLES, ...options.titles },
    showTitle: options.showTitle ?? true,
  };
}
