import type { ZodType } from "zod";
import { schemaFromFields } from "../schema.ts";
import { cn, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface FaqItem {
  question: string;
  answer: string;
}

export interface FaqData {
  heading: string;
  items: FaqItem[];
}

const fields: FieldDef[] = [
  { name: "heading", label: "Heading", kind: "text", maxLength: 120 },
  {
    name: "items",
    label: "Questions",
    kind: "list",
    itemLabel: "Question",
    maxItems: 30,
    itemFields: [
      { name: "question", label: "Question", kind: "text", required: true, maxLength: 200 },
      { name: "answer", label: "Answer", kind: "textarea", required: true, maxLength: 2000 },
    ],
  },
];

export const faq: BlockDefinition<FaqData> = {
  type: "faq",
  label: "FAQ",
  description: "Frequently asked questions. Also emitted as FAQPage structured data.",
  category: "content",
  fields,
  schema: schemaFromFields(fields) as ZodType<FaqData>,
  defaults: {
    heading: "Frequently asked questions",
    items: [{ question: "What is this?", answer: "Answer the question in a sentence or two." }],
  },
  Render({ data }) {
    if (data.items.length === 0) return null;
    return (
      <section className={s.section}>
        <div className={cn(s.container, "grid max-w-3xl gap-8")}>
          {data.heading ? <h2 className={s.heading}>{data.heading}</h2> : null}
          <ul className="grid divide-y divide-[var(--site-border,#e5e7eb)] border-y border-[var(--site-border,#e5e7eb)]">
            {data.items.map((item, i) => (
              <li key={i}>
                <details className="group py-4">
                  <summary
                    className={cn(
                      "flex cursor-pointer list-none items-center justify-between gap-4 rounded-sm text-lg font-semibold [&::-webkit-details-marker]:hidden",
                      s.focus,
                    )}
                  >
                    {item.question}
                    <span
                      aria-hidden="true"
                      className="text-2xl leading-none text-[var(--site-muted-fg,#4b5563)] group-open:rotate-45 motion-safe:transition-transform"
                    >
                      +
                    </span>
                  </summary>
                  <div className={cn(s.muted, "mt-3 whitespace-pre-line")}>{item.answer}</div>
                </details>
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  },
};
