"use client";

import type { ContentTypeInfo, FieldDefinition, RelatedEntry } from "@nexus-cms/content";
import { slugSuggestions } from "@nexus-cms/seo";
import { Button, Field, Input, Select, Switch, Textarea } from "@nexus-cms/ui";
import { MediaPicker } from "@/components/media/media-picker";
import { MediaUploader } from "@/components/media-uploader";
import { dashboardMediaUrl } from "@/lib/media-url";
import type { RawFieldValues } from "./field-values";
import { RetryImage } from "./node-views";
import { RelationPicker } from "./relation-picker";

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Normalizes typed slug text: lowercase, spaces and underscores become hyphens. Validation is separate. */
export const normalizeSlugInput = (v: string): string =>
  v
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .slice(0, 80);

export interface DocumentPanelProps {
  entryId: string;
  siteId: string;
  type: ContentTypeInfo;
  readOnly: boolean;
  published: boolean;
  title: string;
  slug: string;
  slugError: string | null;
  onSlug: (v: string) => void;
  summary: string;
  onSummary: (v: string) => void;
  featuredMediaId: string | null;
  onFeatured: (id: string | null) => void;
  fields: RawFieldValues;
  fieldErrors: Record<string, string>;
  onField: (key: string, v: string | boolean) => void;
  relations: Record<string, RelatedEntry[]>;
  relationErrors: Record<string, string>;
  onRelation: (key: string, v: RelatedEntry[]) => void;
  /** Absolute site root, e.g. https://cms.example/s/acme/blog */
  publicBase: string;
}

export function entryPath(prefix: string, slug: string): string {
  return `/${prefix ? `${prefix}/` : ""}${slug}`;
}

export function DocumentPanel(p: DocumentPanelProps) {
  const suggestions = slugSuggestions(p.title).filter((s) => s !== p.slug);
  const url = `${p.publicBase}${entryPath(p.type.urlPrefix, p.slug || "…")}`;
  return (
    <div className="grid gap-5" data-testid="document-panel">
      <Field
        label="Address (slug)"
        error={p.slugError ?? undefined}
        hint={p.published ? "Changing the address of a published entry keeps the old address working with a redirect after you publish." : undefined}
      >
        <Input
          value={p.slug}
          onChange={(e) => p.onSlug(normalizeSlugInput(e.target.value))}
          disabled={p.readOnly}
          maxLength={80}
          spellCheck={false}
          data-testid="slug-input"
        />
      </Field>
      <p className="-mt-3 break-all text-xs text-muted-fg" data-testid="slug-path">
        {url}
      </p>
      {suggestions.length > 0 && !p.readOnly ? (
        <div className="-mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-fg">Suggestions:</span>
          {suggestions.map((s) => (
            <Button key={s} size="sm" variant="secondary" className="h-6 px-2 text-xs" onClick={() => p.onSlug(s)}>
              {s}
            </Button>
          ))}
        </div>
      ) : null}

      <Field label="Summary" hint={`${p.summary.length}/1000. Used in lists and as a fallback description.`}>
        <Textarea value={p.summary} onChange={(e) => p.onSummary(e.target.value)} rows={3} maxLength={1000} disabled={p.readOnly} data-testid="summary-input" />
      </Field>

      <section className="grid gap-2" aria-labelledby="featured-heading">
        <h3 id="featured-heading" className="text-sm font-medium">
          Featured image
        </h3>
        {p.featuredMediaId ? (
          <RetryImage
            src={dashboardMediaUrl(p.featuredMediaId, "small")}
            alt="Featured image preview"
            className="w-full rounded-md border border-border"
            data-testid="featured-preview"
          />
        ) : null}
        <MediaPicker
          siteId={p.siteId}
          kind="image"
          value={p.featuredMediaId}
          onChange={(id) => p.onFeatured(id)}
          disabled={p.readOnly}
          label={p.featuredMediaId ? "Change image" : "Choose from library"}
        />
        {!p.featuredMediaId && !p.readOnly ? (
          <MediaUploader siteId={p.siteId} multiple={false} kinds={["image"]} label="Upload featured image" onReady={(m) => p.onFeatured(m.assetId)} />
        ) : null}
      </section>

      {p.type.fields.length > 0 ? (
        <section className="grid gap-4 border-t border-border pt-4" aria-labelledby="fields-heading">
          <h3 id="fields-heading" className="text-sm font-semibold">
            {p.type.name} fields
          </h3>
          {p.type.fields.map((f) => (
            <CustomField key={f.key} def={f} {...p} />
          ))}
        </section>
      ) : null}
    </div>
  );
}

