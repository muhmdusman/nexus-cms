import type { Editor, JSONContent } from "@tiptap/core";

/** Node types that may only appear directly under the document (see TOP_LEVEL_BLOCKS in @nexus-cms/editor). */
const TOP_LEVEL = new Set(["table", "callout", "embed", "video", "attachment", "block", "reusableBlock"]);

/**
 * Where to put a new block node so the result stays valid:
 * - an empty top-level paragraph is replaced (typical after "/image"),
 * - top-level-only nodes go after the current top-level block (never into lists, quotes or table cells),
 * - base blocks (images) go after the current text block.
 */
export function insertionTarget(editor: Editor, at: number | null, type: string): number | { from: number; to: number } {
  const { doc, selection } = editor.state;
  const pos = Math.max(0, Math.min(at ?? selection.from, doc.content.size));
  const $pos = doc.resolve(pos);
  if ($pos.depth === 0) return pos;
  const top = $pos.node(1);
  if ($pos.depth === 1 && top.type.name === "paragraph" && top.content.size === 0 && doc.childCount > 0) return { from: $pos.before(1), to: $pos.after(1) };
  if (TOP_LEVEL.has(type)) return $pos.after(1);
  if ($pos.parent.isTextblock) return $pos.after($pos.depth);
  return pos;
}

/** Selects the node of `type` (optionally matching `match`) closest to `near`, so its settings show at once. */
export function selectNodeNear(editor: Editor, type: string, near: number, match?: (attrs: Record<string, unknown>) => boolean): void {
  let best: number | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === type && (!match || match(node.attrs))) {
      if (best === null || Math.abs(pos - near) < Math.abs(best - near)) best = pos;
    }
    return true;
  });
  if (best !== null) editor.commands.setNodeSelection(best);
}

/** Inserts `node` at a valid position near `at` (or the selection) and selects it. */
export function insertBlockNode(editor: Editor, at: number | null, node: JSONContent & { type: string }): boolean {
  const target = insertionTarget(editor, at, node.type);
  const ok = editor.chain().focus().insertContentAt(target, node).run();
  if (ok) {
    const near = typeof target === "number" ? target : target.from;
    const attrs = node.attrs ?? {};
    const key = node.type === "reusableBlock" ? "blockId" : node.type === "embed" ? "videoId" : node.type === "block" ? null : "assetId";
    selectNodeNear(editor, node.type, near, key ? (a) => a[key] === attrs[key] : undefined);
  }
  return ok;
}

/** Inserts several nodes (Markdown import) after the current top-level block. */
export function insertAfterCurrentBlock(editor: Editor, content: JSONContent[]): boolean {
  const { doc, selection } = editor.state;
  const $pos = doc.resolve(selection.from);
  const pos = $pos.depth >= 1 ? $pos.after(1) : selection.from;
  return editor.chain().focus().insertContentAt(pos, content).run();
}
