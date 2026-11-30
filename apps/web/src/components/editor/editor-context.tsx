"use client";

import { createContext, useContext } from "react";
import type { ReusableBlock } from "@nexus-cms/content";
import type { MediaBrief } from "@/actions/editor";

/** Data and callbacks the React node views need. Node views render inside EditorContent, below this provider. */
export interface EditorUi {
  siteId: string;
  readOnly: boolean;
  /** Names and kinds of media used in the document (loaded on demand). */
  media: Record<string, MediaBrief>;
  requestMedia: (ids: string[]) => void;
  /** Reusable blocks of the site, by id (null while loading). */
  reusable: Record<string, ReusableBlock> | null;
  /** Opens the block settings dialog for the custom block at `pos`. */
  editBlock: (pos: number) => void;
  /** Opens the media picker to replace the asset of the node at `pos`. */
  replaceMedia: (pos: number, kind: "image" | "video" | "document") => void;
}

export const EditorUiContext = createContext<EditorUi | null>(null);

export function useEditorUi(): EditorUi {
  const ui = useContext(EditorUiContext);
  if (!ui) throw new Error("useEditorUi must be used inside EditorUiContext");
  return ui;
}
