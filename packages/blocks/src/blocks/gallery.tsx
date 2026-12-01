import type { ZodType } from "zod";
import { schemaFromFields } from "../schema.ts";
import { Img, resolve } from "../image.tsx";
import { cn, gridCols, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface GalleryItem {
  image: string;
  caption: string;
}

export interface GalleryData {
  heading: string;
  items: GalleryItem[];
  columns: "2" | "3" | "4";
}

const fields: FieldDef[] = [
  { name: "heading", label: "Heading", kind: "text", maxLength: 120 },
  {
    name: "items",
    label: "Images",
    kind: "list",
    itemLabel: "Image",
    maxItems: 48,
    itemFields: [
      { name: "image", label: "Image", kind: "image", required: true },
      { name: "caption", label: "Caption", kind: "text", maxLength: 200, hint: "Shown below the image and used as its alt text" },
    ],
  },
  {
    name: "columns",
    label: "Columns",
    kind: "select",
    options: [
      { value: "3", label: "3" },
      { value: "2", label: "2" },
      { value: "4", label: "4" },
    ],
  },
];

export const gallery: BlockDefinition<GalleryData> = {
  type: "gallery",
  label: "Gallery",
  description: "A grid of images with optional captions.",
  category: "media",
  fields,
  schema: schemaFromFields(fields) as ZodType<GalleryData>,
  defaults: { heading: "", items: [], columns: "3" },
  Render({ data, ctx }) {
    const items = data.items.flatMap((item) => {
      const image = resolve(ctx, item.image);
      return image ? [{ image, caption: item.caption }] : [];
    });
    if (items.length === 0) return null;
    return (
      <section className={s.section}>
        <div className={cn(s.container, "grid gap-8")}>
          {data.heading ? <h2 className={s.heading}>{data.heading}</h2> : null}
          <ul className={cn("grid grid-cols-1 gap-4", gridCols[data.columns])}>
            {items.map(({ image, caption }, i) => (
              <li key={i}>
                <figure className="grid gap-2">
                  <Img image={image} alt={caption} className="w-full rounded-[var(--site-radius,0.5rem)] object-cover" />
                  {caption ? <figcaption className={cn(s.muted, "text-sm")}>{caption}</figcaption> : null}
                </figure>
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  },
};
