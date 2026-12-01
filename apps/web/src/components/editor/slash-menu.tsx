"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { SuggestionKeyDownProps, SuggestionProps } from "@tiptap/suggestion";
import type { SlashItem } from "@nexus-cms/editor/tiptap";
import { cn } from "@nexus-cms/ui";

type Props = SuggestionProps<SlashItem, SlashItem>;

/** Bridge between the Suggestion plugin (created once with the editor) and the React menu. */
export interface SlashBridge {
  update: (props: Props) => void;
  keyDown: (props: SuggestionKeyDownProps) => boolean;
  exit: () => void;
}

export const noopBridge: SlashBridge = { update: () => {}, keyDown: () => false, exit: () => {} };

/** `render` option for createSlashCommand, forwarding to whatever menu is mounted in `bridge`. */
export function slashRender(bridge: RefObject<SlashBridge>) {
  return () => ({
    onStart: (p: Props) => bridge.current.update(p),
    onUpdate: (p: Props) => bridge.current.update(p),
    onKeyDown: (p: SuggestionKeyDownProps) => bridge.current.keyDown(p),
    onExit: () => bridge.current.exit(),
  });
}

/** The "/" command popup: grouped, filtered items with arrow-key navigation, Enter/Tab to run, Escape to close. */
export function SlashMenu({ bridge }: { bridge: RefObject<SlashBridge> }) {
  const [props, setProps] = useState<Props | null>(null);
  const [index, setIndex] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const listId = useId();
  const latest = useRef({ props, index });
  latest.current = { props, index };
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = bridge.current;
    bridge.current = {
      update: (p) => {
        setProps(p);
        setIndex((i) => (latest.current.props?.query === p.query ? Math.min(i, Math.max(p.items.length - 1, 0)) : 0));
        const rect = p.clientRect?.();
        if (rect) setPos({ top: rect.bottom + 6, left: rect.left });
      },
      keyDown: ({ event }) => {
        const { props: cur, index: i } = latest.current;
        if (!cur) return false;
        const n = cur.items.length;
        if (event.key === "ArrowDown") {
          setIndex(n ? (i + 1) % n : 0);
          return true;
        }
        if (event.key === "ArrowUp") {
          setIndex(n ? (i - 1 + n) % n : 0);
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          const item = cur.items[i];
          if (!item) return event.key === "Enter" ? false : true;
          cur.command(item);
          return true;
        }
        if (event.key === "Escape") {
          setProps(null);
          return true;
        }
        return false;
      },
      exit: () => {
        setProps(null);
        setPos(null);
      },
    };
    return () => {
      bridge.current = prev;
    };
  }, [bridge]);

  useLayoutEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index, props]);

  if (!props || !pos || typeof document === "undefined") return null;
  // Keep the popup inside the viewport.
  const top = Math.min(pos.top, window.innerHeight - 320);
  const left = Math.min(pos.left, window.innerWidth - 300);
  let lastGroup = "";

  return createPortal(
    <div
      ref={listRef}
      id={listId}
      role="listbox"
      aria-label="Insert block"
      data-testid="slash-menu"
      className="fixed z-50 max-h-80 w-72 overflow-y-auto rounded-md border border-border bg-surface p-1 text-fg shadow-lg"
      style={{ top: Math.max(top, 8), left: Math.max(left, 8) }}
    >
      {props.items.length === 0 ? (
        <p className="px-2 py-1.5 text-sm text-muted-fg">No matching blocks</p>
      ) : (
        props.items.map((item, i) => {
          const header = item.group !== lastGroup ? item.group : null;
          lastGroup = item.group;
          return (
            <div key={item.id}>
              {header ? <div className="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-fg">{header}</div> : null}
              <div
                role="option"
                aria-selected={i === index}
                data-index={i}
                data-testid={`slash-item-${item.id}`}
                className={cn("cursor-pointer rounded-sm px-2 py-1.5", i === index ? "bg-muted" : "hover:bg-muted/60")}
                onMouseEnter={() => setIndex(i)}
                onMouseDown={(e) => {
                  // Keep the editor focused; run on mousedown so the selection is still in place.
                  e.preventDefault();
                  props.command(item);
                }}
              >
                <div className="text-sm font-medium">{item.title}</div>
                <div className="text-xs text-muted-fg">{item.description}</div>
              </div>
            </div>
          );
        })
      )}
    </div>,
    document.body,
  );
}
