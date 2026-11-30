"use client";

import { Plus, RefreshCw, Webhook } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import type { WebhookItem } from "@nexus-cms/content";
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
  Skeleton,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@nexus-cms/ui";
import { createWebhookAction, deleteWebhookAction, listDeliveriesAction, setWebhookActiveAction, type Delivery } from "@/actions/developers";
import { SecretDialog } from "./secret-dialog";

const EVENT_HELP: Record<string, string> = {
  "entry.published": "An entry went live",
  "entry.unpublished": "An entry was taken offline",
  "entry.archived": "An entry was archived",
  "media.ready": "A file finished processing",
  "media.deleted": "A file was deleted",
};
const fmt = (iso: string) => new Date(iso).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });
const deliveryTone = (s: string): "success" | "danger" | "warning" => (s === "succeeded" ? "success" : s === "failed" ? "danger" : "warning");

function DeliveriesDialog({ siteId, hook, onClose }: { siteId: string; hook: WebhookItem | null; onClose: () => void }) {
  const [rows, setRows] = useState<Delivery[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, start] = useTransition();
  const load = useCallback(() => {
    if (!hook) return;
    start(async () => {
      const r = await listDeliveriesAction({ siteId, webhookId: hook.id });
      if (r.ok) {
        setRows(r.value);
        setError(null);
      } else setError(r.message);
    });
  }, [hook, siteId]);
  useEffect(() => {
    setRows(null);
    load();
  }, [load]);

  return (
    <Dialog open={hook !== null} onOpenChange={(o) => !o && onClose()}>
      {hook ? (
        <DialogContent
          title={`Deliveries: ${hook.name}`}
          description="The 50 most recent attempts. Failed deliveries are retried with backoff."
          className="max-w-3xl"
        >
          <div className="flex justify-end">
            <Button variant="secondary" size="sm" onClick={load} loading={loading}>
              <RefreshCw aria-hidden /> Refresh
            </Button>
          </div>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {rows === null && !error ? (
            <div className="grid gap-2" aria-busy="true">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : rows && rows.length === 0 ? (
            <EmptyState headingLevel={3} title="No deliveries yet" description="Deliveries appear here when a subscribed event happens." className="p-6" />
          ) : rows ? (
            <Table scrollLabel="Webhook deliveries" data-testid="delivery-list">
              <TableHeader>
                <TableRow>
                  <TableHead>Event</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Attempts</TableHead>
                  <TableHead>Response</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="font-mono text-xs">{d.event}</TableCell>
                    <TableCell>
                      <Badge tone={deliveryTone(d.status)}>{d.status}</Badge>
                    </TableCell>
                    <TableCell>{d.attempts}</TableCell>
                    <TableCell className="max-w-56">
                      {d.responseStatus !== null ? (
                        <span className="font-mono text-xs">HTTP {d.responseStatus}</span>
                      ) : (
                        <span className="text-muted-fg">&mdash;</span>
                      )}
                      {d.error ? (
                        <span className="block truncate text-xs text-danger" title={d.error}>
                          {d.error}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{fmt(d.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function ActiveSwitch({ siteId, hook }: { siteId: string; hook: WebhookItem }) {
  const router = useRouter();
  const [active, setActive] = useState(hook.isActive);
  const [pending, start] = useTransition();
  useEffect(() => setActive(hook.isActive), [hook.isActive]);
  return (
    <Switch
      checked={active}
      disabled={pending}
      aria-label={`${active ? "Disable" : "Enable"} ${hook.name}`}
      onCheckedChange={(v) =>
        start(async () => {
          setActive(v);
          const r = await setWebhookActiveAction({ siteId, id: hook.id, active: v });
          if (r.ok) {
            toast({ title: v ? "Webhook enabled" : "Webhook disabled", tone: "success" });
            router.refresh();
          } else {
            setActive(!v);
            toast({ title: "Could not change the webhook", description: r.message, tone: "danger" });
          }
        })
      }
    />
  );
}

export function WebhooksPanel({
  siteId,
  items,
  canManage,
  events,
  allowInsecure,
}: {
  siteId: string;
  items: WebhookItem[];
  canManage: boolean;
  events: readonly string[];
  allowInsecure: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [chosen, setChosen] = useState<string[]>(["entry.published", "entry.unpublished"]);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [deliveriesFor, setDeliveriesFor] = useState<WebhookItem | null>(null);
  const [pending, start] = useTransition();

  const reset = () => {
    setName("");
    setUrl("");
    setChosen(["entry.published", "entry.unpublished"]);
    setError(null);
  };

  const submit = () =>
    start(async () => {
      if (!url.trim()) return setError("Enter the URL that receives the events");
      if (chosen.length === 0) return setError("Choose at least one event");
      const r = await createWebhookAction({ siteId, name: name.trim(), url: url.trim(), events: chosen });
      if (!r.ok) return setError(r.message);
      setOpen(false);
      reset();
      setSecret(r.value.secret);
      router.refresh();
    });

  if (!canManage) {
    return <Alert tone="info">You do not have permission to manage webhooks on this site.</Alert>;
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-fg">
          NEXUS POSTs a JSON payload to your URL when events happen. Verify the <code className="font-mono text-xs">X-Nexus-Signature</code> header with the
          webhook secret.
        </p>
        <Button onClick={() => setOpen(true)} data-testid="create-webhook">
          <Plus aria-hidden /> Add webhook
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          headingLevel={3}
          icon={<Webhook />}
          title="No webhooks"
          description="Add one to rebuild a static site, purge a cache or notify a chat channel when content changes."
        />
      ) : (
        <Table scrollLabel="Webhooks" data-testid="webhook-list">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Events</TableHead>
              <TableHead>Last delivery</TableHead>
              <TableHead>Enabled</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((w) => (
              <TableRow key={w.id} data-webhook-name={w.name}>
                <TableCell className="max-w-72">
                  <span className="font-medium text-fg">{w.name}</span>
                  <span className="block truncate font-mono text-xs text-muted-fg" title={w.url}>
                    {w.url}
                  </span>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {w.events.map((e) => (
                      <Badge key={e}>{e}</Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {w.lastDelivery ? (
                    <span className="flex items-center gap-2">
                      <Badge tone={deliveryTone(w.lastDelivery.status)}>{w.lastDelivery.status}</Badge>
                      <span className="text-xs text-muted-fg">
                        {w.lastDelivery.responseStatus !== null ? `HTTP ${w.lastDelivery.responseStatus} \u00b7 ` : ""}
                        {fmt(w.lastDelivery.at)}
                      </span>
                    </span>
                  ) : (
                    <span className="text-muted-fg">None yet</span>
                  )}
                </TableCell>
                <TableCell>
                  <ActiveSwitch siteId={siteId} hook={w} />
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  <Button variant="ghost" size="sm" onClick={() => setDeliveriesFor(w)}>
                    Deliveries
                  </Button>
                  <ConfirmDialog
                    trigger={
                      <Button variant="ghost" size="sm" aria-label={`Delete ${w.name}`}>
                        Delete
                      </Button>
                    }
                    title={`Delete "${w.name}"?`}
                    description="No more events are sent to this URL and its delivery log is removed."
                    confirmLabel="Delete webhook"
                    onConfirm={async () => {
                      const r = await deleteWebhookAction({ siteId, id: w.id });
                      if (r.ok) {
                        toast({ title: "Webhook deleted", tone: "success" });
                        router.refresh();
                      } else toast({ title: "Could not delete the webhook", description: r.message, tone: "danger" });
                    }}
                  />
                </TableCell>
              </TableRow>
            ))}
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
          <DialogContent title="Add webhook" description="Events are signed with a secret you receive after saving.">
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              {error ? <Alert tone="danger">{error}</Alert> : null}
              <Field label="Name">
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Rebuild static site" autoFocus />
              </Field>
              <Field
                label="Payload URL"
                hint={
                  allowInsecure ? "http:// and private addresses are allowed on this development server." : "Must use https:// and point to a public address."
                }
              >
                <Input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/hooks/nexus" required inputMode="url" />
              </Field>
              <fieldset className="grid gap-2">
                <legend className="mb-1 text-sm font-medium text-fg">Events</legend>
                {events.map((ev) => (
                  <div key={ev} className="flex items-start gap-3">
                    <Checkbox
                      id={`event-${ev}`}
                      checked={chosen.includes(ev)}
                      onCheckedChange={(v) => setChosen((cur) => (v === true ? [...new Set([...cur, ev])] : cur.filter((x) => x !== ev)))}
                    />
                    <Label htmlFor={`event-${ev}`} className="grid gap-0.5">
                      <span className="font-mono text-xs">{ev}</span>
                      <span className="font-normal text-muted-fg">{EVENT_HELP[ev] ?? ""}</span>
                    </Label>
                  </div>
                ))}
              </fieldset>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="secondary">Cancel</Button>
                </DialogClose>
                <Button type="submit" loading={pending}>
                  Add webhook
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>

      <SecretDialog title="Webhook signing secret" label="Webhook secret" secret={secret} onClose={() => setSecret(null)}>
        <p className="text-sm text-muted-fg">
          Each request carries <code className="font-mono text-xs">X-Nexus-Signature: t=&lt;unix time&gt;,v1=&lt;hex&gt;</code>, an HMAC-SHA256 of{" "}
          <code className="font-mono text-xs">{"${t}.${body}"}</code> with this secret. Reject old timestamps.
        </p>
      </SecretDialog>
      <DeliveriesDialog siteId={siteId} hook={deliveriesFor} onClose={() => setDeliveriesFor(null)} />
    </div>
  );
}
