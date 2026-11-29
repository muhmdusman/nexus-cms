import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EmailAddressError, SmtpEmailSender } from "../src/index.ts";

// Needs an SMTP catcher with an HTTP API. CI and `docker compose --profile mail up -d mailpit` provide Mailpit:
// SMTP on 1025, API on 8025.
const smtp = process.env.SMTP_TEST_URL;
const api = process.env.MAILPIT_API_URL;

if (!smtp || !api) {
  if (process.env.NEXUS_REQUIRE_SMTP === "1") throw new Error("SMTP_TEST_URL and MAILPIT_API_URL are required (NEXUS_REQUIRE_SMTP=1)");
  describe("smtp adapter", () => it("skipped: set SMTP_TEST_URL and MAILPIT_API_URL to run", { skip: true }, () => {}));
} else {
  interface Summary {
    ID: string;
    Subject: string;
    From: { Address: string; Name: string };
    To: Array<{ Address: string }>;
    Bcc: Array<{ Address: string }> | null;
  }
  const messages = async (): Promise<Summary[]> => ((await (await fetch(`${api}/api/v1/messages`)).json()) as { messages: Summary[] }).messages;
  const text = async (id: string): Promise<string> => ((await (await fetch(`${api}/api/v1/message/${id}`)).json()) as { Text: string }).Text;
  const waitFor = async (to: string): Promise<Summary> => {
    for (let i = 0; i < 40; i++) {
      const m = (await messages()).find((x) => x.To.some((t) => t.Address === to));
      if (m) return m;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`no message for ${to}`);
  };
  const unique = () => `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.com`;

  describe("SmtpEmailSender against Mailpit", () => {
    const sender = new SmtpEmailSender({ url: smtp, from: "NEXUS CMS <no-reply@example.com>" });

    it("verifies the connection", async () => {
      await sender.verify();
    });

    it("delivers subject, sender, recipient and body", async () => {
      const to = unique();
      await sender.send({ to, subject: "Verify your email", text: "Confirm: http://localhost:3000/auth/verify-email?token=abc" });
      const m = await waitFor(to);
      assert.equal(m.Subject, "Verify your email");
      assert.equal(m.From.Address, "no-reply@example.com");
      assert.equal(m.From.Name, "NEXUS CMS");
      assert.match(await text(m.ID), /verify-email\?token=abc/);
    });

    it("cannot be used to inject headers or extra recipients", async () => {
      const to = unique();
      const evil = unique();
      await sender.send({ to, subject: `Hello\r\nBcc: ${evil}`, text: "body" });
      const m = await waitFor(to);
      assert.equal((m.Bcc ?? []).length, 0);
      assert.ok(!m.Subject.includes("\n"));
      for (const bad of [`a@example.com, ${evil}`, `a@example.com\r\nBcc: ${evil}`, "no-at-sign", "<a@example.com>", ""]) {
        await assert.rejects(sender.send({ to: bad, subject: "x", text: "y" }), EmailAddressError, JSON.stringify(bad));
      }
      await new Promise((r) => setTimeout(r, 500));
      assert.ok(!(await messages()).some((x) => x.To.some((t) => t.Address === evil)), "nothing was delivered to the injected address");
    });

    it("fails loudly when the server is unreachable", async () => {
      const dead = new SmtpEmailSender({ url: "smtp://127.0.0.1:1", from: "a@example.com" });
      await assert.rejects(dead.send({ to: "a@example.com", subject: "x", text: "y" }));
    });
  });
}
