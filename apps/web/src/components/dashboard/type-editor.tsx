"use client";

import { useState } from "react";
import type { FieldType as ContentFieldType } from "@nexus-cms/content";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Lock, Plus, Trash2 } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Field,
  Input,
  Label,
  Select,
  Switch,
  Textarea,
} from "@nexus-cms/ui";
import { createContentTypeAction, updateContentTypeAction } from "@/actions/content-types";
import { useAction } from "./use-action";

/** Mirrors FIELD_TYPES in @nexus-cms/content (fields.ts); kept here so this client file does not import server code. */
export const FIELD_TYPE_OPTIONS = [
  { value: "text", label: "Text (single line)" },
  { value: "textarea", label: "Text (multi-line)" },
  { value: "number", label: "Number" },
  { value: "boolean", label: "Yes / no" },
  { value: "date", label: "Date" },
  { value: "select", label: "Choice (select)" },
  { value: "url", label: "Link (URL)" },
  { value: "media", label: "Media" },
  { value: "reference", label: "Reference to other entries" },
] as const;

type FieldType = (typeof FIELD_TYPE_OPTIONS)[number]["value"];
// Compile-time guard: the list above must match the service's FIELD_TYPES exactly.
type SameTypes = [ContentFieldType] extends [FieldType] ? ([FieldType] extends [ContentFieldType] ? true : false) : false;
const fieldTypesMatch: SameTypes = true;
void fieldTypesMatch;

/** Fields that ship with built-in types (database migration cms_model, private.builtin_type_fields). Shown read-only. */
const BUILTIN_FIELD_KEYS: Record<string, readonly string[]> = {
  post: ["categories", "tags", "authors"],
  author: ["role", "avatar", "website"],
  category: ["description"],
  tag: ["description"],
};

export interface FieldDefinitionValue {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  hint?: string;
  maxLength?: number;
  min?: number;
  max?: number;
  options?: string[];
  to?: string;
  multiple?: boolean;
}

type Patch = { [K in keyof FieldDefinitionValue]?: FieldDefinitionValue[K] | undefined };

interface Row {
  uid: number;
  keyEdited: boolean;
  locked: boolean;
  optionsText: string;
  def: FieldDefinitionValue;
}

export interface TypeEditorProps {
  siteId: string;
  mode: "create" | "edit";
  canManage: boolean;
  initial?: {
    key: string;
    name: string;
    description: string | null;
    urlPrefix: string;
    hasBody: boolean;
    isBuiltin: boolean;
    fields: FieldDefinitionValue[];
  };
  /** Types that reference fields may point to. */
  targetTypes: { key: string; name: string }[];
}

const toKey = (s: string, max = 40) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .replace(/_+$/, "")
    .slice(0, max);
const toPrefix = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

let uidCounter = 0;
const nextUid = () => ++uidCounter;

/** Removes properties that do not apply to the field type so the strict server schema accepts the definition. */
function cleanDef(row: Row): FieldDefinitionValue {
  const d = row.def;
  const out: FieldDefinitionValue = { key: d.key.trim(), label: d.label.trim(), type: d.type };
  if (d.required) out.required = true;
  if (d.hint?.trim()) out.hint = d.hint.trim();
  if ((d.type === "text" || d.type === "textarea") && d.maxLength) out.maxLength = d.maxLength;
  if (d.type === "number") {
    if (d.min !== undefined && Number.isFinite(d.min)) out.min = d.min;
    if (d.max !== undefined && Number.isFinite(d.max)) out.max = d.max;
  }
  if (d.type === "select")
    out.options = row.optionsText
      .split("\n")
      .map((o) => o.trim())
      .filter(Boolean);
  if (d.type === "reference") {
    if (d.to) out.to = d.to;
    if (d.multiple) out.multiple = true;
  }
  return out;
}

