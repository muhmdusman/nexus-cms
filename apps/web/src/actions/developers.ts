"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createApiKey, createWebhook, deleteWebhook, listDeliveries, revokeApiKey, setWebhookActive } from "@nexus-cms/content";
import { container } from "@/server/container";
import { allow } from "@/server/security";
import { requireUser } from "@/server/session";
import { toResult, type ActionResult } from "./result";

const uuid = z.uuid();
const ids = z.object({ siteId: uuid, id: uuid });
const invalid = (message = "Invalid request"): ActionResult<never> => ({ ok: false, code: "invalid_input", message });
const tooMany: ActionResult<never> = { ok: false, code: "rate_limited", message: "Too many changes. Wait a few minutes and try again." };
const path = (siteId: string) => `/dashboard/sites/${siteId}/developers`;

const keyInput = z.object({
  siteId: uuid,
  name: z.string().max(200),
  scopes: z.array(z.string().max(50)).max(20),
  expiresInDays: z.number().int().nullable().optional(),
});

/** Creates an API key; the plaintext token is returned once and never stored. */
export async function createApiKeyAction(input: z.input<typeof keyInput>): Promise<ActionResult<{ id: string; token: string }>> {
  const user = await requireUser();
  const parsed = keyInput.safeParse(input);
  if (!parsed.success) return invalid();
  if (!(await allow(`apikey:create:${user.id}`, 20, 3600))) return tooMany;
  const r = await createApiKey(container().db, user.id, {
    siteId: parsed.data.siteId,
    name: parsed.data.name,
    scopes: parsed.data.scopes,
    expiresInDays: parsed.data.expiresInDays ?? null,
  });
  if (r.ok) revalidatePath(path(parsed.data.siteId));
  return toResult(r);
}

export async function revokeApiKeyAction(input: { siteId: string; id: string }): Promise<ActionResult<{ revoked: true }>> {
  const user = await requireUser();
  const parsed = ids.safeParse(input);
  if (!parsed.success) return invalid();
  const r = await revokeApiKey(container().db, user.id, parsed.data);
  if (r.ok) revalidatePath(path(parsed.data.siteId));
  return toResult(r);
}

const hookInput = z.object({ siteId: uuid, name: z.string().max(200), url: z.string().max(2000), events: z.array(z.string().max(50)).max(20) });

/** Creates a webhook; the signing secret is returned once and stored encrypted. */
export async function createWebhookAction(input: z.input<typeof hookInput>): Promise<ActionResult<{ id: string; secret: string }>> {
  const user = await requireUser();
  const parsed = hookInput.safeParse(input);
  if (!parsed.success) return invalid();
  if (!(await allow(`webhook:create:${user.id}`, 20, 3600))) return tooMany;
  const c = container();
  const r = await createWebhook({ db: c.db, secrets: c.secrets, policy: c.webhookPolicy }, user.id, parsed.data);
  if (r.ok) revalidatePath(path(parsed.data.siteId));
  return toResult(r);
}

export async function setWebhookActiveAction(input: { siteId: string; id: string; active: boolean }): Promise<ActionResult<{ isActive: boolean }>> {
  const user = await requireUser();
  const parsed = ids.extend({ active: z.boolean() }).safeParse(input);
  if (!parsed.success) return invalid();
  const r = await setWebhookActive(container().db, user.id, parsed.data);
  if (r.ok) revalidatePath(path(parsed.data.siteId));
  return toResult(r);
}

export async function deleteWebhookAction(input: { siteId: string; id: string }): Promise<ActionResult<{ deleted: true }>> {
  const user = await requireUser();
  const parsed = ids.safeParse(input);
  if (!parsed.success) return invalid();
  const r = await deleteWebhook(container().db, user.id, parsed.data);
  if (r.ok) revalidatePath(path(parsed.data.siteId));
  return toResult(r);
}

export type Delivery = { id: string; event: string; status: string; attempts: number; responseStatus: number | null; error: string | null; createdAt: string };

/** The 50 most recent deliveries of one webhook (RLS limits them to webhooks the user can see). */
export async function listDeliveriesAction(input: { siteId: string; webhookId: string }): Promise<ActionResult<Delivery[]>> {
  const user = await requireUser();
  const parsed = z.object({ siteId: uuid, webhookId: uuid }).safeParse(input);
  if (!parsed.success) return invalid();
  return toResult(await listDeliveries(container().db, user.id, parsed.data));
}
