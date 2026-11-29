import { createElement, type ReactElement } from "react";
import type { BlockDefinition, BlockRenderContext } from "./types.ts";
import { hero } from "./blocks/hero.tsx";
import { cta } from "./blocks/cta.tsx";
import { featureGrid } from "./blocks/feature-grid.tsx";
import { testimonials } from "./blocks/testimonials.tsx";
import { pricing } from "./blocks/pricing.tsx";
import { faq } from "./blocks/faq.tsx";
import { stats } from "./blocks/stats.tsx";
import { gallery } from "./blocks/gallery.tsx";
import { articleList } from "./blocks/article-list.tsx";
import { authorProfile } from "./blocks/author-profile.tsx";
import { newsletter } from "./blocks/newsletter.tsx";
import { logoCloud } from "./blocks/logo-cloud.tsx";

// Each definition is typed with its own data shape; the registry erases it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- heterogeneous registry, see contract
export const BLOCKS: readonly BlockDefinition<any>[] = Object.freeze([
  hero,
  cta,
  featureGrid,
  testimonials,
  pricing,
  faq,
  stats,
  gallery,
  articleList,
  authorProfile,
  newsletter,
  logoCloud,
]);

const byType = new Map<string, BlockDefinition>(BLOCKS.map((b) => [b.type, b as BlockDefinition]));

export function getBlock(type: string): BlockDefinition | undefined {
  return typeof type === "string" ? byType.get(type) : undefined;
}

export function validateBlockData(
  type: string,
  data: unknown,
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  const def = getBlock(type);
  if (!def) return { ok: false, error: `Unknown block type "${String(type).slice(0, 60)}"` };
  const parsed = def.schema.safeParse(data);
  if (!parsed.success) {
    const error = parsed.error.issues
      .slice(0, 10)
      .map((i) => (i.path.length > 0 ? `${i.path.join(".")}: ${i.message}` : i.message))
      .join("; ");
    return { ok: false, error };
  }
  return { ok: true, value: parsed.data };
}

/** Validates, then renders. Returns null for unknown types or invalid data. */
export function renderBlock(type: string, data: unknown, ctx: BlockRenderContext): ReactElement | null {
  const def = getBlock(type);
  if (!def) return null;
  const checked = validateBlockData(type, data);
  if (!checked.ok) return null;
  return createElement(def.Render, { data: checked.value, ctx });
}

/**
 * FAQ items for FAQPage JSON-LD. Accepts a block node
 * (`{ type: "block", attrs: { blockType: "faq", data } }`), its `attrs`, or
 * faq block data directly. Returns [] for anything that is not a valid faq block.
 */
export function faqItems(data: unknown): { question: string; answer: string }[] {
  let payload: unknown = data;
  if (isRecord(data)) {
    const attrs = isRecord(data["attrs"]) ? data["attrs"] : data;
    if ("blockType" in attrs) {
      if (attrs["blockType"] !== "faq") return [];
      payload = attrs["data"];
    }
  }
  const checked = validateBlockData("faq", payload);
  if (!checked.ok) return [];
  const items = checked.value["items"];
  return Array.isArray(items)
    ? items.map((i: { question: string; answer: string }) => ({ question: i.question, answer: i.answer }))
    : [];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
