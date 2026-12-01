import type { ZodType } from "zod";
import { schemaFromFields } from "../schema.ts";
import { cn, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface StatItem {
  value: string;
  label: string;
}

export interface StatsData {
  heading: string;
  items: StatItem[];
}

const fields: FieldDef[] = [
  { name: "heading", label: "Heading", kind: "text", maxLength: 120 },
  {
    name: "items",
    label: "Stats",
    kind: "list",
    itemLabel: "Stat",
    maxItems: 8,
    itemFields: [
      { name: "value", label: "Value", kind: "text", required: true, maxLength: 20, hint: "For example 99.9% or 10k+" },
      { name: "label", label: "Label", kind: "text", required: true, maxLength: 80 },
    ],
  },
];

export const stats: BlockDefinition<StatsData> = {
  type: "stats",
  label: "Stats",
  description: "Key numbers with short labels.",
  category: "marketing",
  fields,
  schema: schemaFromFields(fields) as ZodType<StatsData>,
  defaults: {
    heading: "",
    items: [
      { value: "10k+", label: "Readers every month" },
      { value: "99.9%", label: "Uptime" },
      { value: "24/7", label: "Support" },
    ],
  },
  Render({ data }) {
    if (data.items.length === 0) return null;
    return (
      <section className={s.section}>
        <div className={cn(s.container, "grid gap-8")}>
          {data.heading ? <h2 className={cn(s.heading, "text-center")}>{data.heading}</h2> : null}
          <ul className="grid grid-cols-2 gap-6 md:grid-cols-4">
            {data.items.map((item, i) => (
              <li key={i} className="grid content-start gap-1 text-center">
                <p className="text-4xl font-bold text-[var(--site-primary,#1d4ed8)]">{item.value}</p>
                <p className={s.muted}>{item.label}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  },
};
