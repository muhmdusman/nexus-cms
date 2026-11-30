"use client";

import { useId } from "react";
import { ImageIcon } from "lucide-react";
import { Button, Select } from "@nexus-cms/ui";
import { dashboardMediaUrl } from "@/lib/media-url";

export interface MediaOption {
  id: string;
  filename: string;
}

/**
 * Simple picker over the site's ready media (passed in by the server page). Shows a thumbnail of the choice.
 * Ids that are not in the list (for example deleted media) are shown as "unavailable" and can be cleared.
 */
export function MediaSelect({
  value,
  onChange,
  media,
  id,
  name,
  emptyLabel = "No image",
  disabled,
  ...aria
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  media: MediaOption[];
  id?: string;
  name?: string;
  emptyLabel?: string;
  disabled?: boolean;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
}) {
  const generated = useId();
  const selectId = id ?? generated;
  const known = value ? media.some((m) => m.id === value) : true;
  return (
    <div className="flex items-start gap-3">
      <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted">
        {value && known ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={dashboardMediaUrl(value, "thumbnail")} alt="" className="size-full object-cover" />
        ) : (
          <ImageIcon aria-hidden="true" className="size-5 text-muted-fg" />
        )}
      </div>
      <div className="grid flex-1 gap-2">
        <Select
          id={selectId}
          {...(name ? { name } : {})}
          value={value ?? ""}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value || null)}
          {...aria}
        >
          <option value="">{emptyLabel}</option>
          {!known && value ? <option value={value}>Unavailable media ({value.slice(0, 8)}…)</option> : null}
          {media.map((m) => (
            <option key={m.id} value={m.id}>
              {m.filename}
            </option>
          ))}
        </Select>
        {media.length === 0 ? <p className="text-xs text-muted-fg">No ready images yet. Upload some in the media library.</p> : null}
        {value ? (
          <Button variant="link" size="sm" className="h-auto justify-self-start p-0" onClick={() => onChange(null)} disabled={disabled}>
            Remove image
          </Button>
        ) : null}
      </div>
    </div>
  );
}
