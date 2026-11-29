import { expect, test } from "@playwright/test";
import { mailAvailable, waitForMail } from "./helpers/mail";

test.skip(!mailAvailable, "needs the SMTP inbox (MAILPIT_API_URL)");

const OLD = "correct horse battery staple";
const NEW = "a completely different passphrase";

test("password reset through an emailed link, single use, ends old sessions", async ({ browser }) => {
  const email = `reset-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.com`;
  const first = await (await browser.newContext()).newPage();
  await first.goto("/sign-up");
  await first.getByLabel("Email").fill(email);
  await first.getByLabel("Password").fill(OLD);
  await first.getByRole("button", { name: "Create account" }).click();
  await first.waitForURL("**/dashboard");

  const second = await (await browser.newContext()).newPage();
  await second.goto("/forgot-password");
  await second.getByLabel("Email").fill(email);
  await second.getByRole("button", { name: "Send reset link" }).click();
  await expect(second.getByText("If an account exists for that address")).toBeVisible();

  const mail = await waitForMail(email, "Reset your password");
  await second.goto(mail.link);
  await second.getByLabel("New password").fill(NEW);
  await second.getByRole("button", { name: "Change password" }).click();
  await second.waitForURL("**/sign-in?reset=1");
  await expect(second.getByText("Password changed")).toBeVisible();

  // The link is single use.
  await second.goto(mail.link);
  await second.getByLabel("New password").fill("yet another passphrase here");
  await second.getByRole("button", { name: "Change password" }).click();
  await expect(second.locator("form [role=alert]")).toContainText(/invalid or has expired/);

  // Old sessions ended, old password refused, new password works.
  await first.goto("/dashboard");
  await expect(first).toHaveURL(/\/sign-in/);
  await second.goto("/sign-in");
  await second.getByLabel("Email").fill(email);
  await second.getByLabel("Password").fill(OLD);
  await second.getByRole("button", { name: "Sign in" }).click();
  await expect(second.locator("form [role=alert]")).toContainText("Invalid email or password");
  await second.getByLabel("Password").fill(NEW);
  await second.getByRole("button", { name: "Sign in" }).click();
  await second.waitForURL("**/dashboard");
});
