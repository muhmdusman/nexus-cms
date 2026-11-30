import { expect, test, type Browser, type Page } from "@playwright/test";
import { mailAvailable, waitForMail } from "./helpers/mail";

test.skip(!mailAvailable, "needs the SMTP inbox (MAILPIT_API_URL)");

const PASSWORD = "correct horse battery staple";
const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function newPage(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

test("invite a colleague by email, they join through the emailed link, roles change, and removal ends access", async ({ browser }) => {
  const owner = await newPage(browser);
  const ownerEmail = `owner-${unique}@example.com`;
  const inviteeEmail = `invitee-${unique}@example.com`;
  const orgName = `Team ${unique}`;

  await test.step("owner creates an organization", async () => {
    await owner.goto("/sign-up");
    await owner.getByLabel("Email").fill(ownerEmail);
    await owner.getByLabel("Password").fill(PASSWORD);
    await owner.getByRole("button", { name: "Create account" }).click();
    await owner.waitForURL("**/dashboard");
    await owner.getByLabel("Organization name").fill(orgName);
    await owner.getByRole("button", { name: "Create organization" }).click();
    await owner.getByRole("link", { name: "Members and invitations" }).click();
    await expect(owner.getByRole("heading", { name: `Members of ${orgName}` })).toBeVisible();
  });

  await test.step("owner sends an invitation", async () => {
    await owner.getByLabel("Email address").fill(inviteeEmail);
    await owner.getByLabel("Role", { exact: true }).selectOption("AUTHOR");
    await owner.getByRole("button", { name: "Send invitation" }).click();
    await expect(owner.getByText(`Invitation sent to ${inviteeEmail}`)).toBeVisible();
    await expect(owner.getByTestId("invitation-list")).toContainText(inviteeEmail);
  });

  const mail = await waitForMail(inviteeEmail, "invited to");
  expect(mail.text).toContain(orgName);

  const invitee = await newPage(browser);
  await test.step("the invitee opens the link, creates an account, and the invitation is still there", async () => {
    await invitee.goto(mail.link);
    await expect(invitee.getByRole("heading", { name: "You have been invited" })).toBeVisible();
    await invitee.getByRole("link", { name: "Create an account" }).click();
    await invitee.getByLabel("Email").fill(inviteeEmail);
    await invitee.getByLabel("Password").fill(PASSWORD);
    await invitee.getByRole("button", { name: "Create account" }).click();
    await invitee.waitForURL("**/invite/accept**");
    await expect(invitee.getByRole("heading", { name: "Join the organization" })).toBeVisible();
    await invitee.getByRole("button", { name: "Accept invitation" }).click();
    await invitee.waitForURL("**/dashboard");
    await expect(invitee.getByRole("heading", { name: new RegExp(orgName) })).toBeVisible();
  });

  await test.step("the invitee is a member without management rights", async () => {
    await invitee.getByRole("link", { name: "Members and invitations" }).click();
    await expect(invitee.getByTestId("member-list")).toContainText(ownerEmail);
    await expect(invitee.getByTestId("member-list")).toContainText(inviteeEmail);
    await expect(invitee.getByRole("button", { name: "Send invitation" })).toHaveCount(0);
    await expect(invitee.getByRole("button", { name: "Remove" })).toHaveCount(0);
  });

  await test.step("the owner sees the new member, changes the role, and cannot remove themselves as the only admin", async () => {
    await owner.reload();
    const row = owner.locator(`[data-email="${inviteeEmail}"]`);
    await expect(row).toBeVisible();
    await expect(row.getByLabel(`Role for ${inviteeEmail}`)).toHaveValue("AUTHOR");
    await row.getByLabel(`Role for ${inviteeEmail}`).selectOption("EDITOR");
    await row.getByRole("button", { name: "Save" }).click();
    await owner.reload();
    await expect(owner.locator(`[data-email="${inviteeEmail}"]`).getByLabel(`Role for ${inviteeEmail}`)).toHaveValue("EDITOR");
    await expect(owner.getByTestId("invitation-list")).toHaveCount(0);

    await owner
      .locator(`[data-email="${ownerEmail}"]`)
      .getByRole("button", { name: `Remove ${ownerEmail}` })
      .click();
    await owner.reload();
    await expect(owner.locator(`[data-email="${ownerEmail}"]`)).toBeVisible(); // still a member: the last admin is protected
  });

  await test.step("the emailed link cannot be used again", async () => {
    const other = await newPage(browser);
    const otherEmail = `other-${unique}@example.com`;
    await other.goto("/sign-up");
    await other.getByLabel("Email").fill(otherEmail);
    await other.getByLabel("Password").fill(PASSWORD);
    await other.getByRole("button", { name: "Create account" }).click();
    await other.waitForURL("**/dashboard");
    await other.goto(mail.link);
    await other.getByRole("button", { name: "Accept invitation" }).click();
    await expect(other.locator("form [role=alert]")).toContainText(/invalid, expired|different email/i);
    await other.context().close();
  });

  await test.step("removing a member ends their access immediately", async () => {
    await owner
      .locator(`[data-email="${inviteeEmail}"]`)
      .getByRole("button", { name: `Remove ${inviteeEmail}` })
      .click();
    await owner.reload();
    await expect(owner.locator(`[data-email="${inviteeEmail}"]`)).toHaveCount(0);
    await invitee.goto("/dashboard");
    await expect(invitee.getByRole("heading", { name: "Welcome to NEXUS CMS" })).toBeVisible();
    const r = await invitee.goto(owner.url());
    expect(r?.status()).toBe(404);
  });
});
