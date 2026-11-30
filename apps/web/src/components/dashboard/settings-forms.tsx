"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Plus, Trash2 } from "lucide-react";
import { THEMES, resolveTokens, validateOverrides, type ThemeOverrides } from "@nexus-cms/themes";
import { Alert, Button, Field, Input, Label, Select, Textarea, cn } from "@nexus-cms/ui";
import { deleteSiteAction, updateSiteSettingsAction, type SiteSettingsPatch } from "@/actions/site";
import { MediaSelect, type MediaOption } from "./media-select";
import { useAction } from "./use-action";

function SaveBar({ pending, label, canManage }: { pending: boolean; label: string; canManage: boolean }) {
  if (!canManage) return null;
  return (
    <div>
      <Button type="submit" loading={pending}>
        {label}
      </Button>
    </div>
  );
}

function useSettingsSave(siteId: string) {
  const a = useAction();
  const save = (patch: { name?: string; settings?: SiteSettingsPatch }, success: string) =>
    a.run(() => updateSiteSettingsAction({ siteId, ...patch }), { success, toastError: false });
  return { ...a, save };
}

function ErrorAlert({ error }: { error: { message: string; details?: string[] } | null }) {
  if (!error) return null;
  return (
    <Alert tone="danger" title="Not saved">
      <p>{error.message}</p>
      {error.details && error.details.length > 1 ? (
        <ul className="mt-1 list-disc pl-5">
          {error.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      ) : null}
    </Alert>
  );
}

// ---------------------------------------------------------------------------- general

export function GeneralSettingsForm({
  siteId,
  initial,
  media,
  canManage,
}: {
  siteId: string;
  initial: { name: string; description: string; logoMediaId: string | null };
  media: MediaOption[];
  canManage: boolean;
}) {
  const { pending, error, save } = useSettingsSave(siteId);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [logo, setLogo] = useState(initial.logoMediaId);
  return (
    <form
      className="grid gap-5"
      data-testid="general-settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save({ name, settings: { description, logoMediaId: logo } }, "Settings saved");
      }}
    >
      <ErrorAlert error={error} />
      <Field label="Website name" required>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required disabled={!canManage} />
      </Field>
      <Field label="Description" hint="A sentence about the website (up to 500 characters)">
        <Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} disabled={!canManage} />
      </Field>
      <Field label="Logo" hint="A ready image from this website's media library. It becomes publicly visible.">
        {(p) => <MediaSelect {...p} value={logo} onChange={setLogo} media={media} emptyLabel="No logo" disabled={!canManage} />}
      </Field>
      <SaveBar pending={pending} label="Save general settings" canManage={canManage} />
    </form>
  );
}

// ---------------------------------------------------------------------------- links

export interface LinkRow {
  label: string;
  href: string;
}

