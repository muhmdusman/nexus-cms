import { spawn } from "node:child_process";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createClient, isNexusApiError, isRedirect, verifyWebhookSignature, type WebhookPayload } from "@nexus-cms/sdk";
import { createOrgAndSite, signUp, trackPageErrors, uniqueId } from "./helpers/app";

/** API keys and webhooks from the Developers page, used through @nexus-cms/sdk against the running app. */

const unique = uniqueId();
const baseUrl = process.env.NEXUS_APP_URL ?? "http://localhost:3000";
const exampleDir = resolve(__dirname, "../../../examples/sdk-node");

/** Creates an API key with `scopes` in the Developers page and returns the secret shown once. */
async function createKey(page: Page, siteId: string, name: string, scopes: string[]): Promise<string> {
  await page.goto(`/dashboard/sites/${siteId}/developers`);
  await page.getByTestId("create-api-key").click();
  const dialog = page.getByRole("dialog", { name: "Create API key" });
  await dialog.getByLabel("Name").fill(name);
  for (const sc of ["content:read", "content:write", "content:publish", "media:read"]) {
    const box = dialog.getByRole("checkbox", { name: new RegExp(`^${sc}`) });
    if ((await box.isChecked()) !== scopes.includes(sc)) await box.click();
    await expect(box).toBeChecked({ checked: scopes.includes(sc) });
  }
  await dialog.getByRole("button", { name: "Create key" }).click();
  const secretDialog = page.getByRole("dialog", { name: "Your new API key" });
  const secret = await secretDialog.getByTestId("secret-value").inputValue();
  expect(secret).toMatch(/^nxk_/);
  await secretDialog.getByRole("button", { name: "I have copied it" }).click();
  await expect(secretDialog).toHaveCount(0);
  await expect(page.getByTestId("api-key-list")).toContainText(name);
  return secret;
}

async function apiError(p: Promise<unknown>): Promise<{ status: number; code: string }> {
  try {
    await p;
  } catch (e) {
    if (isNexusApiError(e)) return { status: e.status, code: e.code };
    throw e;
  }
  throw new Error("expected the call to fail");
}

interface Delivery {
  headers: IncomingHttpHeaders;
  body: Buffer;
}

