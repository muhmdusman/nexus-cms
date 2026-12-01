import type { ZodType } from "zod";
import { isSafeUrl } from "../schema.ts";
import { schemaFromFields } from "../schema.ts";
import { Img } from "../image.tsx";
import { cn, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface ArticleListData {
  heading: string;
  count: number;
  layout: "grid" | "list";
}

const fields: FieldDef[] = [
  { name: "heading", label: "Heading", kind: "text", maxLength: 120 },
  { name: "count", label: "Number of articles", kind: "number", min: 1, max: 12 },
  {
    name: "layout",
    label: "Layout",
    kind: "select",
    options: [
      { value: "grid", label: "Grid" },
      { value: "list", label: "List" },
    ],
  },
];

function formatDate(value: string): { iso: string; label: string } | null {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return {
    iso: d.toISOString(),
    label: new Intl.DateTimeFormat("en", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(d),
  };
}

export const articleList: BlockDefinition<ArticleListData> = {
  type: "article_list",
  label: "Recent articles",
  description: "The latest published entries of this site.",
  category: "content",
  fields,
  schema: (schemaFromFields(fields) as ZodType<ArticleListData>).refine((d) => Number.isInteger(d.count), {
    message: "Number of articles must be a whole number",
    path: ["count"],
  }),
  defaults: { heading: "Latest articles", count: 3, layout: "grid" },
  Render({ data, ctx }) {
    const entries = ctx.recentEntries.filter((e) => typeof e.href === "string" && isSafeUrl(e.href)).slice(0, data.count);
    const grid = data.layout === "grid";
    return (
      <section className={s.section}>
        <div className={cn(s.container, "grid gap-8")}>
          {data.heading ? <h2 className={s.heading}>{data.heading}</h2> : null}
          {entries.length === 0 ? (
            <p className={cn(s.card, s.muted, "p-8 text-center")}>No articles have been published yet.</p>
          ) : (
            <ul className={grid ? "grid gap-6 sm:grid-cols-2 lg:grid-cols-3" : "grid divide-y divide-[var(--site-border,#e5e7eb)]"}>
              {entries.map((entry, i) => {
                const date = entry.date ? formatDate(entry.date) : null;
                return (
                  <li key={`${entry.href}-${i}`} className={grid ? "" : "py-6 first:pt-0"}>
                    <article className={cn(grid ? cn(s.card, "flex h-full flex-col overflow-hidden") : "flex flex-col gap-4 sm:flex-row")}>
                      {entry.image ? (
                        <Img
                          image={entry.image}
                          alt={entry.image.alt}
                          className={grid ? "aspect-video w-full object-cover" : "aspect-video w-full rounded-[var(--site-radius,0.5rem)] object-cover sm:w-56"}
                        />
                      ) : null}
                      <div className={cn("grid content-start gap-2", grid ? "p-5" : "")}>
                        <h3 className={s.subheading}>
                          <a href={entry.href} className={cn("rounded-sm hover:underline", s.focus)}>
                            {entry.title}
                          </a>
                        </h3>
                        {date ? (
                          <time dateTime={date.iso} className={cn(s.muted, "text-sm")}>
                            {date.label}
                          </time>
                        ) : null}
                        {entry.summary ? <p className={s.muted}>{entry.summary}</p> : null}
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    );
  },
};
