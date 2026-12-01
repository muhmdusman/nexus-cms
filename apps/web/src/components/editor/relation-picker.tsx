"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import type { RelatedEntry } from "@nexus-cms/content";
import { Badge, Input, Spinner, cn } from "@nexus-cms/ui";
import { searchEntriesAction } from "@/actions/editor";

/** Picker for a reference field: search entries of the target type and pick one or many. */
export function RelationPicker({
  siteId,
  entryId,
  typeKey,
  label,
  multiple,
  value,
  onChange,
  disabled,
  error,
  hint,
}: {
  siteId: string;
  entryId: string;
  typeKey: string;
  label: string;
  multiple: boolean;
  value: RelatedEntry[];
  onChange: (next: RelatedEntry[]) => void;
  disabled?: boolean;
  error?: string | undefined;
  hint?: string | undefined;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<RelatedEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const req = useRef(0);

  useEffect(() => {
    if (!open) return;
    const mine = ++req.current;
    setLoading(true);
    const t = setTimeout(async () => {
      const r = await searchEntriesAction(siteId, typeKey, q);
      if (mine !== req.current) return;
      setLoading(false);
      if (r.ok) {
        setResults(r.value.filter((x) => x.id !== entryId));
        setSearchError(null);
        setActive(0);
      } else setSearchError(r.message);
    }, 250);
    return () => clearTimeout(t);
  }, [open, q, siteId, typeKey, entryId]);

  const chosen = new Set(value.map((v) => v.id));
  const options = (results ?? []).filter((r) => !chosen.has(r.id));
  const add = (e: RelatedEntry) => {
    onChange(multiple ? [...value, e] : [e]);
    setQ("");
    if (!multiple) setOpen(false);
  };
  const listId = `${id}-list`;

  return (
    <div className="grid gap-2" data-testid={`relation-${typeKey}`}>
      <label htmlFor={`${id}-input`} className="text-sm font-medium">
        {label}
      </label>
      {value.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label={`Selected ${label.toLowerCase()}`}>
          {value.map((v) => (
            <li key={v.id}>
              <Badge tone={v.status === "published" ? "primary" : "neutral"} className="gap-1 pr-1">
                {v.title}
                {v.status !== "published" ? <span className="text-xs opacity-70">({v.status})</span> : null}
                {!disabled ? (
                  <button
                    type="button"
                    aria-label={`Remove ${v.title}`}
                    className="rounded-sm p-0.5 hover:bg-muted"
                    onClick={() => onChange(value.filter((x) => x.id !== v.id))}
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                ) : null}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
      {!disabled && (multiple || value.length === 0) ? (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-fg" aria-hidden />
          <Input
            id={`${id}-input`}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            {...(error ? { "aria-invalid": true } : {})}
            {...(hint || error ? { "aria-describedby": `${id}-desc` } : {})}
            className="pl-9"
            placeholder={`Search ${label.toLowerCase()}`}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setActive((a) => Math.min(a + 1, Math.max(options.length - 1, 0)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter" && open && options[active]) {
                e.preventDefault();
                add(options[active]!);
              } else if (e.key === "Escape") setOpen(false);
            }}
          />
          {open ? (
            <ul
              id={listId}
              role="listbox"
              aria-label={`${label} results`}
              className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-border bg-surface p-1 shadow-md"
            >
              {loading && results === null ? (
                <li className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-fg">
                  <Spinner size="sm" label="Searching" /> Searching…
                </li>
              ) : searchError ? (
                <li className="px-2 py-1.5 text-sm text-danger">{searchError}</li>
              ) : options.length === 0 ? (
                <li className="px-2 py-1.5 text-sm text-muted-fg">{q ? "No matching entries" : "No entries of this type yet"}</li>
              ) : (
                options.map((o, i) => (
                  <li
                    key={o.id}
                    role="option"
                    aria-selected={i === active}
                    className={cn("cursor-pointer rounded-sm px-2 py-1.5 text-sm", i === active ? "bg-muted" : "hover:bg-muted/60")}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      add(o);
                    }}
                    onMouseEnter={() => setActive(i)}
                  >
                    {o.title} {o.status !== "published" ? <span className="text-xs text-muted-fg">({o.status})</span> : null}
                  </li>
                ))
              )}
            </ul>
          ) : null}
        </div>
      ) : null}
      {hint || error ? (
        <p id={`${id}-desc`} className={cn("text-xs", error ? "text-danger" : "text-muted-fg")}>
          {error ?? hint}
        </p>
      ) : null}
    </div>
  );
}
