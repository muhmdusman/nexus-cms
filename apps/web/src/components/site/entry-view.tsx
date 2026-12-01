import { notFound } from "next/navigation";
import type { PublishedEntry } from "@nexus-cms/content";
import { renderDocument } from "@nexus-cms/editor";
import { articleJsonLd, breadcrumbListJsonLd, collectionPageJsonLd, personJsonLd, webPageJsonLd, type JsonLd } from "@nexus-cms/seo";
import { largestImage, resolveImageFrom } from "@/lib/render";
import { humanizeKey, isUuidString, type FieldValue } from "@/lib/public-site";
import { loadEntryPageData, POST_RELATIONS, urlFor, type EntryPageData, type SiteContext, type Summary } from "./data";
import { faqLd, JsonLdScript, ld, siteLd } from "./jsonld";
import { formatDate, PostListing, SitePicture } from "./post-list";

interface Props {
  ctx: SiteContext;
  entry: PublishedEntry;
  page: number;
  /** Rendered as the site home page (canonical URL is the site root, WebSite/Organization markup is added). */
  isHome: boolean;
  nonce: string | undefined;
  logoUrl: string | null;
}

const TAXONOMY_LABEL: Record<string, string> = { category: "Category", tag: "Tag", author: "Author" };

/** Renders any published entry by its type: post, page, landing page, category, tag, author or a custom type. */
export async function EntryView({ ctx, entry, page, isHome, nonce, logoUrl }: Props) {
  const data = await loadEntryPageData(ctx, entry, page);
  // Listing pages beyond the last page do not exist.
  if (data.listing && page > 1 && data.listing.items.length === 0) notFound();

  const url = isHome ? ctx.siteUrl : `${ctx.siteUrl}${entry.path}`;
  const canonical = entry.seo.canonical_url && /^https?:\/\//i.test(entry.seo.canonical_url) ? entry.seo.canonical_url : url;
  const description = entry.seo.meta_description || entry.summary || (typeof entry.fields.description === "string" ? entry.fields.description : null);
  const ogImage = [entry.seo.og_image_media_id, entry.featuredMediaId].map((id) => largestImage(data.media, id)).find(Boolean);
  const crumbs = breadcrumbs(ctx, entry, data, url, isHome);

  const jsonLd: JsonLd[] = [];
  switch (entry.typeKey) {
    case "post": {
      const authors = (entry.relations[POST_RELATIONS.authors] ?? []).flatMap((id) => {
        const a = data.summaries.get(id);
        return a ? [{ name: a.title, url: `${ctx.siteUrl}${a.path}` }] : [];
      });
      jsonLd.push(
        ...ld(() =>
          articleJsonLd({
            type: "BlogPosting",
            headline: truncate(entry.title, 110),
            description: description ?? undefined,
            url: canonical,
            imageUrls: ogImage ? [urlFor(ogImage)] : [],
            datePublished: entry.publishedAt,
            dateModified: entry.updatedAt,
            authors,
            publisherName: ctx.site.settings.seo.organizationName || ctx.site.name,
          }),
        ),
      );
      break;
    }
    case "category":
    case "tag":
      jsonLd.push(...ld(() => collectionPageJsonLd({ name: entry.title, url: canonical, description })));
      break;
    case "author": {
      const avatar = isUuidString(entry.fields.avatar) ? largestImage(data.media, entry.fields.avatar.toLowerCase()) : null;
      const website = typeof entry.fields.website === "string" ? entry.fields.website : null;
      jsonLd.push(
        ...ld(() =>
          personJsonLd({
            name: entry.title,
            url: canonical,
            description,
            imageUrl: avatar ? urlFor(avatar) : null,
            jobTitle: typeof entry.fields.role === "string" ? entry.fields.role : null,
            sameAs: website ? [website] : [],
          }),
        ),
      );
      break;
    }
    default:
      jsonLd.push(
        ...ld(() => webPageJsonLd({ name: entry.title, url: canonical, description, datePublished: entry.publishedAt, inLanguage: ctx.site.defaultLocale })),
      );
  }
  if (crumbs.length > 1) jsonLd.push(...ld(() => breadcrumbListJsonLd(crumbs)));
  jsonLd.push(...faqLd(entry.document, data.reusable));
  if (isHome) jsonLd.push(...siteLd(ctx, logoUrl));

  return (
    <>
      <EntryBody ctx={ctx} entry={entry} data={data} page={page} isHome={isHome} />
      <JsonLdScript data={jsonLd} nonce={nonce} />
    </>
  );
}

