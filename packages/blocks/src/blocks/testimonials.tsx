import type { ZodType } from "zod";
import { schemaFromFields } from "../schema.ts";
import { Img, resolve } from "../image.tsx";
import { cn, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface Testimonial {
  quote: string;
  author: string;
  role: string;
  image: string | null;
}

export interface TestimonialsData {
  heading: string;
  items: Testimonial[];
}

const fields: FieldDef[] = [
  { name: "heading", label: "Heading", kind: "text", maxLength: 120 },
  {
    name: "items",
    label: "Testimonials",
    kind: "list",
    itemLabel: "Testimonial",
    maxItems: 12,
    itemFields: [
      { name: "quote", label: "Quote", kind: "textarea", required: true, maxLength: 800 },
      { name: "author", label: "Author", kind: "text", required: true, maxLength: 80 },
      { name: "role", label: "Role or company", kind: "text", maxLength: 120 },
      { name: "image", label: "Photo", kind: "image" },
    ],
  },
];

export const testimonials: BlockDefinition<TestimonialsData> = {
  type: "testimonials",
  label: "Testimonials",
  description: "Quotes from customers or readers.",
  category: "marketing",
  fields,
  schema: schemaFromFields(fields) as ZodType<TestimonialsData>,
  defaults: {
    heading: "What people say",
    items: [{ quote: "Add a quote from a happy customer here.", author: "Customer name", role: "", image: null }],
  },
  Render({ data, ctx }) {
    if (data.items.length === 0) return null;
    return (
      <section className={s.section}>
        <div className={cn(s.container, "grid gap-10")}>
          {data.heading ? <h2 className={s.heading}>{data.heading}</h2> : null}
          <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {data.items.map((t, i) => {
              const photo = resolve(ctx, t.image);
              return (
                <li key={i}>
                  <figure className={cn(s.card, "flex h-full flex-col gap-6 p-6")}>
                    <blockquote className="flex-1 text-lg">
                      <p>{t.quote}</p>
                    </blockquote>
                    <figcaption className="flex items-center gap-3">
                      {photo ? <Img image={photo} alt={t.author} className="size-12 rounded-full object-cover" /> : null}
                      <span className="grid">
                        <span className="font-semibold">{t.author}</span>
                        {t.role ? <span className={cn(s.muted, "text-sm")}>{t.role}</span> : null}
                      </span>
                    </figcaption>
                  </figure>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    );
  },
};
