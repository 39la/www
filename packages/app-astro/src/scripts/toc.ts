const decodeHash = (hash: string) => {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return hash.slice(1);
  }
};

const navs = Array.from(document.querySelectorAll<HTMLElement>("nav.toc"));

if (navs.length > 0) {
  const links = new Map<string, HTMLAnchorElement[]>();
  for (const nav of navs) {
    for (const link of nav.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
      const id = decodeHash(link.hash);
      const list = links.get(id);
      if (list) list.push(link);
      else links.set(id, [link]);
    }
  }

  // 目次が指す要素をそのまま監視する。Markdown は h2/h3、
  // Cosense は装飾した行（li.line[id]）が対象になる。
  const headings = Array.from(document.querySelectorAll<HTMLElement>("article [id]")).filter(
    (heading) => links.has(heading.id),
  );

  if (headings.length > 0) {
    const setCurrent = (id: string) => {
      for (const [key, list] of links) {
        for (const link of list) {
          if (key === id) link.setAttribute("aria-current", "location");
          else link.removeAttribute("aria-current");
        }
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible[0]) setCurrent(visible[0].target.id);
      },
      { rootMargin: "0px 0px -60% 0px", threshold: 0 },
    );

    for (const heading of headings) observer.observe(heading);
  }
}

const popover = document.getElementById("side-popover");

if (popover) {
  popover.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a[href^="#"]');
    if (!link) return;

    popover.hidePopover();

    const target = document.getElementById(decodeHash(link.hash));
    if (!target) return;
    target.setAttribute("tabindex", "-1");
    target.focus();
  });

  matchMedia("(min-width: 64rem)").addEventListener("change", (event) => {
    if (event.matches) popover.hidePopover();
  });
}
