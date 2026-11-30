"use client";

import { CircleAlert, CircleCheck, Lightbulb } from "lucide-react";
import { DESCRIPTION_MAX, DESCRIPTION_MIN, TITLE_MAX, TITLE_MIN, type SeoAnalysis, type SeoFinding } from "@nexus-cms/seo";
import type { SeoFields } from "@nexus-cms/content";
import { Badge, Field, Input, Switch, Textarea, cn } from "@nexus-cms/ui";
import { MediaPicker } from "@/components/media/media-picker";

const CANONICAL_RE = /^https?:\/\/[^\s]+$/i;
export const canonicalError = (v: string | null): string | null =>
  v && v.trim() !== "" && (!CANONICAL_RE.test(v.trim()) || v.trim().length > 2048) ? "Use an absolute http(s) URL" : null;

function Counter({ n, min, max }: { n: number; min: number; max: number }) {
  const ok = n >= min && n <= max;
  return (
    <span className={cn(ok ? "text-success" : n === 0 ? "text-muted-fg" : "text-warning")}>
      {n} characters. Aim for {min}-{max}.
    </span>
  );
}

const SEVERITY: Record<SeoFinding["severity"], { label: string; icon: typeof CircleAlert; className: string }> = {
  problem: { label: "Problems", icon: CircleAlert, className: "text-danger" },
  improvement: { label: "Improvements", icon: Lightbulb, className: "text-warning" },
  good: { label: "Good", icon: CircleCheck, className: "text-success" },
};

export function SeoPanel({
  siteId,
  title,
  seo,
  onSeo,
  readOnly,
  publicUrl,
  analysis,
}: {
  siteId: string;
  title: string;
  seo: SeoFields;
  onSeo: (patch: Partial<SeoFields>) => void;
  readOnly: boolean;
  publicUrl: string;
  analysis: SeoAnalysis;
}) {
  const effectiveTitle = (seo.seoTitle?.trim() || title).trim();
  const desc = seo.metaDescription ?? "";
  const canonicalProblem = canonicalError(seo.canonicalUrl);
  const tone = analysis.score >= 80 ? "success" : analysis.score >= 50 ? "warning" : "danger";

  return (
    <div className="grid gap-5" data-testid="seo-panel">
      <Field label="SEO title" hint={<Counter n={[...effectiveTitle].length} min={TITLE_MIN} max={TITLE_MAX} />}>
        <Input
          value={seo.seoTitle ?? ""}
          onChange={(e) => onSeo({ seoTitle: e.target.value })}
          maxLength={200}
          placeholder={title}
          disabled={readOnly}
          data-testid="seo-title"
        />
      </Field>
      <Field label="Meta description" hint={<Counter n={[...desc.trim()].length} min={DESCRIPTION_MIN} max={DESCRIPTION_MAX} />}>
        <Textarea
          value={desc}
          onChange={(e) => onSeo({ metaDescription: e.target.value })}
          rows={3}
          maxLength={500}
          disabled={readOnly}
          data-testid="seo-description"
        />
      </Field>
      <Field label="Focus keyword" hint="The phrase people would search for. The analysis checks where it appears.">
        <Input
          value={seo.focusKeyword ?? ""}
          onChange={(e) => onSeo({ focusKeyword: e.target.value })}
          maxLength={100}
          disabled={readOnly}
          data-testid="seo-keyword"
        />
      </Field>
      <Field label="Canonical URL" error={canonicalProblem ?? undefined} hint={`Leave empty to use ${publicUrl}`}>
        <Input
          type="url"
          value={seo.canonicalUrl ?? ""}
          onChange={(e) => onSeo({ canonicalUrl: e.target.value })}
          maxLength={2048}
          placeholder={publicUrl}
          disabled={readOnly}
          data-testid="seo-canonical"
        />
      </Field>
      <div className="grid gap-3">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="seo-noindex" className="text-sm font-medium">
            Hide from search engines (noindex)
          </label>
          <Switch
            id="seo-noindex"
            checked={!seo.robotsIndex}
            onCheckedChange={(v) => onSeo({ robotsIndex: !v })}
            disabled={readOnly}
            data-testid="seo-noindex"
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="seo-nofollow" className="text-sm font-medium">
            Do not follow links on this page (nofollow)
          </label>
          <Switch id="seo-nofollow" checked={!seo.robotsFollow} onCheckedChange={(v) => onSeo({ robotsFollow: !v })} disabled={readOnly} />
        </div>
      </div>
      <section className="grid gap-2" aria-labelledby="og-heading">
        <h3 id="og-heading" className="text-sm font-medium">
          Social image
        </h3>
        <p className="text-xs text-muted-fg">Shown when the page is shared. Defaults to the featured image.</p>
        <MediaPicker siteId={siteId} kind="image" value={seo.ogImageMediaId} onChange={(id) => onSeo({ ogImageMediaId: id })} disabled={readOnly} />
      </section>

      <section className="grid gap-1 rounded-md border border-border bg-bg p-3" aria-label="Search result preview">
        <span className="truncate text-xs text-muted-fg">{publicUrl}</span>
        <span className="truncate text-base text-primary">{effectiveTitle || "Untitled"}</span>
        <span className="line-clamp-2 text-sm text-muted-fg">{desc.trim() || "No description. Search engines will pick text from the page."}</span>
      </section>

      <section className="grid gap-3 border-t border-border pt-4" aria-labelledby="seo-analysis-heading" data-testid="seo-analysis">
        <div className="flex items-center justify-between">
          <h3 id="seo-analysis-heading" className="text-sm font-semibold">
            Analysis
          </h3>
          <Badge tone={tone} data-testid="seo-score">
            Score {analysis.score}/100
          </Badge>
        </div>
        {(["problem", "improvement", "good"] as const).map((sev) => {
          const items = analysis.findings.filter((f) => f.severity === sev);
          if (items.length === 0) return null;
          const meta = SEVERITY[sev];
          const Icon = meta.icon;
          return (
            <div key={sev} className="grid gap-1.5">
              <h4 className={cn("text-xs font-semibold uppercase tracking-wide", meta.className)}>
                {meta.label} ({items.length})
              </h4>
              <ul className="grid gap-2">
                {items.map((f) => (
                  <li key={f.id} className="flex gap-2 text-sm">
                    <Icon className={cn("mt-0.5 size-4 shrink-0", meta.className)} aria-hidden />
                    <span>
                      {f.message}
                      {f.fix ? <span className="block text-xs text-muted-fg">{f.fix}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {analysis.readability.fleschReadingEase !== null ? (
          <p className="text-xs text-muted-fg">
            Readability (Flesch reading ease): {Math.round(analysis.readability.fleschReadingEase)}
            {analysis.readability.averageSentenceLength !== null
              ? `, ${analysis.readability.averageSentenceLength.toFixed(1)} words per sentence on average`
              : ""}
            .
          </p>
        ) : null}
      </section>
    </div>
  );
}