function EntryBody({ ctx, entry, data, page, isHome }: { ctx: SiteContext; entry: PublishedEntry; data: EntryPageData; page: number; isHome: boolean }) {
  const body = entry.document ? renderDocument(entry.document, data.renderOptions) : null;
  const hero = entry.featuredMediaId ? resolveImageFrom(data.media, urlFor, entry.featuredMediaId) : null;
  const heroAlt = entry.featuredMediaId ? (data.media.get(entry.featuredMediaId)?.alt ?? "") : "";

  if (entry.typeKey === "landing_page") {
    return (
      <div data-entry-type="landing_page">
        <h1 className="sr-only" data-testid="article-title">
          {entry.title}
        </h1>
        <div className="nx-landing prose max-w-none" data-testid="article-body">
          {body}
        </div>
      </div>
    );
  }

  const listingPath = isHome ? ctx.base : `${ctx.base}${entry.path}`;
  const taxonomy = TAXONOMY_LABEL[entry.typeKey];
  // Categories and tags (and custom types with such a field) carry a description; otherwise the summary is the lead.
  const lead = (typeof entry.fields.description === "string" && entry.fields.description.trim()) || entry.summary;

  return (
    <article className="nx-container py-10 sm:py-14" data-entry-type={entry.typeKey}>
      <div className="mx-auto max-w-3xl">
        {entry.typeKey === "post" ? <PostHeader ctx={ctx} entry={entry} summaries={data.summaries} /> : null}
        {entry.typeKey === "author" ? (
          <AuthorHeader entry={entry} data={data} />
        ) : entry.typeKey !== "post" ? (
          <header className="mb-8">
            {taxonomy ? <p className="text-sm font-medium uppercase tracking-wide text-[var(--site-muted-fg)]">{taxonomy}</p> : null}
            <h1 className="text-4xl font-bold tracking-tight sm:text-5xl" data-testid="article-title">
              {entry.title}
            </h1>
            {lead ? <p className="mt-4 text-lg text-[var(--site-muted-fg)]">{lead}</p> : null}
          </header>
        ) : null}
        {hero && entry.typeKey !== "author" ? (
          <SitePicture
            image={hero}
            alt={heroAlt}
            sizes="(min-width: 768px) 48rem, 100vw"
            priority
            className="mb-10 h-auto w-full rounded-[var(--site-radius)]"
            testId="article-hero"
          />
        ) : null}
        {body ? (
          <div className="prose max-w-none" data-testid="article-body">
            {body}
          </div>
        ) : null}
        {data.customFields.length ? <CustomFields fields={data.customFields} data={data} base={ctx.base} /> : null}
        {entry.typeKey === "post" ? <TagList ctx={ctx} entry={entry} summaries={data.summaries} /> : null}
        {data.listing ? (
          <section className="mt-14 border-t border-[var(--site-border)] pt-10" aria-labelledby="listing-heading">
            <h2 id="listing-heading" className="mb-8 text-2xl font-semibold tracking-tight">
              {entry.typeKey === "author" ? `Posts by ${entry.title}` : "Posts"}
            </h2>
            <PostListing
              items={data.listing.items}
              total={data.listing.total}
              page={page}
              perPage={ctx.site.settings.postsPerPage}
              media={data.media}
              base={ctx.base}
              path={listingPath}
              emptyTitle="No posts yet"
              emptyDescription={entry.typeKey === "author" ? "Posts by this author will appear here." : "Posts filed here will appear once they are published."}
              headingLevel={3}
            />
          </section>
        ) : null}
      </div>
    </article>
  );
}

const relationSummaries = (entry: PublishedEntry, summaries: Map<string, Summary>, key: string) =>
  (entry.relations[key] ?? []).flatMap((id) => {
    const s = summaries.get(id);
    return s ? [{ id, ...s }] : [];
  });