function LinksEditor({
  links,
  onChange,
  max,
  disabled,
  name,
}: {
  links: LinkRow[];
  onChange: (l: LinkRow[]) => void;
  max: number;
  disabled: boolean;
  name: string;
}) {
  const move = (i: number, to: number) => {
    if (to < 0 || to >= links.length) return;
    const n = [...links];
    const [x] = n.splice(i, 1);
    n.splice(to, 0, x!);
    onChange(n);
  };
  return (
    <div className="grid gap-3">
      {links.length === 0 ? <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-fg">No links yet.</p> : null}
      <ol className="grid gap-3" data-testid={`${name}-links`}>
        {links.map((l, i) => (
          <li key={i} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto] sm:items-end">
            <Field label={`Label ${i + 1}`}>
              <Input
                value={l.label}
                maxLength={60}
                disabled={disabled}
                required
                onChange={(e) => onChange(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
              />
            </Field>
            <Field label={`Address ${i + 1}`}>
              <Input
                value={l.href}
                maxLength={2048}
                disabled={disabled}
                required
                placeholder="/about or https://…"
                spellCheck={false}
                onChange={(e) => onChange(links.map((x, j) => (j === i ? { ...x, href: e.target.value } : x)))}
              />
            </Field>
            {!disabled ? (
              <div className="flex gap-1">
                <Button variant="ghost" size="icon" aria-label={`Move link ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Move link ${i + 1} down`} disabled={i === links.length - 1} onClick={() => move(i, i + 1)}>
                  <ArrowDown aria-hidden="true" />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Remove link ${i + 1}`} onClick={() => onChange(links.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden="true" className="text-danger" />
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      {!disabled ? (
        <Button
          variant="secondary"
          size="sm"
          className="justify-self-start"
          disabled={links.length >= max}
          onClick={() => onChange([...links, { label: "", href: "" }])}
        >
          <Plus aria-hidden="true" />
          Add link
        </Button>
      ) : null}
      <p className="text-xs text-muted-fg">Up to {max} links. Addresses must start with /, http(s):// or mailto:.</p>
    </div>
  );
}

export function NavigationForm({ siteId, initial, canManage }: { siteId: string; initial: LinkRow[]; canManage: boolean }) {
  const { pending, error, save } = useSettingsSave(siteId);
  const [links, setLinks] = useState(initial);
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save({ settings: { navigation: links } }, "Navigation saved");
      }}
    >
      <ErrorAlert error={error} />
      <LinksEditor links={links} onChange={setLinks} max={12} disabled={!canManage} name="navigation" />
      <SaveBar pending={pending} label="Save navigation" canManage={canManage} />
    </form>
  );
}

export function FooterForm({ siteId, initial, canManage }: { siteId: string; initial: { footerText: string; footerLinks: LinkRow[] }; canManage: boolean }) {
  const { pending, error, save } = useSettingsSave(siteId);
  const [text, setText] = useState(initial.footerText);
  const [links, setLinks] = useState(initial.footerLinks);
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save({ settings: { footerText: text, footerLinks: links } }, "Footer saved");
      }}
    >
      <ErrorAlert error={error} />
      <Field label="Footer text" hint="For example a copyright line (up to 500 characters)">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={2} disabled={!canManage} />
      </Field>
      <LinksEditor links={links} onChange={setLinks} max={20} disabled={!canManage} name="footer" />
      <SaveBar pending={pending} label="Save footer" canManage={canManage} />
    </form>
  );
}

// ---------------------------------------------------------------------------- theme

const SWATCH_KEYS = ["bg", "surface", "fg", "primary", "accent"] as const;

export function ThemeForm({
  siteId,
  initial,
  canManage,
}: {
  siteId: string;
  initial: { themeKey: string; themeOverrides: Record<string, unknown> };
  canManage: boolean;
}) {
  const { pending, error, save } = useSettingsSave(siteId);
  const [themeKey, setThemeKey] = useState(initial.themeKey);
  const o = initial.themeOverrides;
  const [primary, setPrimary] = useState(typeof o["primary"] === "string" ? (o["primary"] as string) : "");
  const [accent, setAccent] = useState(typeof o["accent"] === "string" ? (o["accent"] as string) : "");
  const [fontHeading, setFontHeading] = useState(typeof o["fontHeading"] === "string" ? (o["fontHeading"] as string) : "");
  const [radius, setRadius] = useState(typeof o["radius"] === "string" ? (o["radius"] as string) : "");
  const disabled = !canManage;

  const overrides: Record<string, string> = {};
  if (primary.trim()) overrides["primary"] = primary.trim();
  if (accent.trim()) overrides["accent"] = accent.trim();
  if (fontHeading) overrides["fontHeading"] = fontHeading;
  if (radius) overrides["radius"] = radius;
  const checked = validateOverrides(overrides);
  const theme = THEMES.find((t) => t.key === themeKey) ?? THEMES[0]!;
  const tokens = resolveTokens(theme, checked.ok ? checked.value : ({} as ThemeOverrides));

  const colorInput = (label: string, value: string, set: (v: string) => void, fallback: string) => (
    <Field label={label} hint={`Leave empty to use the theme color (${fallback})`}>
      {(p) => (
        <div className="flex gap-2">
          <input
            type="color"
            aria-label={`${label} picker`}
            className="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-border bg-bg p-1 disabled:cursor-not-allowed"
            value={/^#[0-9a-f]{6}$/i.test(value) ? value : fallback.length === 7 ? fallback : "#000000"}
            onChange={(e) => set(e.target.value)}
            disabled={disabled}
          />
          <Input {...p} value={value} onChange={(e) => set(e.target.value)} placeholder={fallback} maxLength={7} spellCheck={false} disabled={disabled} />
        </div>
      )}
    </Field>
  );

  return (
    <form
      className="grid gap-6"
      data-testid="theme-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!checked.ok) return;
        void save({ settings: { themeKey, themeOverrides: checked.value as Record<string, unknown> } }, "Theme saved");
      }}
    >
      <ErrorAlert error={error} />
      <fieldset className="grid gap-3">
        <legend className="mb-2 text-sm font-medium text-fg">Theme</legend>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => {
            const active = t.key === themeKey;
            return (
              <label
                key={t.key}
                className={cn(
                  "relative grid cursor-pointer gap-3 rounded-lg border p-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  active ? "border-primary bg-primary/5" : "border-border hover:border-primary/50",
                  disabled && "cursor-not-allowed opacity-80",
                )}
                data-testid={`theme-${t.key}`}
              >
                <input type="radio" name="theme" value={t.key} checked={active} onChange={() => setThemeKey(t.key)} disabled={disabled} className="sr-only" />
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-fg">{t.name}</span>
                  {active ? <Check aria-hidden="true" className="size-4 text-primary" /> : null}
                </div>
                <div aria-hidden="true" className="flex overflow-hidden rounded-md border border-border">
                  {SWATCH_KEYS.map((k) => (
                    <span key={k} className="h-8 flex-1" style={{ background: t.tokens[k] }} />
                  ))}
                </div>
                <span className="text-sm text-muted-fg">{t.description}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="grid gap-4">
        <legend className="mb-2 text-sm font-medium text-fg">Adjustments</legend>
        <div className="grid gap-4 md:grid-cols-2">
          {colorInput("Primary color", primary, setPrimary, theme.tokens.primary)}
          {colorInput("Accent color", accent, setAccent, theme.tokens.accent)}
          <Field label="Heading font">
            <Select
              value={fontHeading}
              onChange={(e) => setFontHeading(e.target.value)}
              disabled={disabled}
              options={[
                { value: "", label: "Theme default" },
                { value: "sans", label: "Sans-serif" },
                { value: "serif", label: "Serif" },
                { value: "mono", label: "Monospace" },
              ]}
            />
          </Field>
          <Field label="Corner radius">
            <Select
              value={radius}
              onChange={(e) => setRadius(e.target.value)}
              disabled={disabled}
              options={[
                { value: "", label: "Theme default" },
                { value: "none", label: "None" },
                { value: "small", label: "Small" },
                { value: "medium", label: "Medium" },
                { value: "large", label: "Large" },
              ]}
            />
          </Field>
        </div>
        {!checked.ok ? (
          <Alert tone="warning" title="Check the adjustments">
            <ul className="list-disc pl-5">
              {checked.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
      </fieldset>

      <div className="grid gap-2">
        <p className="text-sm font-medium text-fg">Preview</p>
        <div
          className="grid gap-3 border p-5"
          style={{ background: tokens.bg, color: tokens.fg, borderColor: tokens.border, borderRadius: tokens.radius, fontFamily: tokens.fontSans }}
          data-testid="theme-preview"
        >
          <p className="text-xl font-bold" style={{ fontFamily: tokens.fontHeading }}>
            A heading in this theme
          </p>
          <p className="text-sm" style={{ color: tokens.mutedFg }}>
            Body text and secondary text look like this on your public website.
          </p>
          <div className="flex flex-wrap gap-2">
            <span className="px-4 py-2 text-sm font-semibold" style={{ background: tokens.primary, color: tokens.primaryFg, borderRadius: tokens.radius }}>
              Primary button
            </span>
            <span className="border px-4 py-2 text-sm font-semibold" style={{ borderColor: tokens.accent, color: tokens.accent, borderRadius: tokens.radius }}>
              Accent
            </span>
          </div>
        </div>
      </div>

      {canManage ? (
        <div>
          <Button type="submit" loading={pending} disabled={!checked.ok}>
            Save theme
          </Button>
        </div>
      ) : null}
    </form>
  );
}

// ---------------------------------------------------------------------------- reading (home page, posts per page)

export function ReadingForm({
  siteId,
  initial,
  pages,
  canManage,
}: {
  siteId: string;
  initial: { homePageId: string | null; postsPerPage: number };
  pages: { id: string; title: string }[];
  canManage: boolean;
}) {
  const { pending, error, save } = useSettingsSave(siteId);
  const [home, setHome] = useState(initial.homePageId ?? "");
  const [perPage, setPerPage] = useState(String(initial.postsPerPage));
  const knownHome = !home || pages.some((p) => p.id === home);
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save({ settings: { homePageId: home || null, postsPerPage: Number(perPage) } }, "Reading settings saved");
      }}
    >
      <ErrorAlert error={error} />
      <div className="grid gap-5 md:grid-cols-2">
        <Field
          label="Home page"
          hint={pages.length === 0 ? "Publish a page to use it as the home page." : "Without one, the home page lists the latest posts."}
        >
          <Select value={home} onChange={(e) => setHome(e.target.value)} disabled={!canManage}>
            <option value="">Latest posts</option>
            {!knownHome ? <option value={home}>Current page (not published)</option> : null}
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title || "Untitled"}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Posts per page" hint="1 to 50">
          <Input type="number" min={1} max={50} step={1} value={perPage} onChange={(e) => setPerPage(e.target.value)} required disabled={!canManage} />
        </Field>
      </div>
      <SaveBar pending={pending} label="Save reading settings" canManage={canManage} />
    </form>
  );
}

// ---------------------------------------------------------------------------- danger zone

export function DeleteSiteForm({ siteId, slug, name }: { siteId: string; slug: string; name: string }) {
  const { pending, error, run } = useAction();
  const [confirm, setConfirm] = useState("");
  const matches = confirm.trim().toLowerCase() === slug;
  return (
    <form
      className="grid gap-4"
      data-testid="delete-site-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!matches) return;
        void run(() => deleteSiteAction({ siteId, confirmSlug: confirm }), { toastError: false, refresh: false });
      }}
    >
      {error ? <Alert tone="danger">{error.message}</Alert> : null}
      <p className="text-sm text-fg">
        Deleting <strong>{name}</strong> removes all of its content, media files, redirects, settings, API keys and webhooks. This cannot be undone.
      </p>
      <div className="grid gap-2">
        <Label htmlFor="delete-site-confirm">
          Type <code className="rounded bg-muted px-1 py-0.5">{slug}</code> to confirm
        </Label>
        <Input
          id="delete-site-confirm"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          className="max-w-sm"
        />
      </div>
      <div>
        <Button type="submit" variant="danger" disabled={!matches} loading={pending}>
          Delete this website
        </Button>
      </div>
    </form>
  );
}
