import type { PublishedListEntry } from "@nexus-cms/content";
import type { ResolvedImage } from "@nexus-cms/editor";
import { EmptyState, Pagination } from "@nexus-cms/ui";
import { resolveImageFrom, type MediaMap } from "@/lib/render";
import { pageCount, withPage } from "@/lib/public-site";
import { urlFor } from "./data";

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(new Date(iso));
}

/** Responsive <picture> from processed variants (AVIF and WebP sources, intrinsic size against layout shift). */
export function SitePicture({
  image,
  alt,
  sizes,
  className,
  priority,
  testId,
}: {
  image: ResolvedImage;
  alt: string;
  sizes: string;
  className?: string;
  priority?: boolean;
  testId?: string;
}) {
  return (
    <picture>
      {image.sources?.map((s) => (
        <source key={s.type} type={s.type} srcSet={s.srcSet} sizes={sizes} />
      ))}
      {}
      <img
        src={image.src}
        alt={alt}
        {...(image.width ? { width: image.width } : {})}
        {...(image.height ? { height: image.height } : {})}
        className={className}
        decoding="async"
        {...(priority ? { fetchPriority: "high" as const } : { loading: "lazy" as const })}
        {...(testId ? { "data-testid": testId } : {})}
      />
    </picture>
  );
}

/** List of published posts with featured image, date and summary. */
export function PostList({ items, media, base, headingLevel = 2 }: { items: PublishedListEntry[]; media: MediaMap; base: string; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <ul className="grid gap-10" data-testid="post-list">
      {items.map((i) => {
        const img = i.featuredMediaId ? resolveImageFrom(media, urlFor, i.featuredMediaId) : null;
        const href = `${base}${i.path}`;
        const summary = i.summary || i.description;
        return (
          <li key={i.entryId}>
            <article className="group grid gap-4 sm:grid-cols-[minmax(0,14rem)_1fr] sm:items-start">
              {img ? (
                <a
                  href={href}
                  tabIndex={-1}
                  aria-hidden="true"
                  className="block overflow-hidden rounded-[var(--site-radius)] border border-[var(--site-border)]"
                >
                  <SitePicture image={img} alt="" sizes="(min-width: 640px) 14rem, 100vw" className="aspect-video h-auto w-full object-cover" />
                </a>
              ) : null}
              <div className={img ? "" : "sm:col-span-2"}>
                <H className="text-xl font-semibold tracking-tight">
                  <a
                    href={href}
                    className="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-[var(--site-primary)]"
                    data-testid="post-link"
                  >
                    {i.title}
                  </a>
                </H>
                <time dateTime={i.publishedAt} className="mt-1 block text-sm text-[var(--site-muted-fg)]">
                  {formatDate(i.publishedAt)}
                </time>
                {summary ? <p className="mt-2 text-[var(--site-muted-fg)]">{summary}</p> : null}
              </div>
            </article>
          </li>
        );
      })}
    </ul>
  );
}

/** A post list with its empty state and pagination. `path` is the site-relative URL of the listing page. */
export function PostListing({
  items,
  total,
  page,
  perPage,
  media,
  base,
  path,
  emptyTitle,
  emptyDescription,
  headingLevel,
}: {
  items: PublishedListEntry[];
  total: number;
  page: number;
  perPage: number;
  media: MediaMap;
  base: string;
  path: string;
  emptyTitle: string;
  emptyDescription?: string;
  headingLevel?: 2 | 3;
}) {
  if (items.length === 0) {
    return <EmptyState title={emptyTitle} {...(emptyDescription ? { description: emptyDescription } : {})} headingLevel={headingLevel ?? 2} />;
  }
  return (
    <div className="grid gap-10">
      <PostList items={items} media={media} base={base} {...(headingLevel ? { headingLevel } : {})} />
      <Pagination page={page} pageCount={pageCount(total, perPage)} hrefForPage={(n) => withPage(path, n)} />
    </div>
  );
}
