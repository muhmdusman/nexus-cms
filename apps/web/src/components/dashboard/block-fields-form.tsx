"use client";

import { useId, type ReactNode } from "react";
import { getBlock, type FieldDef } from "@nexus-cms/blocks";
import { Alert, Button, Field, Input, Select, Switch, Textarea, Label } from "@nexus-cms/ui";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { blockDefaults, fieldDefault } from "./block-defaults";

/** Render prop used for `image` fields. `value` is a media asset id or null. */
export type MediaPickerRender = (props: { value: string | null; onChange: (id: string | null) => void }) => ReactNode;

export interface BlockFieldsFormProps {
  /** Block type key from the @nexus-cms/blocks registry (e.g. "hero"). */
  blockType: string;
  /** Current block data. Missing keys are shown with the field's default. */
  value: Record<string, unknown>;
  /** Receives the complete next data object on every change. */
  onChange: (next: Record<string, unknown>) => void;
  /** Optional media picker for image fields. Without it, image fields are a text input for the asset id. */
  mediaPicker?: MediaPickerRender;
  /** Disables every control (read-only view). */
  disabled?: boolean;
}

type Data = Record<string, unknown>;

export { blockDefaults, fieldDefault };

function itemDefaults(fields: readonly FieldDef[]): Data {
  return Object.fromEntries(fields.map((f) => [f.name, fieldDefault(f)]));
}

/**
 * Form generated from a block definition's field config. Controlled: the parent owns the data.
 * The server validates the result again (validateBlockData), so this form only guides input.
 */
export function BlockFieldsForm({ blockType, value, onChange, mediaPicker, disabled = false }: BlockFieldsFormProps) {
  const prefix = useId();
  const def = getBlock(blockType);
  if (!def) {
    return <Alert tone="warning" title="Unknown block type">{`"${blockType}" is not a registered block.`}</Alert>;
  }
  return (
    <div className="grid gap-5" data-testid="block-fields-form" data-block-type={blockType}>
      <FieldsEditor fields={def.fields} value={value} onChange={onChange} idPrefix={prefix} mediaPicker={mediaPicker} disabled={disabled} />
    </div>
  );
}

interface FieldsEditorProps {
  fields: readonly FieldDef[];
  value: Data;
  onChange: (next: Data) => void;
  idPrefix: string;
  mediaPicker: MediaPickerRender | undefined;
  disabled: boolean;
}

function FieldsEditor({ fields, value, onChange, idPrefix, mediaPicker, disabled }: FieldsEditorProps) {
  const set = (name: string, v: unknown) => {
    const next = { ...value };
    if (v === undefined) delete next[name];
    else next[name] = v;
    onChange(next);
  };
  return (
    <>
      {fields.map((f) => (
        <FieldControl
          key={f.name}
          field={f}
          value={f.name in value ? value[f.name] : fieldDefault(f)}
          onChange={(v) => set(f.name, v)}
          id={`${idPrefix}-${f.name}`}
          mediaPicker={mediaPicker}
          disabled={disabled}
        />
      ))}
    </>
  );
}

interface FieldControlProps {
  field: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
  id: string;
  mediaPicker: MediaPickerRender | undefined;
  disabled: boolean;
}

const str = (v: unknown): string => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v));