function PostHeader({ ctx, entry, summaries }: { ctx: SiteContext; entry: PublishedEntry; summaries: Map<string, Summary> }) {
  const categories = relationSummaries(entry, summaries, POST_RELATIONS.categories);
  const authors = relationSummaries(entry, summaries, POST_RELATIONS.authors);
  return (
    <header className="mb-8">
      {categories.length ? (
        <ul className="mb-3 flex flex-wrap gap-2" aria-label="Categories">
          {categories.map((c) => (
            <li key={c.id}>
              <a href={`${ctx.base}${c.path}`} className="nx-link text-sm font-medium uppercase tracking-wide">
                {c.title}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl" data-testid="article-title">
        {entry.title}
      </h1>
      {entry.summary ? <p className="mt-4 text-lg text-[var(--site-muted-fg)]">{entry.summary}</p> : null}
      <p className="mt-4 text-sm text-[var(--site-muted-fg)]" data-testid="article-byline">
        {authors.length ? (
          <>
            By{" "}
            {authors.map((a, i) => (
              <span key={a.id}>
                {i > 0 ? (i === authors.length - 1 ? " and " : ", ") : null}
                <a href={`${ctx.base}${a.path}`} className="nx-link font-medium" rel="author">
                  {a.title}
                </a>
              </span>
            ))}
            <span aria-hidden="true"> · </span>
          </>
        ) : null}
        <time dateTime={entry.publishedAt}>{formatDate(entry.publishedAt)}</time>
        {Date.parse(entry.updatedAt) - Date.parse(entry.publishedAt) > 86_400_000 ? (
          <>
            <span aria-hidden="true"> · </span>
            Updated <time dateTime={entry.updatedAt}>{formatDate(entry.updatedAt)}</time>
          </>
        ) : null}
      </p>
    </header>
  );
}

function TagList({ ctx, entry, summaries }: { ctx: SiteContext; entry: PublishedEntry; summaries: Map<string, Summary> }) {
  const tags = relationSummaries(entry, summaries, POST_RELATIONS.tags);
  if (!tags.length) return null;
  return (
    <footer className="mt-10 border-t border-[var(--site-border)] pt-6">
      <h2 className="sr-only">Tags</h2>
      <ul className="flex flex-wrap gap-2">
        {tags.map((t) => (
          <li key={t.id}>
            <a
              href={`${ctx.base}${t.path}`}
              className="inline-flex rounded-full border border-[var(--site-border)] bg-[var(--site-muted)] px-3 py-1 text-sm hover:border-[var(--site-primary)]"
            >
              #{t.title}
            </a>
          </li>
        ))}
      </ul>
    </footer>
  );
}

function AuthorHeader({ entry, data }: { entry: PublishedEntry; data: EntryPageData }) {
  const avatarId = isUuidString(entry.fields.avatar) ? entry.fields.avatar.toLowerCase() : null;
  const avatar = avatarId ? resolveImageFrom(data.media, urlFor, avatarId) : null;
  const role = typeof entry.fields.role === "string" ? entry.fields.role : null;
  const website = typeof entry.fields.website === "string" ? safeHost(entry.fields.website) : null;
  return (
    <header className="mb-8 flex flex-col gap-6 sm:flex-row sm:items-center">
      {avatar ? <SitePicture image={avatar} alt={entry.title} sizes="8rem" priority className="size-32 shrink-0 rounded-full object-cover" /> : null}
      <div>
        <p className="text-sm font-medium uppercase tracking-wide text-[var(--site-muted-fg)]">Author</p>
        <h1 className="text-4xl font-bold tracking-tight" data-testid="article-title">
          {entry.title}
        </h1>
        {role ? <p className="mt-1 text-lg text-[var(--site-muted-fg)]">{role}</p> : null}
        {entry.summary ? <p className="mt-3">{entry.summary}</p> : null}
        {website ? (
          <p className="mt-3">
            <a href={website.href} className="nx-link font-medium" rel="me noopener noreferrer">
              {website.host}
            </a>
          </p>
        ) : null}
      </div>
    </header>
  );
}

function CustomFields({ fields, data, base }: { fields: EntryPageData["customFields"]; data: EntryPageData; base: string }) {
  const rendered = fields.flatMap((f) => {
    const node = <FieldValueView value={f.value} data={data} base={base} />;
    return hasContent(f.value, data) ? [{ key: f.key, node }] : [];
  });
  if (!rendered.length) return null;
  return (
    <section className="mt-10 rounded-[var(--site-radius)] border border-[var(--site-border)] bg-[var(--site-surface)] p-6" aria-labelledby="details-heading">
      <h2 id="details-heading" className="mb-4 text-lg font-semibold">
        Details
      </h2>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,12rem)_1fr]" data-testid="custom-fields">
        {rendered.map((r) => (
          <div key={r.key} className="contents">
            <dt className="font-medium text-[var(--site-muted-fg)]">{humanizeKey(r.key)}</dt>
            <dd className="min-w-0 break-words">{r.node}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function hasContent(v: FieldValue, data: EntryPageData): boolean {
  if (v.kind === "ref")
    return (
      data.summaries.has(v.id) || resolveImageFrom(data.media, urlFor, v.id) !== null || !!data.media.get(v.id)?.variants.some((x) => x.variant === "file")
    );
  if (v.kind === "list") return v.items.some((i) => hasContent(i, data));
  return true;
}

/** Field values are rendered as text, links or images built by React; stored strings never become HTML. */
function FieldValueView({ value, data, base }: { value: FieldValue; data: EntryPageData; base: string }) {
  switch (value.kind) {
    case "text":
      return <span className="whitespace-pre-line">{value.value}</span>;
    case "url":
      return (
        <a href={value.value} className="nx-link" rel="nofollow noopener noreferrer">
          {value.value}
        </a>
      );
    case "date":
      return (
        <time dateTime={value.value}>
          {/T/.test(value.value)
            ? new Intl.DateTimeFormat("en", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" }).format(new Date(value.value)) + " UTC"
            : formatDate(value.value)}
        </time>
      );
    case "ref": {
      const s = data.summaries.get(value.id);
      if (s) {
        return (
          <a href={`${base}${s.path}`} className="nx-link">
            {s.title}
          </a>
        );
      }
      const img = resolveImageFrom(data.media, urlFor, value.id);
      if (img)
        return (
          <SitePicture
            image={img}
            alt={data.media.get(value.id)?.alt ?? ""}
            sizes="(min-width: 768px) 32rem, 100vw"
            className="h-auto max-w-full rounded-[var(--site-radius)]"
          />
        );
      const m = data.media.get(value.id);
      const file = m?.variants.find((x) => x.variant === "file");
      if (m && file) {
        return (
          <a href={urlFor({ assetId: value.id, ...file })} className="nx-link" download>
            {m.filename}
          </a>
        );
      }
      return null;
    }
    case "list":
      return (
        <ul className="flex flex-wrap gap-x-3 gap-y-1">
          {value.items
            .filter((i) => hasContent(i, data))
            .map((i, idx) => (
              <li key={idx}>
                <FieldValueView value={i} data={data} base={base} />
              </li>
            ))}
        </ul>
      );
  }
}

function breadcrumbs(ctx: SiteContext, entry: PublishedEntry, data: EntryPageData, url: string, isHome: boolean): { name: string; url: string }[] {
  if (isHome) return [];
  const items = [{ name: ctx.site.name, url: ctx.siteUrl }];
  if (entry.typeKey === "post") {
    const first = (entry.relations[POST_RELATIONS.categories] ?? []).map((id) => data.summaries.get(id)).find(Boolean);
    if (first) items.push({ name: first.title, url: `${ctx.siteUrl}${first.path}` });
  }
  items.push({ name: entry.title, url });
  return items;
}

function truncate(s: string, n: number): string {
  const t = s.trim();
  return t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}\u2026`;
}

function safeHost(value: string): { href: string; host: string } | null {
  if (!/^https?:\/\/[^\s]+$/i.test(value)) return null;
  try {
    return { href: value, host: new URL(value).host };
  } catch {
    return null;
  }
}
