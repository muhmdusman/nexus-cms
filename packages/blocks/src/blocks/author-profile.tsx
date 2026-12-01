import type { ZodType } from "zod";
import { schemaFromFields, linkHref } from "../schema.ts";
import { Img, resolve } from "../image.tsx";
import { cn, s } from "../styles.ts";
import type { BlockDefinition, FieldDef } from "../types.ts";

export interface AuthorLink {
  label: string;
  url: string;
}

export interface AuthorProfileData {
  name: string;
  role: string;
  bio: string;
  image: string | null;
  links: AuthorLink[];
}

const fields: FieldDef[] = [
  { name: "name", label: "Name", kind: "text", required: true, maxLength: 80 },
  { name: "role", label: "Role", kind: "text", maxLength: 120 },
  { name: "bio", label: "Bio", kind: "textarea", maxLength: 1500 },
  { name: "image", label: "Photo", kind: "image" },
  {
    name: "links",
    label: "Links",
    kind: "list",
    itemLabel: "Link",
    maxItems: 8,
    itemFields: [
      { name: "label", label: "Label", kind: "text", required: true, maxLength: 40 },
      { name: "url", label: "URL", kind: "url", required: true },
    ],
  },
];

export const authorProfile: BlockDefinition<AuthorProfileData> = {
  type: "author_profile",
  label: "Author profile",
  description: "A short bio with photo and links.",
  category: "content",
  fields,
  schema: schemaFromFields(fields) as ZodType<AuthorProfileData>,
  defaults: { name: "Author name", role: "", bio: "A few sentences about the author.", image: null, links: [] },
  Render({ data, ctx }) {
    const photo = resolve(ctx, data.image);
    return (
      <section className={s.section}>
        <div className={cn(s.container, s.card, "flex max-w-3xl flex-col gap-6 p-6 sm:flex-row sm:items-start")}>
          {photo ? <Img image={photo} alt={data.name} className="size-24 shrink-0 rounded-full object-cover" /> : null}
          <div className="grid gap-3">
            <div>
              <h2 className={cn(s.heading, "text-2xl sm:text-2xl")}>{data.name}</h2>
              {data.role ? <p className={s.muted}>{data.role}</p> : null}
            </div>
            {data.bio ? <p className="whitespace-pre-line">{data.bio}</p> : null}
            {data.links.length > 0 ? (
              <ul className="flex flex-wrap gap-x-4 gap-y-2">
                {data.links.map((l, i) => (
                  <li key={i}>
                    <a
                      href={linkHref(ctx, l.url)}
                      className={cn(s.link, s.focus, "rounded-sm")}
                      {...(/^https?:/i.test(l.url) ? { rel: "noopener noreferrer me" } : {})}
                    >
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </section>
    );
  },
};
