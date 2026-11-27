interface PreviewEntry {
  path: string;
  title: string;
  summary?: string;
  source: string;
  lang?: string;
}

const DATA_URL = `${import.meta.env.BASE_URL}link-previews.json`;
const PREVIEW_ID = "link-preview";
const HIDE_DELAY = 120;

const normalizePath = (path: string): string => path.replace(/\/+$/, "") || "/";

function init(): void {
  const panel = document.createElement("div");
  panel.className = "link-preview";
  panel.id = PREVIEW_ID;
  panel.setAttribute("popover", "manual");
  panel.setAttribute("role", "tooltip");
  panel.innerHTML =
    '<span class="link-preview-source"></span><strong class="link-preview-title"></strong><span class="link-preview-summary"></span>';
  document.body.append(panel);

  const sourceEl = panel.querySelector<HTMLElement>(".link-preview-source");
  const titleEl = panel.querySelector<HTMLElement>(".link-preview-title");
  const summaryEl = panel.querySelector<HTMLElement>(".link-preview-summary");

  if (!sourceEl || !titleEl || !summaryEl) return;

  const sourceNode: HTMLElement = sourceEl;
  const titleNode: HTMLElement = titleEl;
  const summaryNode: HTMLElement = summaryEl;

  const supportsPopover = typeof panel.showPopover === "function";
  const supportsAnchor = typeof CSS !== "undefined" && CSS.supports("anchor-name: --link-preview");

  let previews: Promise<Map<string, PreviewEntry>> | undefined;
  let activeLink: HTMLAnchorElement | null = null;
  let pendingLink: HTMLAnchorElement | null = null;
  let describedBy: string | null = null;
  let hideTimer = 0;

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

  function findLink(target: EventTarget | null): HTMLAnchorElement | null {
    if (!(target instanceof Element)) return null;

    const link = target.closest<HTMLAnchorElement>("a[href]");
    if (!link) return null;
    if (!link.closest("article, aside")) return null;
    if (link.hasAttribute("data-no-preview")) return null;
    if (link.target && link.target !== "_self") return null;

    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin) return null;
    if (normalizePath(url.pathname) === normalizePath(location.pathname)) return null;
    if (link.getAttribute("href")?.startsWith("#")) return null;

    return link;
  }

  function unmark(link: HTMLAnchorElement): void {
    if (describedBy) link.setAttribute("aria-describedby", describedBy);
    else link.removeAttribute("aria-describedby");
    link.classList.remove("is-preview-anchor");
    describedBy = null;
  }

  function isOpen(): boolean {
    return supportsPopover ? panel.matches(":popover-open") : panel.classList.contains("is-open");
  }

  function position(link: HTMLAnchorElement): void {
    const rect = link.getBoundingClientRect();
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const gap = 8;
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.min(Math.max(8, rect.left), maxLeft);
    let top = rect.bottom + gap;

    if (top + height > window.innerHeight - 8) {
      top = Math.max(8, rect.top - height - gap);
    }

    panel.style.setProperty("--preview-left", `${left}px`);
    panel.style.setProperty("--preview-top", `${top}px`);
  }

  async function show(link: HTMLAnchorElement): Promise<void> {
    if (activeLink === link && isOpen()) return;

    window.clearTimeout(hideTimer);
    pendingLink = link;

    const url = new URL(link.href, location.href);
    const entries = await loadPreviews();
    if (pendingLink !== link) return;

    const entry = entries.get(normalizePath(url.pathname));
    if (!entry) return;

    if (activeLink && activeLink !== link) unmark(activeLink);
    activeLink = link;
    describedBy = link.getAttribute("aria-describedby");

    sourceNode.textContent = entry.source;
    titleNode.textContent = entry.title;
    summaryNode.textContent = entry.summary || "";
    summaryNode.hidden = !entry.summary;
    link.setAttribute("aria-describedby", PREVIEW_ID);

    if (supportsAnchor) link.classList.add("is-preview-anchor");

    if (supportsPopover) {
      try {
        panel.showPopover();
      } catch {
        panel.classList.add("is-open");
      }
    } else {
      panel.classList.add("is-open");
    }

    if (!supportsAnchor) position(link);
  }

  function hide(): void {
    pendingLink = null;
    window.clearTimeout(hideTimer);

    if (activeLink) {
      unmark(activeLink);
      activeLink = null;
    }

    if (supportsPopover && panel.matches(":popover-open")) {
      panel.hidePopover();
    }
    panel.classList.remove("is-open");
  }

  function scheduleHide(): void {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hide, HIDE_DELAY);
  }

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
