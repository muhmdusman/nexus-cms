import { getBlock, type FieldDef } from "@nexus-cms/blocks";

/** Default value for one block field, matching the defaults of the block schema. Server- and client-safe. */
export function fieldDefault(f: FieldDef): unknown {
  switch (f.kind) {
    case "text":
    case "textarea":
    case "url":
      return "";
    case "image":
      return null;
    case "select":
      return f.options?.[0]?.value ?? "";
    case "number":
      return f.min ?? 0;
    case "boolean":
      return false;
    case "list":
      return [];
  }
}

/** A deep copy of the block's default data, or `{}` for unknown types. Server- and client-safe. */
export function blockDefaults(blockType: string): Record<string, unknown> {
  const def = getBlock(blockType);
  return def ? (structuredClone(def.defaults) as Record<string, unknown>) : {};
}
