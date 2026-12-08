import type { Child, FC } from "hono/jsx";
import { raw } from "hono/html";
import { serializeJsonLd } from "../output/jsonld";

export interface SiteMeta {
  name: string;
  description: string;
  url: string;
  author: string;
}

export interface PageMetaData {
  title: string;
  description: string;
  canonical?: string;
  noindex?: boolean;
  ogImage?: string;
  ogType?: string;
  ogImageAlt?: string;
  section?: string;
  published?: string;
  modified?: string;
  oembed?: string;
  sources?: readonly string[];
  raw?: { href: string; type: string };
  jsonLd?: Record<string, unknown>;
}

export interface TocEntry {
  depth: number;
  text: string;
  slug: string;
  children: TocEntry[];
}

export interface PageLink {
  path: string;
  title: string;
  summary: string;
  thumbnail?: string;
}

export interface RelatedView {
  outgoing: readonly PageLink[];
  incoming: readonly PageLink[];
  twoHop: readonly {
    key: string;
    title: string;
    href: string;
    entries: readonly PageLink[];
  }[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const SearchForm = () => (
  <search>
    <form action="/" method="get">
      <label class="sr-only" for="site-search">
        ページを検索
      </label>
      <input
        id="site-search"
        type="search"
        name="q"
        placeholder="ページを検索"
        autocomplete="off"
        autocapitalize="none"
        autocorrect="off"
        spellcheck={false}
        enterkeyhint="search"
      />
      <button type="submit" aria-label="検索">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          aria-hidden="true"
        >
          <circle cx="10.5" cy="10.5" r="6.5"></circle>
          <path d="m16 16 5 5"></path>
        </svg>
      </button>
    </form>
  </search>
);

const EXTERNAL_LINKS = [
  { label: "Twitter (Tech)", href: "https://twitter.com/sa9u1a" },
  { label: "Twitter (Creative)", href: "https://twitter.com/saqu_la" },
  { label: "GitHub", href: "https://github.com/39la" },
];

const SITE_LINKS = [
  { label: "README", href: "/README/" },
  { label: "LICENSE", href: "/LICENSE/" },
  { label: "about", href: "/about/" },
  { label: "contact", href: "/contact/" },
  { label: "colophon", href: "/colophon/" },
  { label: "notice", href: "/notice/" },
  { label: "now", href: "/now/" },
  { label: "slashes", href: "/slashes/" },
  { label: "uses", href: "/uses/" },
  { label: "sitemap.xml", href: "/sitemap.xml" },
  { label: "feed", href: "/feed.xml" },
  { label: "atom", href: "/atom.xml" },
  { label: "json", href: "/feed.json" },
  { label: "llms.txt", href: "/llms.txt" },
];

const SiteFooter = () => {
  const year = new Date().getFullYear();
  return (
    <footer>
      <div class="footer-grid">
        <nav aria-label="外部リンク">
          <ul>
            {EXTERNAL_LINKS.map((link) => (
              <li>
                <a href={link.href} rel="me noopener noreferrer" target="_blank">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="サイト情報">
          <ul>
            {SITE_LINKS.map((link) => (
              <li>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <p class="copyright">
          (ɔ) {year} saqula, no rights reserved.
          <br />🌸
        </p>
      </div>
    </footer>
  );
};

interface LayoutProps extends PageMetaData {
  site: SiteMeta;
  showSearch?: boolean;
  headHtml?: string;
  children?: Child;
}

const Layout: FC<LayoutProps> = (props) => {
  const { site, headHtml, children } = props;
  const title = props.title === site.name ? site.name : `${props.title} | ${site.name}`;
  return (
    <html lang="ja" data-palette="cobalt">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <meta name="theme-color" content="#1463E4" />
        <title>{title}</title>
        <meta name="description" content={props.description} />
        {props.noindex && <meta name="robots" content="noindex" />}
        {props.canonical && <link rel="canonical" href={props.canonical} />}
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" sizes="any" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        <link rel="sitemap" type="application/xml" href="/sitemap.xml" />
        <link
          rel="alternate"
          type="application/rss+xml"
          title={`${site.name} RSS`}
          href={`${site.url}/feed.xml`}
        />
        <link
          rel="alternate"
          type="application/atom+xml"
          title={`${site.name} Atom`}
          href={`${site.url}/atom.xml`}
        />
        <link
          rel="alternate"
          type="application/feed+json"
          title={`${site.name} JSON Feed`}
          href={`${site.url}/feed.json`}
        />
        {props.sources?.map((href) => (
          <link rel="related" href={href} />
        ))}
        {props.raw && (
          <link rel="alternate" type={props.raw.type} href={props.raw.href} title="Source" />
        )}
        {props.jsonLd && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: serializeJsonLd(props.jsonLd) }}
          />
        )}
        {props.oembed && (
          <link
            rel="alternate"
            type="application/json+oembed"
            href={`${props.oembed}?url=${encodeURIComponent(props.canonical ?? "")}`}
            title={`${props.title} — oEmbed`}
          />
        )}
        {props.canonical && (
          <>
            <meta property="og:type" content={props.ogType ?? "website"} />
            <meta property="og:title" content={props.title} />
            <meta property="og:description" content={props.description} />
            <meta property="og:url" content={props.canonical} />
            <meta property="og:site_name" content={site.name} />
            <meta property="og:locale" content="ja_JP" />
            {props.ogImage && <meta property="og:image" content={props.ogImage} />}
            {props.ogImage && <meta property="og:image:type" content="image/webp" />}
            {props.ogImage && <meta property="og:image:width" content="1200" />}
            {props.ogImage && <meta property="og:image:height" content="630" />}
            {props.ogImageAlt && <meta property="og:image:alt" content={props.ogImageAlt} />}
            {props.section && <meta property="article:section" content={props.section} />}
            {props.published && (
              <>
                <meta property="article:published_time" content={props.published} />
                <meta property="og:pubdate" content={props.published} />
              </>
            )}
            {props.modified && <meta property="article:modified_time" content={props.modified} />}
            <meta name="twitter:card" content="summary_large_image" />
            <meta name="twitter:title" content={props.title} />
            <meta name="twitter:description" content={props.description} />
            {props.ogImage && <meta name="twitter:image" content={props.ogImage} />}
            {props.ogImageAlt && <meta name="twitter:image:alt" content={props.ogImageAlt} />}
          </>
        )}
        {headHtml ? raw(headHtml) : null}
        <link rel="expect" href="#main" blocking="render" />
        <script
          type="speculationrules"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              prefetch: [{ where: { href_matches: "/*" }, eagerness: "conservative" }],
            }),
          }}
        />
      </head>
      <body>
        <header>
          <a href="/">{site.name}</a>
          {props.showSearch && <SearchForm />}
        </header>
        {children}
        <SiteFooter />
      </body>
    </html>
  );
};

function documentString(props: LayoutProps): string {
  const node = <Layout {...props} />;
  return `<!doctype html>${node.toString()}`;
}

function TocList({ items }: { items: readonly TocEntry[] }) {
  return (
    <ol>
      {items.map((item) => (
        <li class={`depth-${item.depth}`}>
          <a href={`#${item.slug}`}>{item.text}</a>
          {item.children.length > 0 && <TocList items={item.children} />}
        </li>
      ))}
    </ol>
  );
}

function tocSections(toc: readonly TocEntry[]): { heading: TocEntry; children: TocEntry[] }[] {
  const sections: { heading: TocEntry; children: TocEntry[] }[] = [];
  for (const heading of toc) {
    const last = sections.at(-1);
    if (heading.depth === 3 && last) last.children.push(heading);
    else if (heading.depth === 2) sections.push({ heading, children: [] });
  }
  return sections;
}

const DATE_FORMAT = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function formatDate(value?: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return DATE_FORMAT.format(date).replaceAll("/", ".");
}

function PageDates({ created, updated }: { created?: string; updated?: string }) {
  const createdText = formatDate(created);
  const updatedText = formatDate(updated);
  if (!createdText && !updatedText) return null;

  return (
    <dl class="page-dates">
      {createdText && (
        <div>
          <dt>作成</dt>
          <dd>
            <time datetime={created} title={created}>
              {createdText}
            </time>
          </dd>
        </div>
      )}
      {updatedText && (
        <div class="page-dates-updated">
          <dt>更新</dt>
          <dd>
            <time datetime={updated} title={updated}>
              {updatedText}
            </time>
          </dd>
        </div>
      )}
    </dl>
  );
}

function PageSources({ sources }: { sources: readonly string[] }) {
  if (sources.length === 0) return null;
  return (
    <nav class="page-sources" aria-labelledby="page-sources-label">
      <p class="label" id="page-sources-label">
        元記事
      </p>
      <ul>
        {sources.map((source) => (
          <li>
            <a href={source} target="_blank" rel="noopener noreferrer">
              {source}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

interface ContentProps extends LayoutProps {
  html: string;
  showTitle: boolean;
  toc: readonly TocEntry[];
  created?: string;
  updated?: string;
  pageSources?: readonly string[];
  related?: RelatedView;
}

export function renderContent(props: ContentProps): string {
  const toc = tocSections(props.toc);
  const hasDates = Boolean(props.created || props.updated);
  const hasSources = (props.pageSources?.length ?? 0) > 0;
  const hasSide = toc.length > 0 || hasDates || hasSources;
  const sideLabel =
    toc.length > 0 ? (hasDates || hasSources ? "目次とページ情報" : "目次") : "ページ情報";
  const body = `${props.showTitle ? `<h1>${escapeHtml(props.title)}</h1>` : ""}${props.html}`;

  return documentString({
    ...props,
    children: (
      <main class="content" id="main">
        <article dangerouslySetInnerHTML={{ __html: body }} />
        {props.related &&
          props.related.outgoing.length +
            props.related.incoming.length +
            props.related.twoHop.length >
            0 && (
            <aside aria-label="関連ページ">
              {[
                {
                  key: "outgoing",
                  title: "このページからのリンク",
                  href: undefined,
                  entries: props.related.outgoing,
                },
                {
                  key: "incoming",
                  title: "このページへのリンク",
                  href: undefined,
                  entries: props.related.incoming,
                },
                ...props.related.twoHop,
              ]
                .filter((section) => section.entries.length > 0)
                .map((section) => (
                  <section
                    class={`relation-${section.key}`}
                    aria-labelledby={`link-relations-${section.key}`}
                  >
                    <ul class="card-grid">
                      <li class={section.href ? "box" : undefined}>
                        <h2 id={`link-relations-${section.key}`} class="label">
                          {section.href ? (
                            <a href={section.href}>{section.title}</a>
                          ) : (
                            section.title
                          )}
                          <span class="label" aria-hidden="true">
                            {section.entries.length} 件
                          </span>
                        </h2>
                      </li>
                      {section.entries.map((page) => (
                        <PageCard page={page} />
                      ))}
                    </ul>
                  </section>
                ))}
            </aside>
          )}
        {hasSide && (
          <div class="page-side">
            <button type="button" popovertarget="side-popover" aria-label={sideLabel}>
              <span aria-hidden="true">🔖</span>
            </button>
            <div id="side-popover" popover="auto">
              {toc.length > 0 && (
                <nav class="toc" aria-label="目次">
                  <TocList
                    items={props.toc.filter((item) => item.depth === 2 || item.depth === 3)}
                  />
                </nav>
              )}
              <PageDates created={props.created} updated={props.updated} />
              <PageSources sources={props.pageSources ?? []} />
            </div>
          </div>
        )}
      </main>
    ),
  });
}

interface IndexProps extends LayoutProps {
  heading: string;
  order: "updated" | "created" | "name" | "random";
  pages: readonly PageLink[];
}

const ORDERS = [
  { key: "updated", href: "/", label: "更新順" },
  { key: "created", href: "/created/", label: "作成順" },
  { key: "name", href: "/name/", label: "名前順" },
  { key: "random", href: "/random/", label: "ランダム順" },
] as const;

function PageCard({ page }: { page: PageLink }) {
  return (
    <li class="box">
      <a href={page.path} aria-label={page.title}>
        {page.thumbnail && (
          <span class="page-thumb" aria-hidden="true">
            <img src={page.thumbnail} alt="" decoding="async" referrerpolicy="no-referrer" />
          </span>
        )}
        <span class="page-card-body">
          <span class="page-title text-title line-clamp">{page.title}</span>
          {page.summary && <span class="page-summary text-small line-clamp">{page.summary}</span>}
        </span>
      </a>
    </li>
  );
}

export function renderIndex(props: IndexProps): string {
  return documentString({
    ...props,
    children: (
      <main class="index" id="main">
        <h1 class="sr-only">{props.heading}</h1>
        {props.order === "random" && (
          <script
            dangerouslySetInnerHTML={{
              __html: 'document.documentElement.dataset.indexOrder = "random"',
            }}
          />
        )}
        <nav aria-label="並び順">
          <ul>
            {ORDERS.map((item) => (
              <li>
                <a href={item.href} aria-current={item.key === props.order ? "page" : undefined}>
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <p class="index-status" role="status" hidden></p>
        <ul class="card-grid" aria-label="ページ一覧">
          {props.pages.map((page) => (
            <PageCard page={page} />
          ))}
        </ul>
      </main>
    ),
  });
}

export function renderNotFound(site: SiteMeta, headHtml?: string, showSearch?: boolean): string {
  return documentString({
    site,
    title: "404 Not Found",
    description: "ページが見つかりませんでした",
    noindex: true,
    ogType: "website",
    headHtml,
    showSearch,
    children: (
      <main class="content" id="main">
        <article
          dangerouslySetInnerHTML={{
            __html: '<h1>404 Not Found</h1><hr><p><a href="/">ページ一覧へ戻る</a></p>',
          }}
        />
      </main>
    ),
  });
}

interface LinkProps extends LayoutProps {
  summary?: string;
  destination: PageLink;
}

export function renderLink(props: LinkProps): string {
  return documentString({
    ...props,
    noindex: true,
    children: (
      <main class="link" id="main">
        <h1>{props.title}</h1>
        <p>このページは「{props.destination.title}」に移動しました。</p>
        {props.summary && <p class="text-small">{props.summary}</p>}
        <p>
          <a href={props.destination.path}>
            <span aria-hidden="true">→</span>
            {props.destination.title}
          </a>
        </p>
      </main>
    ),
  });
}
