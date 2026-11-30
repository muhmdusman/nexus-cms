import type { ZodType } from "zod";
import { schemaFromFields, linkHref } from "../schema.ts";
import { Img, resolve } from "../image.tsx";
import { cn, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface LogoItem {
  image: string;
  name: string;
  url: string;
}

export interface LogoCloudData {
  heading: string;
  items: LogoItem[];
}

const fields: FieldDef[] = [
  { name: "heading", label: "Heading", kind: "text", maxLength: 120 },
  {
    name: "items",
    label: "Logos",
    kind: "list",
    itemLabel: "Logo",
    maxItems: 24,
    itemFields: [
      { name: "image", label: "Logo", kind: "image", required: true },
      { name: "name", label: "Name", kind: "text", required: true, maxLength: 80, hint: "Used as the alt text" },
      { name: "url", label: "Link", kind: "url" },
    ],
  },
];

export const logoCloud: BlockDefinition<LogoCloudData> = {
  type: "logo_cloud",
  label: "Logo cloud",
  description: "Logos of customers, partners or press.",
  category: "media",
  fields,
  schema: schemaFromFields(fields) as ZodType<LogoCloudData>,
  defaults: { heading: "Trusted by", items: [] },
  Render({ data, ctx }) {
    const items = data.items.flatMap((item) => {
      const image = resolve(ctx, item.image);
      return image ? [{ ...item, image }] : [];
    });
    if (items.length === 0) return null;
    return (
      <section className={s.section}>
        <div className={cn(s.container, "grid gap-8")}>
          {data.heading ? <h2 className={cn(s.heading, "text-center text-xl sm:text-2xl")}>{data.heading}</h2> : null}
          <ul className="flex flex-wrap items-center justify-center gap-x-10 gap-y-6">
            {items.map((item, i) => {
              const img = <Img image={item.image} alt={item.name} className="h-10 w-auto object-contain" />;
              return (
                <li key={i}>
                  {item.url ? (
                    <a href={linkHref(ctx, item.url)} className={cn("inline-block rounded-sm", s.focus)}>
                      {img}
                    </a>
                  ) : (
                    img
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    );
  },
};
