"use client";

import { KeyRound, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ApiKeyItem } from "@nexus-cms/content";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  EmptyState,
  Field,
  Input,
  Label,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@nexus-cms/ui";
import { createApiKeyAction, revokeApiKeyAction } from "@/actions/developers";
import { SecretDialog } from "./secret-dialog";

const SCOPE_HELP: Record<string, string> = {
  "content:read": "Read entries, including drafts",
  "content:write": "Create and edit drafts",
  "content:publish": "Publish and unpublish entries",
  "media:read": "Read media details and URLs",
};
const EXPIRY = [
  { value: "", label: "Never" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "1 year" },
];

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" }) : "Never");

function keyState(k: ApiKeyItem): { label: string; tone: "success" | "danger" | "neutral" } {
  if (k.revokedAt) return { label: "Revoked", tone: "neutral" };
  if (k.expiresAt && new Date(k.expiresAt) <= new Date()) return { label: "Expired", tone: "danger" };
  return { label: "Active", tone: "success" };
}

export function ApiKeysPanel({ siteId, keys, canManage, scopes }: { siteId: string; keys: ApiKeyItem[]; canManage: boolean; scopes: readonly string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<string[]>(["content:read"]);
  const [expiry, setExpiry] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const reset = () => {
    setName("");
    setChosen(["content:read"]);
    setExpiry("");
    setError(null);
  };

  const submit = () =>
    start(async () => {
      if (!name.trim()) return setError("Give the key a name");
      if (chosen.length === 0) return setError("Choose at least one scope");
      const r = await createApiKeyAction({ siteId, name: name.trim(), scopes: chosen, expiresInDays: expiry ? Number(expiry) : null });
      if (!r.ok) return setError(r.message);
      setOpen(false);
      reset();
      setToken(r.value.token);
      router.refresh();
    });

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-fg">
          Keys authenticate server-to-server requests to the content API for this site. Send them as{" "}
          <code className="font-mono text-xs">Authorization: Bearer &lt;key&gt;</code>.
        </p>
        {canManage ? (
          <Button onClick={() => setOpen(true)} data-testid="create-api-key">
            <Plus aria-hidden /> Create API key
          </Button>
        ) : null}
      </div>
      {!canManage ? <Alert tone="info">Only organization admins can create or revoke API keys.</Alert> : null}

      {keys.length === 0 ? (
        <EmptyState
          headingLevel={3}
          icon={<KeyRound />}
          title="No API keys"
          description={canManage ? "Create a key to read or write content from your own code." : "An admin has not created any keys yet."}
        />
      ) : (
        <Table scrollLabel="API keys" data-testid="api-key-list">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Key</TableHead>
              <TableHead>Scopes</TableHead>
              <TableHead>Last used</TableHead>
              <TableHead>Expires</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {keys.map((k) => {
              const s = keyState(k);
              return (
                <TableRow key={k.id} data-key-name={k.name}>
                  <TableCell>
                    <span className="font-medium text-fg">{k.name}</span>
                    <span className="block text-xs text-muted-fg">
                      Created {fmt(k.createdAt)}
                      {k.createdBy ? ` by ${k.createdBy}` : ""}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-xs whitespace-nowrap">nxk_{k.prefix}_&hellip;</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {k.scopes.map((sc) => (
                        <Badge key={sc} tone="info">
                          {sc}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{fmt(k.lastUsedAt)}</TableCell>
                  <TableCell className="whitespace-nowrap">{k.expiresAt ? fmt(k.expiresAt) : "Never"}</TableCell>
                  <TableCell>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {canManage && !k.revokedAt ? (
                      <ConfirmDialog
                        trigger={
                          <Button variant="ghost" size="sm" aria-label={`Revoke ${k.name}`}>
                            Revoke
                          </Button>
                        }
                        title={`Revoke "${k.name}"?`}
                        description="Requests using this key fail immediately. This cannot be undone."
                        confirmLabel="Revoke key"
                        onConfirm={async () => {
                          const r = await revokeApiKeyAction({ siteId, id: k.id });
                          if (r.ok) {
                            toast({ title: "API key revoked", tone: "success" });
                            router.refresh();
                          } else toast({ title: "Could not revoke the key", description: r.message, tone: "danger" });
                        }}
                      />
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) reset();
        }}
      >
        {open ? (
          <DialogContent title="Create API key" description="Grant only the scopes your integration needs.">
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              {error ? <Alert tone="danger">{error}</Alert> : null}
              <Field label="Name" hint="For example the app or server that uses it.">
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoFocus />
              </Field>
              <fieldset className="grid gap-2">
                <legend className="mb-1 text-sm font-medium text-fg">Scopes</legend>
                {scopes.map((sc) => (
                  <div key={sc} className="flex items-start gap-3">
                    <Checkbox
                      id={`scope-${sc}`}
                      checked={chosen.includes(sc)}
                      onCheckedChange={(v) => setChosen((cur) => (v === true ? [...new Set([...cur, sc])] : cur.filter((x) => x !== sc)))}
                    />
                    <Label htmlFor={`scope-${sc}`} className="grid gap-0.5">
                      <span className="font-mono text-xs">{sc}</span>
                      <span className="font-normal text-muted-fg">{SCOPE_HELP[sc] ?? ""}</span>
                    </Label>
                  </div>
                ))}
              </fieldset>
              <Field label="Expires">
                <Select value={expiry} onChange={(e) => setExpiry(e.target.value)} options={EXPIRY} />
              </Field>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="secondary">Cancel</Button>
                </DialogClose>
                <Button type="submit" loading={pending}>
                  Create key
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>

      <SecretDialog title="Your new API key" label="API key" secret={token} onClose={() => setToken(null)} />
    </div>
  );
}
