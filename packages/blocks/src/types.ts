import type { ReactElement } from "react";
import type { ZodType } from "zod";

export type FieldKind = "text" | "textarea" | "url" | "image" | "select" | "number" | "boolean" | "list";

export interface FieldDef {
  name: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  maxLength?: number;
  options?: { value: string; label: string }[];
  itemLabel?: string;
  itemFields?: FieldDef[];
  maxItems?: number;
  hint?: string;
  min?: number;
  max?: number;
}

export interface BlockImage {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  srcSet?: string;
  sizes?: string;
}

export interface BlockEntrySummary {
  title: string;
  href: string;
  summary?: string | null;
  date?: string | null;
  image?: BlockImage | null;
}

export interface BlockRenderContext {
  resolveImage(assetId: string): BlockImage | null;
  recentEntries: BlockEntrySummary[];
  siteName: string;
  /** Maps link URLs from block data (e.g. prefixes site-relative "/about" with the site base path). Optional. */
  resolveHref?: (href: string) => string;
}

export interface BlockDefinition<T = Record<string, unknown>> {
  type: string;
  label: string;
  description: string;
  category: "content" | "marketing" | "media";
  fields: FieldDef[];
  schema: ZodType<T>;
  defaults: T;
  Render: (props: { data: T; ctx: BlockRenderContext }) => ReactElement | null;
}
