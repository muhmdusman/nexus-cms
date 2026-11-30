import type { ZodType } from "zod";
import { schemaFromFields, linkHref } from "../schema.ts";
import { Img, resolve } from "../image.tsx";
import { cn, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface HeroData {
  heading: string;
  subheading: string;
  image: string | null;
  imageAlt: string;
  primaryCtaLabel: string;
  primaryCtaUrl: string;
  secondaryCtaLabel: string;
  secondaryCtaUrl: string;
  alignment: "left" | "center";
}

const fields: FieldDef[] = [
  { name: "heading", label: "Heading", kind: "text", required: true, maxLength: 120 },
  { name: "subheading", label: "Subheading", kind: "textarea", maxLength: 400 },
  { name: "image", label: "Image", kind: "image" },
  { name: "imageAlt", label: "Image alt text", kind: "text", maxLength: 200, hint: "Describe the image. Leave empty if it is decorative." },
  { name: "primaryCtaLabel", label: "Primary button label", kind: "text", maxLength: 40 },
  { name: "primaryCtaUrl", label: "Primary button URL", kind: "url" },
  { name: "secondaryCtaLabel", label: "Secondary button label", kind: "text", maxLength: 40 },
  { name: "secondaryCtaUrl", label: "Secondary button URL", kind: "url" },
  {
    name: "alignment",
    label: "Alignment",
    kind: "select",
    options: [
      { value: "left", label: "Left" },
      { value: "center", label: "Center" },
    ],
  },
];

export const hero: BlockDefinition<HeroData> = {
  type: "hero",
  label: "Hero",
  description: "Large heading with optional image and call-to-action buttons.",
  category: "marketing",
  fields,
  schema: schemaFromFields(fields) as ZodType<HeroData>,
  defaults: {
    heading: "A headline that says what you do",
    subheading: "One or two sentences that explain the value for your readers.",
    image: null,
    imageAlt: "",
    primaryCtaLabel: "Get started",
    primaryCtaUrl: "/",
    secondaryCtaLabel: "",
    secondaryCtaUrl: "",
    alignment: "left",
  },
  Render({ data, ctx }) {
    const image = resolve(ctx, data.image);
    const centered = data.alignment === "center";
    const hasPrimary = data.primaryCtaLabel !== "" && data.primaryCtaUrl !== "";
    const hasSecondary = data.secondaryCtaLabel !== "" && data.secondaryCtaUrl !== "";
    return (
      <section className={cn(s.section, "bg-[var(--site-bg,#ffffff)]")}>
        <div
          className={cn(
            s.container,
            "grid items-center gap-10",
            image && !centered ? "lg:grid-cols-2" : "",
            centered ? "text-center" : "",
          )}
        >
          <div className={cn("grid gap-6", centered ? "justify-items-center" : "")}>
            <h2 className={cn(s.heading, "text-4xl sm:text-5xl")}>{data.heading}</h2>
            {data.subheading ? <p className={cn(s.lead, "max-w-2xl")}>{data.subheading}</p> : null}
            {hasPrimary || hasSecondary ? (
              <div className={cn("flex flex-wrap gap-3", centered ? "justify-center" : "")}>
                {hasPrimary ? (
                  <a href={linkHref(ctx, data.primaryCtaUrl)} className={cn(s.buttonPrimary, s.focus)}>
                    {data.primaryCtaLabel}
                  </a>
                ) : null}
                {hasSecondary ? (
                  <a href={linkHref(ctx, data.secondaryCtaUrl)} className={cn(s.buttonSecondary, s.focus)}>
                    {data.secondaryCtaLabel}
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
          {image ? (
            <Img
              image={image}
              alt={data.imageAlt}
              loading="eager"
              className={cn("w-full rounded-[var(--site-radius,0.5rem)] object-cover", centered ? "mx-auto" : "")}
            />
          ) : null}
        </div>
      </section>
    );
  },
};