function CustomField({ def: f, ...p }: { def: FieldDefinition } & DocumentPanelProps) {
  const error = p.fieldErrors[f.key] ?? p.relationErrors[f.key];
  const raw = p.fields[f.key];
  const text = typeof raw === "string" ? raw : "";
  const common = { disabled: p.readOnly, "data-testid": `field-${f.key}` };
  const label = f.label;
  const required = f.required === true;
  const hint = f.hint;

  switch (f.type) {
    case "reference":
      return (
        <RelationPicker
          siteId={p.siteId}
          entryId={p.entryId}
          typeKey={f.to ?? ""}
          label={required ? `${label} *` : label}
          multiple={f.multiple === true}
          value={p.relations[f.key] ?? []}
          onChange={(v) => p.onRelation(f.key, v)}
          disabled={p.readOnly}
          error={error}
          hint={hint}
        />
      );
    case "boolean":
      return (
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`cf-${f.key}`} className="text-sm font-medium">
            {label}
            {hint ? <span className="block text-xs font-normal text-muted-fg">{hint}</span> : null}
          </label>
          <Switch id={`cf-${f.key}`} checked={raw === true} onCheckedChange={(v) => p.onField(f.key, v === true)} {...common} />
        </div>
      );
    case "textarea":
      return (
        <Field label={label} required={required} error={error} hint={hint}>
          <Textarea value={text} onChange={(e) => p.onField(f.key, e.target.value)} rows={3} maxLength={f.maxLength ?? 5000} {...common} />
        </Field>
      );
    case "number":
      return (
        <Field label={label} required={required} error={error} hint={hint}>
          <Input
            type="number"
            inputMode="decimal"
            value={text}
            onChange={(e) => p.onField(f.key, e.target.value)}
            {...(f.min !== undefined ? { min: f.min } : {})}
            {...(f.max !== undefined ? { max: f.max } : {})}
            step="any"
            {...common}
          />
        </Field>
      );
    case "date":
      return (
        <Field label={label} required={required} error={error} hint={hint}>
          <Input type="date" value={text} onChange={(e) => p.onField(f.key, e.target.value)} {...common} />
        </Field>
      );
    case "select":
      return (
        <Field label={label} required={required} error={error} hint={hint}>
          <Select
            value={text}
            onChange={(e) => p.onField(f.key, e.target.value)}
            placeholder="Choose…"
            options={(f.options ?? []).map((o) => ({ value: o, label: o }))}
            {...common}
          />
        </Field>
      );
    case "url":
      return (
        <Field label={label} required={required} error={error} hint={hint ?? "https://…, mailto:… or a path starting with /"}>
          <Input type="text" inputMode="url" value={text} onChange={(e) => p.onField(f.key, e.target.value)} maxLength={2048} {...common} />
        </Field>
      );
    case "media":
      return (
        <div className="grid gap-2">
          <span className="text-sm font-medium">
            {label}
            {required ? (
              <span className="ml-0.5 text-danger" aria-hidden>
                *
              </span>
            ) : null}
          </span>
          <MediaPicker siteId={p.siteId} value={text || null} onChange={(id) => p.onField(f.key, id ?? "")} disabled={p.readOnly} />
          {error ? <p className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-muted-fg">{hint}</p> : null}
        </div>
      );
    default:
      return (
        <Field label={label} required={required} error={error} hint={hint}>
          <Input value={text} onChange={(e) => p.onField(f.key, e.target.value)} maxLength={f.maxLength ?? 300} {...common} />
        </Field>
      );
  }
}
