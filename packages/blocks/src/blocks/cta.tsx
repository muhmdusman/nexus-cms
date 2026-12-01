import type { ZodType } from "zod";
import { schemaFromFields, linkHref } from "../schema.ts";
import { cn, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface CtaData {
  heading: string;
  text: string;
  buttonLabel: string;
  buttonUrl: string;
  tone: "primary" | "muted" | "plain";
}

const fields: FieldDef[] = [
  { name: "heading", label: "Heading", kind: "text", required: true, maxLength: 120 },
  { name: "text", label: "Text", kind: "textarea", maxLength: 500 },
  { name: "buttonLabel", label: "Button label", kind: "text", required: true, maxLength: 40 },
  { name: "buttonUrl", label: "Button URL", kind: "url", required: true },
  {
    name: "tone",
    label: "Style",
    kind: "select",
    options: [
      { value: "primary", label: "Brand color" },
      { value: "muted", label: "Subtle" },
      { value: "plain", label: "Plain" },
    ],
  },
];

const tones: Record<CtaData["tone"], { box: string; heading: string; text: string; button: string }> = {
  primary: {
    box: "bg-[var(--site-primary,#1d4ed8)]",
    heading: "text-[var(--site-primary-fg,#ffffff)]",
    text: "text-[var(--site-primary-fg,#ffffff)]",
    button:
      "inline-flex min-h-11 items-center justify-center rounded-[var(--site-radius,0.5rem)] bg-[var(--site-primary-fg,#ffffff)] px-5 py-2.5 text-base font-semibold text-[var(--site-primary,#1d4ed8)] hover:opacity-90 outline-none focus-visible:ring-2 focus-visible:ring-[var(--site-primary-fg,#ffffff)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--site-primary,#1d4ed8)]",
  },
  muted: {
    box: "bg-[var(--site-muted,#f3f4f6)]",
    heading: "text-[var(--site-fg,#111827)]",
    text: "text-[var(--site-muted-fg,#4b5563)]",
    button: cn(s.buttonPrimary, s.focus),
  },
  plain: {
    box: "border border-[var(--site-border,#e5e7eb)] bg-[var(--site-bg,#ffffff)]",
    heading: "text-[var(--site-fg,#111827)]",
    text: "text-[var(--site-muted-fg,#4b5563)]",
    button: cn(s.buttonPrimary, s.focus),
  },
};

export const cta: BlockDefinition<CtaData> = {
  type: "cta",
  label: "Call to action",
  description: "A short pitch with one prominent button.",
  category: "marketing",
  fields,
  schema: schemaFromFields(fields) as ZodType<CtaData>,
  defaults: {
    heading: "Ready to get started?",
    text: "Tell readers what happens when they click.",
    buttonLabel: "Contact us",
    buttonUrl: "/contact",
    tone: "primary",
  },
  Render({ data, ctx }) {
    const t = tones[data.tone];
    return (
      <section className={s.section}>
        <div
          className={cn(
            s.container,
            "flex flex-col items-start gap-6 rounded-[var(--site-radius,0.5rem)] p-8 sm:flex-row sm:items-center sm:justify-between sm:p-12",
            t.box,
          )}
        >
          <div className="grid gap-2">
            <h2 className={cn(s.heading, "text-2xl sm:text-3xl", t.heading)}>{data.heading}</h2>
            {data.text ? <p className={cn("text-lg", t.text)}>{data.text}</p> : null}
          </div>
          <a href={linkHref(ctx, data.buttonUrl)} className={cn(t.button, "shrink-0")}>
            {data.buttonLabel}
          </a>
        </div>
      </section>
    );
  },
};