test("API keys, the SDK, the public API and signed webhooks", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await signUp(page, `api-${unique}@example.com`);
  const site = await createOrgAndSite(page, `API Org ${unique}`, "API Site");

  const deliveries: Delivery[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      deliveries.push({ headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const hookUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hooks/nexus`;

  try {
    let webhookSecret: string | null = null;
    await test.step("add a webhook to a local server", async () => {
      await page.goto(`/dashboard/sites/${site.siteId}/developers`);
      await page.getByTestId("create-webhook").click();
      const dialog = page.getByRole("dialog", { name: "Add webhook" });
      if (!(await dialog.getByText("http:// and private addresses are allowed on this development server.").isVisible())) {
        test
          .info()
          .annotations.push({ type: "skip", description: "WEBHOOK_ALLOW_INSECURE is not true on the server: the local webhook delivery part was skipped" });
        await dialog.getByRole("button", { name: "Cancel" }).click();
        return;
      }
      await dialog.getByLabel("Name").fill("Local receiver");
      await dialog.getByLabel("Payload URL").fill(hookUrl);
      await expect(dialog.getByRole("checkbox", { name: /^entry\.published/ })).toBeChecked();
      await dialog.getByRole("button", { name: "Add webhook" }).click();
      const secretDialog = page.getByRole("dialog", { name: "Webhook signing secret" });
      webhookSecret = await secretDialog.getByTestId("secret-value").inputValue();
      expect(webhookSecret.length).toBeGreaterThan(20);
      await secretDialog.getByRole("button", { name: "I have copied it" }).click();
      await expect(page.getByTestId("webhook-list")).toContainText(hookUrl);
    });

    const fullKey = await createKey(page, site.siteId, "Full access", ["content:read", "content:write", "content:publish"]);
    const writeKey = await createKey(page, site.siteId, "Write only", ["content:read", "content:write"]);
    const nexus = createClient({ baseUrl, apiKey: fullKey });
    const publicSite = createClient({ baseUrl }).site(site.orgSlug, site.siteSlug);

    let entryId = "";
    let path = "";
    await test.step("SDK: list types, create, update, publish", async () => {
      const types = await nexus.manage.types.list();
      expect(types.map((t) => t.key)).toEqual(expect.arrayContaining(["post", "page", "category", "tag"]));
      const draft = await nexus.manage.entries.create({ typeKey: "post", title: `From the SDK ${unique}` });
      expect(draft.status).toBe("draft");
      entryId = draft.id;
      const updated = await nexus.manage.entries.update(draft.id, {
        summary: "Written by the e2e test",
        document: { version: 1, type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `Body text ${unique}` }] }] },
        baseUpdatedAt: draft.updatedAt,
      });
      expect(updated.summary).toBe("Written by the e2e test");
      // A stale baseUpdatedAt is a conflict.
      expect(await apiError(nexus.manage.entries.update(draft.id, { summary: "stale", baseUpdatedAt: draft.updatedAt }))).toMatchObject({
        status: 409,
        code: "conflict",
      });
      // Not public yet.
      expect((await apiError(publicSite.entries.get(updated.path))).status).toBe(404);
      const pub = await nexus.manage.entries.publish(draft.id);
      path = pub.path;
      expect(path).toBe(`/from-the-sdk-${unique}`);
    });

    await test.step("public delivery API returns the entry with HTML and CORS headers", async () => {
      const r = await publicSite.entries.get(path);
      if (isRedirect(r)) throw new Error(`unexpected redirect to ${r.redirect.destination}`);
      expect(r.entry.title).toBe(`From the SDK ${unique}`);
      expect(r.entry.html).toContain(`Body text ${unique}`);
      const list = await publicSite.entries.list({ type: "post" });
      expect(list.items.map((i) => i.title)).toContain(`From the SDK ${unique}`);

      const raw = await page.request.get(`/api/v1/sites/${site.orgSlug}/${site.siteSlug}/entries${path}`, { headers: { Origin: "https://elsewhere.example" } });
      expect(raw.status()).toBe(200);
      expect(raw.headers()["access-control-allow-origin"]).toBe("*");
      const preflight = await page.request.fetch(`/api/v1/sites/${site.orgSlug}/${site.siteSlug}/entries${path}`, {
        method: "OPTIONS",
        headers: { Origin: "https://elsewhere.example", "Access-Control-Request-Method": "GET" },
      });
      expect(preflight.status()).toBeLessThan(300);
      expect(preflight.headers()["access-control-allow-origin"]).toBe("*");
    });

    // Assigned inside the step callback above, which TypeScript's narrowing does not follow.
    const secret = webhookSecret as string | null;
    if (secret) {
      await test.step("the publish event is delivered, signed", async () => {
        await expect.poll(() => deliveries.length, { timeout: 90_000, message: "no webhook delivery arrived" }).toBeGreaterThan(0);
        const d = deliveries.find((x) => (JSON.parse(x.body.toString("utf8")) as WebhookPayload).event === "entry.published");
        expect(d, "an entry.published delivery").toBeDefined();
        const header = d!.headers["x-nexus-signature"] as string;
        expect(header).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
        expect(verifyWebhookSignature(secret, header, d!.body)).toBe(true);
        expect(verifyWebhookSignature("wrong-secret", header, d!.body)).toBe(false);
        expect(verifyWebhookSignature(secret, header, Buffer.concat([d!.body, Buffer.from(" ")]))).toBe(false);
        const payload = JSON.parse(d!.body.toString("utf8")) as WebhookPayload<{ id?: string; entryId?: string; path?: string }>;
        expect(payload.siteId).toBe(site.siteId);
        expect(JSON.stringify(payload.data)).toContain(entryId);
      });
    }

    await test.step("a key without content:publish cannot publish", async () => {
      const limited = createClient({ baseUrl, apiKey: writeKey });
      const draft = await limited.manage.entries.create({ typeKey: "post", title: `Limited ${unique}` });
      expect(await apiError(limited.manage.entries.publish(draft.id))).toMatchObject({ status: 403, code: "insufficient_scope" });
      await limited.manage.entries.delete(draft.id);
    });

    await test.step("unpublish and delete through the SDK", async () => {
      const e = await nexus.manage.entries.unpublish(entryId);
      expect(e.status).not.toBe("published");
      expect((await apiError(publicSite.entries.get(path))).status).toBe(404);
      expect(await nexus.manage.entries.delete(entryId)).toEqual({ deleted: true, id: entryId });
      expect((await apiError(nexus.manage.entries.get(entryId))).status).toBe(404);
    });

    await test.step("the Node example runs end to end", async () => {
      const result = await new Promise<{ code: number | null; output: string }>((resolve, reject) => {
        const child = spawn(process.execPath, ["src/main.ts"], { cwd: exampleDir, env: { ...process.env, NEXUS_URL: baseUrl, NEXUS_API_KEY: fullKey } });
        let output = "";
        child.stdout.on("data", (c: Buffer) => (output += c.toString()));
        child.stderr.on("data", (c: Buffer) => (output += c.toString()));
        child.on("error", reject);
        child.on("close", (code) => resolve({ code, output }));
      });
      expect(result.code, result.output).toBe(0);
      expect(result.output).toContain("Publishing it");
    });

    await test.step("a revoked key is refused", async () => {
      await page.goto(`/dashboard/sites/${site.siteId}/developers`);
      await page.getByRole("button", { name: "Revoke Write only" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Revoke key" }).click();
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expect.poll(async () => (await apiError(createClient({ baseUrl, apiKey: writeKey }).manage.types.list())).status).toBe(401);
      // The other key still works.
      expect((await nexus.manage.types.list()).length).toBeGreaterThan(0);
    });

    await test.step("OpenAPI description", async () => {
      const r = await page.request.get("/api/v1/openapi.json");
      expect(r.status()).toBe(200);
      const doc = (await r.json()) as { openapi: string; paths: Record<string, unknown> };
      expect(doc.openapi).toMatch(/^3\./);
      expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining([expect.stringContaining("/manage/entries")]));
      expect(Object.keys(doc.paths).length).toBeGreaterThan(5);
    });
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }

  expect(pageErrors, `uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
});
