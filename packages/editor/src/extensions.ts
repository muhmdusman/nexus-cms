import { mergeAttributes, Node as TiptapNode, type AnyExtension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";

/**
 * A block image that references a media asset by id. The stored document never contains a URL:
 * URLs are resolved at render time so the delivery host (local, CDN) can change without rewriting content.
 * `previewSrc` only affects what the editor shows while editing.
 */
export const MediaImage = TiptapNode.create<{ previewSrc: (assetId: string) => string }>({
  name: "image",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { previewSrc: (assetId: string) => `/api/media/${assetId}/small` };
  },

  addAttributes() {
    return {
      assetId: { default: null, parseHTML: (el) => el.getAttribute("data-asset-id"), renderHTML: () => ({}) },
      alt: { default: null, parseHTML: (el) => el.getAttribute("alt"), renderHTML: () => ({}) },
    };
  },

  parseHTML() {
    return [{ tag: "img[data-asset-id]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const assetId = String(node.attrs.assetId ?? "");
    return ["img", mergeAttributes(HTMLAttributes, { "data-asset-id": assetId, alt: node.attrs.alt ?? "", src: this.options.previewSrc(assetId) })];
  },
});

export interface ExtensionOptions {
  previewSrc?: (assetId: string) => string;
}

/**
 * The Tiptap extension set. Its node and mark types must stay inside the allow-list enforced by
 * `validateDocument`; a test builds the schema and checks both agree.
 */
export function createExtensions(options: ExtensionOptions = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      link: { openOnClick: false, autolink: true, protocols: ["http", "https", "mailto", "tel"], HTMLAttributes: { rel: "noopener noreferrer nofollow ugc" } },
    }),
    options.previewSrc ? MediaImage.configure({ previewSrc: options.previewSrc }) : MediaImage,
  ];
}
