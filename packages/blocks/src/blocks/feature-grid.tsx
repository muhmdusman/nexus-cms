import type { ZodType } from "zod";
import { ICONS, ICON_NAMES, type IconName } from "@nexus-cms/ui/icons";
import { schemaFromFields } from "../schema.ts";
import { cn, gridCols, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface FeatureItem {
  icon: IconName;
  title: string;
  text: string;
}

export interface FeatureGridData {
  heading: string;
  intro: string;
  items: FeatureItem[];
  columns: "2" | "3" | "4";
}

const iconLabel = (name: string) => name.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

const fields: FieldDef[] = [
  { name: "heading", label: "Heading", kind: "text", maxLength: 120 },
  { name: "intro", label: "Introduction", kind: "textarea", maxLength: 500 },
  {
    name: "items",
    label: "Features",
    kind: "list",
    itemLabel: "Feature",
    maxItems: 12,
    itemFields: [
      { name: "icon", label: "Icon", kind: "select", options: ICON_NAMES.map((n) => ({ value: n, label: iconLabel(n) })) },
      { name: "title", label: "Title", kind: "text", required: true, maxLength: 80 },
      { name: "text", label: "Text", kind: "textarea", maxLength: 400 },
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

export const featureGrid: BlockDefinition<FeatureGridData> = {
  type: "feature_grid",
  label: "Feature grid",
  description: "Features or benefits in a grid, each with an icon.",
  category: "marketing",
  fields,
  schema: schemaFromFields(fields) as ZodType<FeatureGridData>,
  defaults: {
    heading: "Why choose us",
    intro: "",
    items: [
      { icon: "zap", title: "Fast", text: "Pages load quickly on every device." },
      { icon: "shield", title: "Secure", text: "Your data is protected by default." },
      { icon: "users", title: "Collaborative", text: "Work together with your whole team." },
    ],
    columns: "3",
  },
  Render({ data }) {
    if (data.items.length === 0 && !data.heading) return null;
    return (
      <section className={s.section}>
        <div className={cn(s.container, "grid gap-10")}>
          {data.heading || data.intro ? (
            <div className="grid max-w-2xl gap-3">
              {data.heading ? <h2 className={s.heading}>{data.heading}</h2> : null}
              {data.intro ? <p className={s.lead}>{data.intro}</p> : null}
            </div>
          ) : null}
          {data.items.length > 0 ? (
            <ul className={cn("grid gap-8", gridCols[data.columns])}>
              {data.items.map((item, i) => {
                const Icon = ICONS[item.icon];
                return (
                  <li key={i} className="grid content-start gap-3">
                    <span
                      aria-hidden="true"
                      className="inline-flex size-11 items-center justify-center rounded-[var(--site-radius,0.5rem)] bg-[var(--site-muted,#f3f4f6)] text-[var(--site-primary,#1d4ed8)]"
                    >
                      <Icon className="size-5" />
                    </span>
                    <h3 className={s.subheading}>{item.title}</h3>
                    {item.text ? <p className={s.muted}>{item.text}</p> : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </section>
    );
  },
};