/** Create or edit a content type, including the field builder. The service validates everything again. */
export function TypeEditor({ siteId, mode, canManage, initial, targetTypes }: TypeEditorProps) {
  const router = useRouter();
  const { pending, error, run } = useAction();
  const isBuiltin = initial?.isBuiltin === true;
  const lockedKeys = new Set(isBuiltin && initial ? (BUILTIN_FIELD_KEYS[initial.key] ?? []) : []);
  const [name, setName] = useState(initial?.name ?? "");
  const [key, setKey] = useState(initial?.key ?? "");
  const [keyEdited, setKeyEdited] = useState(mode === "edit");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [urlPrefix, setUrlPrefix] = useState(initial?.urlPrefix ?? "");
  const [prefixEdited, setPrefixEdited] = useState(mode === "edit");
  const [hasBody, setHasBody] = useState(initial?.hasBody ?? true);
  const [rows, setRows] = useState<Row[]>(() =>
    (initial?.fields ?? []).map((def) => ({
      uid: nextUid(),
      keyEdited: true,
      locked: lockedKeys.has(def.key),
      optionsText: (def.options ?? []).join("\n"),
      def,
    })),
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const readOnly = !canManage;

  const updateRow = (uid: number, patch: Patch, extra: Partial<Row> = {}) =>
    setRows((rs) => rs.map((r) => (r.uid === uid ? { ...r, ...extra, def: { ...r.def, ...patch } as FieldDefinitionValue } : r)));
  const move = (i: number, to: number) =>
    setRows((rs) => {
      if (to < 0 || to >= rs.length) return rs;
      const next = [...rs];
      const [x] = next.splice(i, 1);
      next.splice(to, 0, x!);
      return next;
    });

  const submit = async () => {
    setLocalError(null);
    if (mode === "create" && key === "new") {
      setLocalError('"new" cannot be used as a key. Choose another one.');
      return;
    }
    const keys = rows.map((r) => r.def.key.trim());
    const dup = keys.find((k, i) => k && keys.indexOf(k) !== i);
    if (dup) {
      setLocalError(`Two fields use the key "${dup}". Field keys must be unique.`);
      return;
    }
    const input = { siteId, key, name, description, urlPrefix, hasBody, fields: rows.map(cleanDef) };
    if (mode === "create") {
      await run(() => createContentTypeAction(input), {
        success: "Content type created",
        toastError: false,
        refresh: false,
        onSuccess: (v) => router.push(`/dashboard/sites/${siteId}/types/${v.key}`),
      });
    } else {
      await run(() => updateContentTypeAction(input), { success: "Content type saved", toastError: false });
    }
  };

  return (
    <form
      className="grid gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      data-testid="type-editor"
    >
      {error || localError ? (
        <Alert tone="danger" title="The content type was not saved">
          <p>{localError ?? error?.message}</p>
          {error?.details && error.details.length > 1 ? (
            <ul className="mt-1 list-disc pl-5">
              {error.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          ) : null}
        </Alert>
      ) : null}
      {readOnly ? <Alert tone="info">You can view this content type. Only website admins can change it.</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            Basics
          </CardTitle>
          {isBuiltin ? <CardDescription>This is a built-in type. Its key, URL prefix, body setting and standard fields are fixed.</CardDescription> : null}
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <Field label="Name" required hint="Plural, as shown in the sidebar (e.g. Products)">
            <Input
              value={name}
              maxLength={80}
              disabled={readOnly}
              onChange={(e) => {
                setName(e.target.value);
                if (mode === "create" && !keyEdited) setKey(toKey(e.target.value));
                if (mode === "create" && !prefixEdited) setUrlPrefix(toPrefix(e.target.value));
              }}
            />
          </Field>
          <Field
            label="Key"
            required
            hint={mode === "create" ? "Used by the API. Lowercase letters, digits and underscores. Cannot change later." : "The key cannot be changed."}
          >
            <Input
              value={key}
              maxLength={41}
              disabled={readOnly || mode === "edit"}
              spellCheck={false}
              pattern="[a-z][a-z0-9_]{1,40}"
              onChange={(e) => {
                setKey(e.target.value.toLowerCase());
                setKeyEdited(true);
              }}
            />
          </Field>
          <Field
            label="URL prefix"
            required={!isBuiltin}
            hint={isBuiltin ? "Fixed for built-in types." : `Public address: /${urlPrefix || "prefix"}/entry-slug`}
          >
            <Input
              value={urlPrefix}
              maxLength={40}
              disabled={readOnly || isBuiltin}
              spellCheck={false}
              onChange={(e) => {
                setUrlPrefix(e.target.value.toLowerCase());
                setPrefixEdited(true);
              }}
            />
          </Field>
          <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
            <div className="grid gap-1">
              <Label htmlFor="type-has-body">Has a body</Label>
              <p className="text-sm text-muted-fg">Entries get the rich text editor and blocks.</p>
            </div>
            <Switch id="type-has-body" checked={hasBody} onCheckedChange={(c) => setHasBody(c === true)} disabled={readOnly || isBuiltin} />
          </div>
          <Field label="Description" className="sm:col-span-2">
            <Textarea value={description} maxLength={300} rows={2} disabled={readOnly} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div className="grid gap-1.5">
            <CardTitle as="h2" className="text-base">
              Fields
            </CardTitle>
            <CardDescription>Extra fields shown in the editor next to the title, address and body. Up to 40.</CardDescription>
          </div>
          {!readOnly ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={rows.length >= 40}
              onClick={() =>
                setRows((rs) => [...rs, { uid: nextUid(), keyEdited: false, locked: false, optionsText: "", def: { key: "", label: "", type: "text" } }])
              }
            >
              <Plus aria-hidden="true" />
              Add field
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-fg">
              No custom fields. Entries have a title, address{hasBody ? ", body" : ""} and SEO settings.
            </p>
          ) : (
            <ol className="grid gap-4" data-testid="field-list">
              {rows.map((row, i) => (
                <FieldRow
                  key={row.uid}
                  row={row}
                  index={i}
                  count={rows.length}
                  readOnly={readOnly || row.locked}
                  targetTypes={targetTypes}
                  onChange={(patch, extra) => updateRow(row.uid, patch, extra)}
                  onMove={(to) => move(i, to)}
                  onRemove={() => setRows((rs) => rs.filter((r) => r.uid !== row.uid))}
                  canReorder={!readOnly}
                />
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      {!readOnly ? (
        <div className="flex gap-2">
          <Button type="submit" loading={pending} data-testid="save-type">
            {mode === "create" ? "Create content type" : "Save changes"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

function FieldRow({
  row,
  index,
  count,
  readOnly,
  canReorder,
  targetTypes,
  onChange,
  onMove,
  onRemove,
}: {
  row: Row;
  index: number;
  count: number;
  readOnly: boolean;
  canReorder: boolean;
  targetTypes: { key: string; name: string }[];
  onChange: (patch: Patch, extra?: Partial<Row>) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const d = row.def;
  const label = d.label || `Field ${index + 1}`;
  const num = (v: string): number | undefined => (v.trim() === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
  return (
    <li className="grid gap-4 rounded-lg border border-border bg-surface-2 p-4" data-testid="field-row">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-fg">
          {label}
          <Badge>{FIELD_TYPE_OPTIONS.find((o) => o.value === d.type)?.label ?? d.type}</Badge>
          {row.locked ? (
            <Badge tone="info">
              <Lock aria-hidden="true" className="size-3" />
              Built-in
            </Badge>
          ) : null}
        </p>
        {canReorder ? (
          <div className="flex gap-1">
            <Button variant="ghost" size="icon" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(index + 1)}>
              <ArrowDown aria-hidden="true" />
            </Button>
            {!row.locked ? (
              <Button variant="ghost" size="icon" aria-label={`Remove ${label}`} onClick={onRemove}>
                <Trash2 aria-hidden="true" className="text-danger" />
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Label" required>
          <Input
            value={d.label}
            maxLength={80}
            disabled={readOnly}
            onChange={(e) => onChange({ label: e.target.value, ...(row.keyEdited ? {} : { key: toKey(e.target.value) }) })}
          />
        </Field>
        <Field label="Key" required hint="Lowercase letters, digits, underscores">
          <Input
            value={d.key}
            maxLength={41}
            disabled={readOnly}
            spellCheck={false}
            onChange={(e) => onChange({ key: e.target.value.toLowerCase() }, { keyEdited: true })}
          />
        </Field>
        <Field label="Type">
          <Select value={d.type} disabled={readOnly} options={FIELD_TYPE_OPTIONS} onChange={(e) => onChange({ type: e.target.value as FieldType })} />
        </Field>
        {d.type === "text" || d.type === "textarea" ? (
          <Field label="Maximum length" hint={d.type === "text" ? "Default 300" : "Default 5000"}>
            <Input
              type="number"
              min={1}
              max={20000}
              value={d.maxLength ?? ""}
              disabled={readOnly}
              onChange={(e) => onChange({ maxLength: num(e.target.value) })}
            />
          </Field>
        ) : null}
        {d.type === "number" ? (
          <>
            <Field label="Minimum">
              <Input type="number" value={d.min ?? ""} disabled={readOnly} onChange={(e) => onChange({ min: num(e.target.value) })} />
            </Field>
            <Field label="Maximum">
              <Input type="number" value={d.max ?? ""} disabled={readOnly} onChange={(e) => onChange({ max: num(e.target.value) })} />
            </Field>
          </>
        ) : null}
        {d.type === "select" ? (
          <Field label="Options" required hint="One option per line (up to 50)" className="sm:col-span-2">
            <Textarea value={row.optionsText} rows={3} disabled={readOnly} onChange={(e) => onChange({}, { optionsText: e.target.value })} />
          </Field>
        ) : null}
        {d.type === "reference" ? (
          <>
            <Field label="Target type" required>
              <Select
                value={d.to ?? ""}
                disabled={readOnly}
                placeholder="Choose a type"
                options={targetTypes.map((t) => ({ value: t.key, label: t.name }))}
                onChange={(e) => onChange({ to: e.target.value || undefined })}
              />
            </Field>
            <div className="flex items-center gap-2 self-end pb-2">
              <Checkbox
                id={`multiple-${row.uid}`}
                checked={d.multiple === true}
                disabled={readOnly}
                onCheckedChange={(c) => onChange({ multiple: c === true })}
              />
              <Label htmlFor={`multiple-${row.uid}`}>Allow several</Label>
            </div>
          </>
        ) : null}
        <Field label="Hint" hint="Help text shown under the field" className="sm:col-span-2">
          <Input value={d.hint ?? ""} maxLength={200} disabled={readOnly} onChange={(e) => onChange({ hint: e.target.value })} />
        </Field>
        <div className="flex items-center gap-2 self-end pb-2">
          <Checkbox id={`required-${row.uid}`} checked={d.required === true} disabled={readOnly} onCheckedChange={(c) => onChange({ required: c === true })} />
          <Label htmlFor={`required-${row.uid}`}>Required</Label>
        </div>
      </div>
    </li>
  );
}