function FieldControl({ field: f, value, onChange, id, mediaPicker, disabled }: FieldControlProps) {
  const common = { label: f.label, htmlFor: id, required: f.required === true, ...(f.hint ? { hint: f.hint } : {}) };
  switch (f.kind) {
    case "text":
      return (
        <Field {...common}>
          <Input value={str(value)} onChange={(e) => onChange(e.target.value)} disabled={disabled} {...(f.maxLength ? { maxLength: f.maxLength } : {})} />
        </Field>
      );
    case "textarea":
      return (
        <Field {...common}>
          <Textarea
            value={str(value)}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            rows={4}
            {...(f.maxLength ? { maxLength: f.maxLength } : {})}
          />
        </Field>
      );
    case "url":
      return (
        <Field {...common} hint={f.hint ?? "https://…, mailto:, tel: or a path starting with /"}>
          <Input type="text" inputMode="url" value={str(value)} onChange={(e) => onChange(e.target.value)} disabled={disabled} placeholder="https://" />
        </Field>
      );
    case "number":
      return (
        <Field {...common}>
          <Input
            type="number"
            value={typeof value === "number" && Number.isFinite(value) ? String(value) : ""}
            onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
            disabled={disabled}
            {...(f.min !== undefined ? { min: f.min } : {})}
            {...(f.max !== undefined ? { max: f.max } : {})}
          />
        </Field>
      );
    case "select":
      return (
        <Field {...common}>
          <Select value={str(value)} onChange={(e) => onChange(e.target.value)} disabled={disabled} options={f.options ?? []} />
        </Field>
      );
    case "boolean":
      return (
        <div className="flex items-center justify-between gap-4">
          <div className="grid gap-1">
            <Label htmlFor={id}>{f.label}</Label>
            {f.hint ? <p className="text-sm text-muted-fg">{f.hint}</p> : null}
          </div>
          <Switch id={id} checked={value === true} onCheckedChange={(c) => onChange(c === true)} disabled={disabled} />
        </div>
      );
    case "image": {
      const current = typeof value === "string" && value !== "" ? value : null;
      if (mediaPicker) {
        return (
          <div className="grid gap-2">
            <span className="text-sm font-medium text-fg" id={`${id}-label`}>
              {f.label}
              {f.required ? (
                <span aria-hidden="true" className="ml-0.5 text-danger">
                  *
                </span>
              ) : null}
            </span>
            <div role="group" aria-labelledby={`${id}-label`}>
              {mediaPicker({ value: current, onChange: (next) => onChange(next) })}
            </div>
            {f.hint ? <p className="text-sm text-muted-fg">{f.hint}</p> : null}
          </div>
        );
      }
      return (
        <Field {...common} hint={f.hint ?? "Media asset id (from the media library)"}>
          <Input
            value={current ?? ""}
            onChange={(e) => onChange(e.target.value.trim() === "" ? null : e.target.value.trim())}
            disabled={disabled}
            placeholder="00000000-0000-0000-0000-000000000000"
            spellCheck={false}
          />
        </Field>
      );
    }
    case "list":
      return <ListControl field={f} value={value} onChange={onChange} id={id} mediaPicker={mediaPicker} disabled={disabled} />;
  }
}

function ListControl({ field: f, value, onChange, id, mediaPicker, disabled }: FieldControlProps) {
  const items: Data[] = Array.isArray(value) ? value.map((x) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Data) : {})) : [];
  const itemFields = f.itemFields ?? [];
  const max = f.maxItems ?? 50;
  const itemLabel = f.itemLabel ?? "Item";
  const update = (next: Data[]) => onChange(next);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x!);
    update(next);
  };
  return (
    <fieldset className="grid gap-3 rounded-lg border border-border p-4">
      <legend className="px-1 text-sm font-medium text-fg">
        {f.label}
        {f.required ? (
          <span aria-hidden="true" className="ml-0.5 text-danger">
            *
          </span>
        ) : null}
        <span className="ml-2 font-normal text-muted-fg">
          {items.length}/{max}
        </span>
      </legend>
      {f.hint ? <p className="text-sm text-muted-fg">{f.hint}</p> : null}
      {items.length === 0 ? <p className="text-sm text-muted-fg">No {itemLabel.toLowerCase()}s yet.</p> : null}
      <ol className="grid gap-3">
        {items.map((item, i) => (
          <li key={i} className="grid gap-4 rounded-md border border-border bg-surface-2 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-fg">
                {itemLabel} {i + 1}
              </span>
              <div className="flex gap-1">
                <Button variant="ghost" size="icon" aria-label={`Move ${itemLabel} ${i + 1} up`} disabled={disabled || i === 0} onClick={() => move(i, i - 1)}>
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Move ${itemLabel} ${i + 1} down`}
                  disabled={disabled || i === items.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDown aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${itemLabel} ${i + 1}`}
                  disabled={disabled}
                  onClick={() => update(items.filter((_, j) => j !== i))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            </div>
            <FieldsEditor
              fields={itemFields}
              value={item}
              onChange={(next) => update(items.map((x, j) => (j === i ? next : x)))}
              idPrefix={`${id}-${i}`}
              mediaPicker={mediaPicker}
              disabled={disabled}
            />
          </li>
        ))}
      </ol>
      <div>
        <Button variant="secondary" size="sm" disabled={disabled || items.length >= max} onClick={() => update([...items, itemDefaults(itemFields)])}>
          <Plus aria-hidden="true" />
          Add {itemLabel.toLowerCase()}
        </Button>
      </div>
    </fieldset>
  );
}
