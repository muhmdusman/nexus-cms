import type { ZodType } from "zod";
import { ICONS } from "@nexus-cms/ui/icons";
import { schemaFromFields, linkHref } from "../schema.ts";
import { cn, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface PricingPlan {
  name: string;
  price: string;
  period: string;
  description: string;
  features: string;
  ctaLabel: string;
  ctaUrl: string;
  highlighted: boolean;
}

export interface PricingData {
  heading: string;
  plans: PricingPlan[];
}

const fields: FieldDef[] = [
  { name: "heading", label: "Heading", kind: "text", maxLength: 120 },
  {
    name: "plans",
    label: "Plans",
    kind: "list",
    itemLabel: "Plan",
    maxItems: 4,
    itemFields: [
      { name: "name", label: "Name", kind: "text", required: true, maxLength: 60 },
      { name: "price", label: "Price", kind: "text", required: true, maxLength: 20, hint: "For example $29 or Free" },
      { name: "period", label: "Period", kind: "text", maxLength: 20, hint: "For example /month" },
      { name: "description", label: "Description", kind: "textarea", maxLength: 300 },
      { name: "features", label: "Features", kind: "textarea", maxLength: 2000, hint: "One feature per line" },
      { name: "ctaLabel", label: "Button label", kind: "text", maxLength: 40 },
      { name: "ctaUrl", label: "Button URL", kind: "url" },
      { name: "highlighted", label: "Highlight this plan", kind: "boolean" },
    ],
  },
];

export function featureLines(features: string): string[] {
  return features
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

export const pricing: BlockDefinition<PricingData> = {
  type: "pricing",
  label: "Pricing",
  description: "Compare plans side by side.",
  category: "marketing",
  fields,
  schema: schemaFromFields(fields) as ZodType<PricingData>,
  defaults: {
    heading: "Pricing",
    plans: [
      {
        name: "Starter",
        price: "Free",
        period: "",
        description: "For trying things out.",
        features: "1 site\nCommunity support",
        ctaLabel: "Start free",
        ctaUrl: "/signup",
        highlighted: false,
      },
      {
        name: "Pro",
        price: "$29",
        period: "/month",
        description: "For growing teams.",
        features: "10 sites\nPriority support\nCustom domains",
        ctaLabel: "Choose Pro",
        ctaUrl: "/signup?plan=pro",
        highlighted: true,
      },
    ],
  },
  Render({ data, ctx }) {
    if (data.plans.length === 0) return null;
    return (
      <section className={s.section}>
        <div className={cn(s.container, "grid gap-10")}>
          {data.heading ? <h2 className={cn(s.heading, "text-center")}>{data.heading}</h2> : null}
          <ul
            className={cn(
              "grid gap-6",
              data.plans.length > 1 ? "md:grid-cols-2" : "",
              data.plans.length > 2 ? "lg:grid-cols-3" : "",
              data.plans.length > 3 ? "xl:grid-cols-4" : "",
            )}
          >
            {data.plans.map((plan, i) => {
              const lines = featureLines(plan.features);
              return (
                <li
                  key={i}
                  className={cn(
                    s.card,
                    "flex flex-col gap-6 p-6",
                    plan.highlighted ? "border-2 border-[var(--site-primary,#1d4ed8)] bg-[var(--site-bg,#ffffff)] shadow-lg" : "",
                  )}
                >
                  <div className="grid gap-2">
                    <h3 className={s.subheading}>
                      {plan.name}
                      {plan.highlighted ? (
                        <span className="ml-2 rounded-full bg-[var(--site-primary,#1d4ed8)] px-2 py-0.5 align-middle text-xs font-semibold text-[var(--site-primary-fg,#ffffff)]">
                          Recommended
                        </span>
                      ) : null}
                    </h3>
                    <p>
                      <span className="text-4xl font-bold">{plan.price}</span>
                      {plan.period ? <span className={cn(s.muted, "ml-1")}>{plan.period}</span> : null}
                    </p>
                    {plan.description ? <p className={s.muted}>{plan.description}</p> : null}
                  </div>
                  {lines.length > 0 ? (
                    <ul className="grid flex-1 content-start gap-2">
                      {lines.map((line, j) => (
                        <li key={j} className="flex gap-2">
                          <ICONS.check aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[var(--site-primary,#1d4ed8)]" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="flex-1" />
                  )}
                  {plan.ctaLabel && plan.ctaUrl ? (
                    <a href={linkHref(ctx, plan.ctaUrl)} className={cn(plan.highlighted ? s.buttonPrimary : s.buttonSecondary, s.focus, "w-full")}>
                      {plan.ctaLabel}
                      <span className="sr-only">: {plan.name}</span>
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    );
  },
};
