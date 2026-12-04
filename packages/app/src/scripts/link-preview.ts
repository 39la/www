import { trimSlashes } from "@saqula/content/slug";

interface PreviewEntry {
  path: string;
  title: string;
  summary?: string;
}

const DATA_URL = `${import.meta.env.BASE_URL}link-previews.json`;
const PREVIEW_ID = "link-preview";
const HIDE_DELAY = 120;

const normalizePath = (path: string): string => trimSlashes(path) || "/";

function init(): void {
  const titleNode = document.createElement("strong");
  titleNode.className = "link-preview-title text-title";

  const summaryNode = document.createElement("span");
  summaryNode.className = "link-preview-summary text-small line-clamp";

  const panel = document.createElement("div");
  panel.className = "link-preview";
  panel.id = PREVIEW_ID;
  panel.setAttribute("popover", "manual");
  panel.setAttribute("role", "tooltip");
  panel.append(titleNode, summaryNode);
  document.body.append(panel);
  wireDescriptions();

  let previews: Promise<Map<string, PreviewEntry>> | undefined;
  let activeLink: HTMLAnchorElement | null = null;
  let pendingLink: HTMLAnchorElement | null = null;
  let hideTimer = 0;
  let lastPointerType = "";

  function loadPreviews(): Promise<Map<string, PreviewEntry>> {
    previews ??= fetch(DATA_URL, { headers: { Accept: "application/json" } })
      .then((response) => (response.ok ? response.json() : []))
      .then((entries: PreviewEntry[]) => {
        const map = new Map<string, PreviewEntry>();
        for (const entry of entries) {
          map.set(normalizePath(entry.path), entry);
        }
        return map;
      })
      .catch(() => new Map<string, PreviewEntry>());

    return previews;
  }

  function isPreviewable(link: HTMLAnchorElement): boolean {
    // 本文のリンクだけを対象にする。関連ページなど aside 側のリンクは除く。
    if (!link.closest("article")) return false;
    if (link.hasAttribute("download")) return false;
    if (link.target && link.target !== "_self") return false;

    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin) return false;
    if (normalizePath(url.pathname) === normalizePath(location.pathname)) return false;

    return true;
  }

  function findLink(target: EventTarget | null): HTMLAnchorElement | null {
    if (!(target instanceof Element)) return null;

    const link = target.closest<HTMLAnchorElement>("a[href]");
    return link && isPreviewable(link) ? link : null;
  }

  function wireDescriptions(): void {
    for (const link of document.querySelectorAll<HTMLAnchorElement>("article a[href]")) {
      if (!isPreviewable(link)) continue;

      const existing = link.getAttribute("aria-describedby");
      if (existing?.split(/\s+/u).includes(PREVIEW_ID)) continue;
      link.setAttribute("aria-describedby", existing ? `${existing} ${PREVIEW_ID}` : PREVIEW_ID);
    }
  }

  function mark(link: HTMLAnchorElement): void {
    link.classList.add("is-preview-anchor");
    activeLink = link;
  }

  function unmark(link: HTMLAnchorElement): void {
    link.classList.remove("is-preview-anchor");
    activeLink = null;
  }

  function hide(): void {
    pendingLink = null;
    window.clearTimeout(hideTimer);

    if (activeLink) unmark(activeLink);
    if (panel.matches(":popover-open")) panel.hidePopover();
  }

  function scheduleHide(): void {
    // 読み込み待ちの表示は取り消す。出た直後に消えるちらつきを避ける。
    pendingLink = null;
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hide, HIDE_DELAY);
  }

  async function show(link: HTMLAnchorElement): Promise<void> {
    window.clearTimeout(hideTimer);
    if (activeLink === link && panel.matches(":popover-open")) return;

    pendingLink = link;

    const url = new URL(link.href, location.href);
    const entry = (await loadPreviews()).get(normalizePath(url.pathname));

    // 読み込み中に別のリンクへ移っていたら、こちらは何もしない。
    if (pendingLink !== link) return;

    if (!entry) {
      // プレビューの無いリンクに移ったら、前のプレビューは閉じる。
      // すぐ閉じるとリンク間の移動でちらつくので、hide の猶予に任せる。
      if (activeLink) scheduleHide();
      return;
    }

    if (activeLink !== link) {
      if (activeLink) unmark(activeLink);
      mark(link);
    }

    titleNode.textContent = entry.title;
    summaryNode.textContent = entry.summary ?? "";
    summaryNode.hidden = !entry.summary;

    if (!panel.matches(":popover-open")) panel.showPopover();
  }

  panel.addEventListener("pointerenter", () => {
    window.clearTimeout(hideTimer);
  });
  panel.addEventListener("pointerleave", scheduleHide);

  document.addEventListener("pointerdown", (event) => {
    lastPointerType = (event as PointerEvent).pointerType;
  });

  document.addEventListener("pointerup", () => {
    window.setTimeout(() => {
      lastPointerType = "";
    }, 500);
  });

  document.addEventListener("pointerover", (event) => {
    if ((event as PointerEvent).pointerType === "touch") return;
    const link = findLink(event.target);
    if (link) void show(link);
  });

  document.addEventListener("pointerout", (event) => {
    const link = findLink(event.target);
    if (!link) return;

    const related = event.relatedTarget;
    if (related instanceof Node && link.contains(related)) return;
    scheduleHide();
  });

  document.addEventListener("focusin", (event) => {
    if (lastPointerType === "touch") return;
    const link = findLink(event.target);
    if (link) void show(link);
  });

  document.addEventListener("focusout", (event) => {
    if (findLink(event.target)) scheduleHide();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hide();
  });

  window.addEventListener("scroll", hide, { passive: true });
  window.addEventListener("resize", hide);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
