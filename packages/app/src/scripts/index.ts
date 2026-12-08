/*
 * 一覧の拡張。
 *
 * - 検索フォームの入力で項目を絞り込む
 * - ランダム順ページでは、HTML の一覧を並べ替えてから見せる
 *
 * 全ページに読み込まれる。一覧の無いページではフォームを素通しして
 * `/?q=...` に移動する（一覧側で同じ絞り込みを行う）。
 *
 * ランダム順の HTML はビルド時にも並べ替えてある。JS が動くときだけ
 * `html[data-index-order="random"]` が付き、CSS が一覧を隠す。
 */

import { shuffle } from "@saqula/app-core/shared/shuffle";

const main = document.querySelector<HTMLElement>("main.index");
const list = main?.querySelector<HTMLUListElement>(":scope > ul") ?? null;
const form = document.querySelector<HTMLFormElement>("search form");
const input = form?.querySelector<HTMLInputElement>('input[type="search"]') ?? null;
const status = main?.querySelector<HTMLElement>(":scope > .index-status") ?? null;
const navLinks = Array.from(main?.querySelectorAll<HTMLAnchorElement>(":scope > nav a") ?? []);

const items = Array.from(list?.querySelectorAll<HTMLElement>(":scope > li") ?? []);

if (list && document.documentElement.dataset.indexOrder === "random") {
  shuffle(items);
  list.replaceChildren(...items);
  delete document.documentElement.dataset.indexOrder;
}

/** URL は絞り込みの対象にしない（要約に画像 URL が混ざるため）。 */
const URL_RE = /https?:\/\/\S+/g;

/**
 * 絞り込みに使う文字。全角半角・大文字小文字の差は吸収する。
 * 並べ替えはしないので、一覧を読む順序はそのまま。
 */
function searchText(item: HTMLElement): string {
  return (item.textContent ?? "").replace(URL_RE, " ").normalize("NFKC").toLowerCase();
}

const haystacks = items.map(searchText);

function applyFilter(): void {
  const query = input?.value.trim() ?? "";
  const needle = query.normalize("NFKC").toLowerCase();

  let visible = 0;
  for (const [index, item] of items.entries()) {
    const hit = !needle || (haystacks[index]?.includes(needle) ?? false);
    item.hidden = !hit;
    if (hit) visible += 1;
  }

  if (status) {
    status.hidden = !query;
    status.textContent = query
      ? visible > 0
        ? `${visible} 件`
        : "該当するページはありません"
      : "";
  }

  if (list) {
    scheduleUrl(query);
    syncNav(query);
  }
}

let urlTimer = 0;

/** 履歴 API の連打を避けるため、URL の更新だけ少し遅らせる。 */
function scheduleUrl(query: string): void {
  window.clearTimeout(urlTimer);
  urlTimer = window.setTimeout(() => syncUrl(query), 150);
}

/** 検索語を URL に残す。戻る・共有・ビューの切り替えで同じ絞り込みになる。 */
function syncUrl(query: string): void {
  const url = new URL(location.href);
  if (query) url.searchParams.set("q", query);
  else url.searchParams.delete("q");
  history.replaceState(null, "", url);
}

function syncNav(query: string): void {
  for (const link of navLinks) {
    const url = new URL(link.href, location.href);
    if (query) url.searchParams.set("q", query);
    else url.searchParams.delete("q");
    link.href = url.pathname + url.search;
  }
}

const initialQuery = new URLSearchParams(location.search).get("q");
if (input && initialQuery) input.value = initialQuery;
applyFilter();

input?.addEventListener("input", applyFilter);

// 一覧があるページだけ、送信を絞り込みに置き換える。
// 無いページでは通常どおり `/?q=...` に移動する。
if (list) {
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    applyFilter();
    syncUrl(input?.value.trim() ?? "");
  });
}

document.addEventListener("keydown", (event) => {
  if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.closest("input, textarea, select, [contenteditable]")) return;
  event.preventDefault();
  input?.focus();
});
