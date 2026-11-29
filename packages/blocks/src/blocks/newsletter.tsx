import type { ZodType } from "zod";
import { isHttpsUrl, schemaFromFields } from "../schema.ts";
import { cn, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface NewsletterData {
  heading: string;
  text: string;
  action: string;
  emailFieldName: string;
  buttonLabel: string;
}

const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_.\-[\]]{0,63}$/;

const fields: FieldDef[] = [
  { name: "heading", label: "Heading", kind: "text", maxLength: 120 },
  { name: "text", label: "Text", kind: "textarea", maxLength: 500 },
  {
    name: "action",
    label: "Form action URL",
    kind: "url",
    required: true,
    hint: "The https:// signup URL from your newsletter provider",
  },
  {
    name: "emailFieldName",
    label: "Email field name",
    kind: "text",
    required: true,
    maxLength: 64,
    hint: "The input name your provider expects, usually email or EMAIL",
  },
  { name: "buttonLabel", label: "Button label", kind: "text", required: true, maxLength: 40 },
];

export const newsletter: BlockDefinition<NewsletterData> = {
  type: "newsletter",
  label: "Newsletter signup",
  description: "An email signup form that posts to your newsletter provider.",
  category: "marketing",
  fields,
  schema: (schemaFromFields(fields) as ZodType<NewsletterData>)
    .refine((d) => isHttpsUrl(d.action), { message: "Form action URL must start with https://", path: ["action"] })
    .refine((d) => FIELD_NAME.test(d.emailFieldName), {
      message: "Email field name may only contain letters, digits, _ . - [ ]",
      path: ["emailFieldName"],
    }),
  defaults: {
    heading: "Subscribe to the newsletter",
    text: "Get new articles in your inbox. Unsubscribe at any time.",
    action: "https://example.com/subscribe",
    emailFieldName: "email",
    buttonLabel: "Subscribe",
  },
  Render({ data }) {
    return (
      <section className={s.section}>
        <div className={cn(s.container, s.card, "grid max-w-3xl gap-6 p-8")}>
          <div className="grid gap-2">
            {data.heading ? <h2 className={cn(s.heading, "text-2xl sm:text-3xl")}>{data.heading}</h2> : null}
            {data.text ? <p className={s.muted}>{data.text}</p> : null}
          </div>
          <form method="post" action={data.action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="grid flex-1 gap-1.5">
              <span className="text-sm font-medium">Email address</span>
              <input
                type="email"
                name={data.emailFieldName}
                required
                autoComplete="email"
                inputMode="email"
                placeholder="you@example.com"
                className={cn(
                  "min-h-11 w-full rounded-[var(--site-radius,0.5rem)] border border-[var(--site-border,#e5e7eb)] bg-[var(--site-bg,#ffffff)] px-3 py-2 text-base text-[var(--site-fg,#111827)]",
                  s.focus,
                )}
              />
            </label>
            <button type="submit" className={cn(s.buttonPrimary, s.focus)}>
              {data.buttonLabel}
            </button>
          </form>
        </div>
      </section>
    );
  },
};
