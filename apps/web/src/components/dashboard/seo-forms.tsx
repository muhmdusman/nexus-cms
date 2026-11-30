"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Alert, Button, Checkbox, Field, Input, Label, Switch, Textarea } from "@nexus-cms/ui";
import { updateSiteSettingsAction } from "@/actions/site";
import { MediaSelect, type MediaOption } from "./media-select";
import { useAction } from "./use-action";

export interface SeoSettingsValue {
  titleTemplate: string;
  defaultDescription: string;
  defaultOgImageId: string | null;
  noindexSite: boolean;
  robotsExtra: string;
  organizationName: string;
  sameAs: string[];
}

/** Site-wide SEO settings. Robots lines are sanitized by the service; the stored result is shown after saving. */
export function SeoSettingsForm({
  siteId,
  initial,
  media,
  canManage,
}: {
  siteId: string;
  initial: SeoSettingsValue;
  media: MediaOption[];
  canManage: boolean;
}) {
  const { pending, error, run } = useAction();
  const [v, setV] = useState(initial);
  const [sameAs, setSameAs] = useState<string[]>(initial.sameAs);
  const [sanitized, setSanitized] = useState<string | null>(null);
  const set = <K extends keyof SeoSettingsValue>(k: K, value: SeoSettingsValue[K]) => setV((x) => ({ ...x, [k]: value }));
  const disabled = !canManage;

  return (
    <form
      className="grid gap-5"
      data-testid="seo-settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        setSanitized(null);
        const seo = { ...v, sameAs: sameAs.map((s) => s.trim()).filter(Boolean) };
        void run(() => updateSiteSettingsAction({ siteId, settings: { seo } }), {
          success: "SEO settings saved",
          toastError: false,
          onSuccess: (r) => {
            setV((x) => ({ ...x, robotsExtra: r.settings.seo.robotsExtra }));
            setSanitized(r.settings.seo.robotsExtra);
          },
        });
      }}
    >
      {error ? (
        <Alert tone="danger" title="Not saved">
          {error.message}
        </Alert>
      ) : null}
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Title template" hint="%s is replaced by the page title, e.g. %s | My site">
          <Input value={v.titleTemplate} onChange={(e) => set("titleTemplate", e.target.value)} maxLength={120} disabled={disabled} />
        </Field>
        <Field label="Organization name" hint="Publisher name in structured data">
          <Input value={v.organizationName} onChange={(e) => set("organizationName", e.target.value)} maxLength={120} disabled={disabled} />
        </Field>
        <Field label="Default description" hint="Used when a page has no meta description (up to 300 characters)" className="md:col-span-2">
          <Textarea value={v.defaultDescription} onChange={(e) => set("defaultDescription", e.target.value)} maxLength={300} rows={2} disabled={disabled} />
        </Field>
        <Field label="Default social image" hint="Shown when a shared page has no image of its own" className="md:col-span-2">
          {(p) => <MediaSelect {...p} value={v.defaultOgImageId} onChange={(id) => set("defaultOgImageId", id)} media={media} disabled={disabled} />}
        </Field>
      </div>
      <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
        <div className="grid gap-1">
          <Label htmlFor="seo-noindex">Hide the whole website from search engines</Label>
          <p className="text-sm text-muted-fg">
            Asks search engines not to index or crawl any page (robots.txt becomes "Disallow: /" and the extra rules below are ignored).
          </p>
        </div>
        <Switch id="seo-noindex" checked={v.noindexSite} onCheckedChange={(c) => set("noindexSite", c === true)} disabled={disabled} />
      </div>
      <fieldset className="grid gap-3">
        <legend className="text-sm font-medium text-fg">Profiles (sameAs)</legend>
        <p className="text-sm text-muted-fg">Official profiles of the organization, as absolute https:// addresses (up to 10).</p>
        {sameAs.map((s, i) => (
          <div key={i} className="flex gap-2">
            <Input
              aria-label={`Profile URL ${i + 1}`}
              value={s}
              onChange={(e) => setSameAs((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))}
              placeholder="https://"
              type="url"
              disabled={disabled}
            />
            {!disabled ? (
              <Button variant="ghost" size="icon" aria-label={`Remove profile URL ${i + 1}`} onClick={() => setSameAs((xs) => xs.filter((_, j) => j !== i))}>
                <Trash2 aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        ))}
        {!disabled ? (
          <Button variant="secondary" size="sm" className="justify-self-start" disabled={sameAs.length >= 10} onClick={() => setSameAs((xs) => [...xs, ""])}>
            <Plus aria-hidden="true" />
            Add profile
          </Button>
        ) : null}
      </fieldset>
      <Field
        label="Extra robots.txt rules"
        hint="Allowed: User-agent, Allow, Disallow, Crawl-delay, Sitemap (absolute URL) and # comments. Other lines are removed when you save."
      >
        <Textarea
          value={v.robotsExtra}
          onChange={(e) => set("robotsExtra", e.target.value)}
          rows={5}
          maxLength={5000}
          className="font-mono text-xs"
          spellCheck={false}
          disabled={disabled}
        />
      </Field>
      {sanitized !== null ? (
        <div className="grid gap-2" data-testid="robots-sanitized">
          <p className="text-sm font-medium text-fg">Saved robots rules</p>
          <pre className="max-h-48 overflow-auto rounded-md border border-border bg-muted p-3 text-xs text-fg">{sanitized || "(none)"}</pre>
        </div>
      ) : null}
      {canManage ? (
        <div>
          <Button type="submit" loading={pending}>
            Save SEO settings
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/** Which content types appear in the public sitemap.xml. */
export function SitemapTypesForm({
  siteId,
  types,
  selected,
  canManage,
}: {
  siteId: string;
  types: { key: string; name: string }[];
  selected: string[];
  canManage: boolean;
}) {
  const { pending, error, run } = useAction();
  const [chosen, setChosen] = useState<Set<string>>(new Set(selected));
  return (
    <form
      className="grid gap-4"
      data-testid="sitemap-types-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => updateSiteSettingsAction({ siteId, sitemapTypes: [...chosen] }), { success: "Sitemap settings saved", toastError: false });
      }}
    >
      {error ? <Alert tone="danger">{error.message}</Alert> : null}
      <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <legend className="sr-only">Content types in the sitemap</legend>
        {types.map((t) => (
          <div key={t.key} className="flex items-center gap-2">
            <Checkbox
              id={`sitemap-${t.key}`}
              checked={chosen.has(t.key)}
              disabled={!canManage}
              onCheckedChange={(c) =>
                setChosen((s) => {
                  const n = new Set(s);
                  if (c === true) n.add(t.key);
                  else n.delete(t.key);
                  return n;
                })
              }
            />
            <Label htmlFor={`sitemap-${t.key}`}>{t.name}</Label>
          </div>
        ))}
      </fieldset>
      {canManage ? (
        <div>
          <Button type="submit" variant="secondary" loading={pending}>
            Save sitemap types
          </Button>
        </div>
      ) : null}
    </form>
  );
}
