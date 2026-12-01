import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  createEntry,
  createOrgAndSite,
  liveUrl,
  mailAvailable,
  newPage,
  PASSWORD,
  publish,
  signUp,
  trackPageErrors,
  typeBody,
  uniqueId,
  waitForMail,
  waitUntilSaved,
} from "./helpers/app";

/**
 * Roles and the editorial workflow: a contributor writes and requests review, an editor requests changes and
 * publishes, a site role widens a contributor's rights on one site, scheduled publishing goes live through the
 * worker, and an earlier revision can be restored.
 */

test.skip(!mailAvailable, "needs the SMTP inbox (MAILPIT_API_URL)");

const unique = uniqueId();

async function invite(owner: Page, email: string, role: string): Promise<void> {
  await owner.getByLabel("Email address").fill(email);
  await owner.getByLabel("Role", { exact: true }).selectOption(role);
  await owner.getByRole("button", { name: "Send invitation" }).click();
  await expect(owner.getByText(`Invitation sent to ${email}`)).toBeVisible();
}

/** Opens the emailed invitation, creates the account and accepts. */
async function join(browser: Browser, email: string, orgName: string): Promise<Page> {
  const mail = await waitForMail(email, "invited to");
  const page = await newPage(browser);
  await page.goto(mail.link);
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/invite/accept**");
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await page.waitForURL("**/dashboard");
  await expect(page.getByRole("heading", { name: new RegExp(orgName) })).toBeVisible();
  return page;
}

async function openPublishing(page: Page, editorUrl: string): Promise<void> {
  await page.goto(editorUrl);
  await page.getByTestId("tab-publishing").click();
  await expect(page.getByTestId("publishing-panel")).toBeVisible();
}

test("contributors request review, editors review and publish, site roles, scheduling and revision history", async ({ browser }) => {
  test.setTimeout(480_000);
  const owner = await newPage(browser);
  const ownerErrors = trackPageErrors(owner);
  const orgName = `Newsroom ${unique}`;
  const contributorEmail = `contributor-${unique}@example.com`;
  const editorEmail = `editor-${unique}@example.com`;

  await signUp(owner, `owner-${unique}@example.com`);
  const site = await createOrgAndSite(owner, orgName, "Newsroom Site");

  await test.step("the owner invites a contributor and an editor", async () => {
    await owner.goto("/dashboard");
    await owner.getByRole("link", { name: "Members and invitations" }).click();
    await invite(owner, contributorEmail, "CONTRIBUTOR");
    await invite(owner, editorEmail, "EDITOR");
    await expect(owner.getByTestId("invitation-list")).toContainText(contributorEmail);
    await expect(owner.getByTestId("invitation-list")).toContainText(editorEmail);
  });

  const contributor = await join(browser, contributorEmail, orgName);
  const editor = await join(browser, editorEmail, orgName);
  const contributorErrors = trackPageErrors(contributor);
  const editorErrors = trackPageErrors(editor);
  const postTitle = `Contributor story ${unique}`;
  let postEditor = "";

  await test.step("the contributor writes a post but cannot publish it", async () => {
    postEditor = await createEntry(contributor, site.siteId, "post", postTitle);
    await typeBody(contributor, "A first draft from the contributor.");
    await waitUntilSaved(contributor);
    await expect(contributor.getByTestId("publish-button")).toBeDisabled();
    await contributor.getByTestId("tab-publishing").click();
    await expect(contributor.getByTestId("publishing-panel")).toContainText("Your role cannot publish this entry");
    await expect(contributor.getByTestId("publishing-panel").getByRole("button", { name: "Publish now" })).toHaveCount(0);
    await expect(contributor.getByTestId("schedule-publish-at")).toHaveCount(0);
  });

  await test.step("the contributor requests a review", async () => {
    await contributor.getByLabel("Note for the reviewer").fill("Please check the intro.");
    await contributor.getByRole("button", { name: "Request review" }).click();
    await expect(contributor.getByTestId("editor-notice")).toHaveText("Review requested.");
    await expect(contributor.getByTestId("entry-status").first()).toContainText("In review");
    await expect(contributor.getByTestId("publishing-panel")).toContainText("Waiting for a reviewer.");
  });

  await test.step("the editor sees it awaiting review and requests changes", async () => {
    await editor.goto("/dashboard");
    const awaiting = editor.getByTestId("awaiting-review");
    await expect(awaiting).toContainText(postTitle);
    await awaiting.getByRole("link", { name: postTitle }).click();
    await editor.waitForURL(postEditor);
    await editor.getByTestId("tab-publishing").click();
    await expect(editor.getByTestId("publishing-panel")).toContainText("Please check the intro.");
    await editor.getByLabel("What should change?").fill("Add a source for the second claim.");
    await editor.getByRole("button", { name: "Request changes" }).click();
    await expect(editor.getByTestId("editor-notice")).toHaveText("Changes requested. The author sees your note.");
    await editor.goto("/dashboard");
    await expect(editor.getByText("Nothing is waiting for review.")).toBeVisible();
  });

  await test.step("the contributor sees the note", async () => {
    await openPublishing(contributor, postEditor);
    await expect(contributor.getByTestId("entry-status").first()).toContainText("Changes requested");
    await expect(contributor.getByTestId("publishing-panel").getByRole("status").filter({ hasText: "Requested changes" })).toContainText(
      "Add a source for the second claim.",
    );
    await typeBody(contributor, " Source: the town archive.");
    await waitUntilSaved(contributor);
    await contributor.getByRole("button", { name: "Request review" }).click();
    await expect(contributor.getByTestId("editor-notice")).toHaveText("Review requested.");
  });

  let postUrl = "";
  await test.step("the editor publishes", async () => {
    await editor.goto(postEditor);
    await expect(editor.getByTestId("editor-body")).toContainText("the town archive");
    await publish(editor);
    postUrl = await liveUrl(editor);
    const anon = await newPage(browser);
    expect((await anon.goto(postUrl))?.status()).toBe(200);
    await expect(anon.getByTestId("article-body")).toContainText("the town archive");
    await anon.context().close();
  });

  await test.step("a site role lets the contributor publish on this site", async () => {
    // Without the site role, the contributor's own new post cannot be published.
    const second = await createEntry(contributor, site.siteId, "post", `Contributor solo ${unique}`);
    await waitUntilSaved(contributor);
    await expect(contributor.getByTestId("publish-button")).toBeDisabled();

    await owner.goto(`/dashboard/sites/${site.siteId}/members`);
    const row = owner.locator(`[data-email="${contributorEmail}"]`);
    await row.getByLabel(`Site role for ${contributorEmail}`).selectOption("EDITOR");
    await expect(owner.getByText(`${contributorEmail}: editor on this site`, { exact: true })).toBeVisible();
    await owner.reload();
    await expect(owner.locator(`[data-email="${contributorEmail}"]`).getByLabel(`Site role for ${contributorEmail}`)).toHaveValue("EDITOR");

    await contributor.goto(second);
    await expect(contributor.getByTestId("publish-button")).toBeEnabled();
    await publish(contributor);
    const anon = await newPage(browser);
    expect((await anon.goto(await liveUrl(contributor)))?.status()).toBe(200);
    await anon.context().close();
  });

  await test.step("scheduled publishing goes live through the worker", async () => {
    const title = `Scheduled news ${unique}`;
    const url = await createEntry(editor, site.siteId, "post", title);
    await typeBody(editor, "This goes live by itself.");
    await waitUntilSaved(editor);
    const publicUrl = (await editor.getByTestId("slug-path").textContent()) ?? "";
    expect(publicUrl).toMatch(/^https?:\/\/.+\/scheduled-news-/);
    await openPublishing(editor, url);
    const input = editor.getByTestId("schedule-publish-at");
    // The picker refuses times closer than its `min` (two minutes ahead, rounded up to the minute): use the earliest.
    await expect(input).toHaveAttribute("min", /T\d\d:\d\d$/);
    const at = (await input.getAttribute("min")) ?? "";
    await input.fill(at);
    await editor.getByRole("button", { name: "Schedule publish" }).click();
    await expect(editor.getByTestId("editor-notice")).toHaveText("Publishing scheduled.");
    await expect(editor.getByTestId("scheduled-publish")).toBeVisible();
    await expect(editor.getByTestId("entry-status").first()).toHaveAttribute("data-status", "scheduled");
    const runAt = await editor.evaluate((v) => new Date(v).getTime(), at);

    const anon = await newPage(browser);
    expect((await anon.request.get(publicUrl)).status()).toBe(404);
    await editor.goto("/dashboard");
    await expect(editor.getByTestId("scheduled-items")).toContainText(title);

    const deadline = runAt - Date.now() + 120_000;
    await expect.poll(async () => (await anon.request.get(publicUrl)).status(), { timeout: deadline, intervals: [5_000] }).toBe(200);
    expect(Date.now()).toBeGreaterThanOrEqual(runAt - 1_000);
    await anon.goto(publicUrl);
    await expect(anon.getByTestId("article-title")).toHaveText(title);
    await anon.context().close();
  });

  await test.step("restoring an earlier revision brings the old title back", async () => {
    await editor.goto(postEditor);
    await editor.getByTestId("title-input").fill(`${postTitle} (rewritten)`);
    await waitUntilSaved(editor);
    await editor.reload();
    await expect(editor.getByTestId("title-input")).toHaveValue(`${postTitle} (rewritten)`);

    await editor.getByTestId("tab-publishing").click();
    await editor.getByTestId("history-link").click();
    await editor.waitForURL("**/history**");
    const revisions = editor.getByTestId("revision-list").getByRole("link");
    await expect(revisions.first()).toBeVisible();
    const count = await revisions.count();
    let found = false;
    for (let i = 0; i < count && !found; i++) {
      await revisions.nth(i).click();
      await expect(revisions.nth(i)).toHaveAttribute("aria-current", "true");
      const view = editor.getByTestId("revision-view");
      found = (await view.textContent())?.includes(postTitle) === true && !(await view.textContent())?.includes("(rewritten)");
    }
    expect(found, "a revision with the original title").toBe(true);
    await editor.getByTestId("restore-revision").click();
    await editor.getByRole("alertdialog").getByRole("button", { name: "Restore" }).click();
    await editor.waitForURL(postEditor);
    await expect(editor.getByTestId("title-input")).toHaveValue(postTitle);
    await editor.reload();
    await expect(editor.getByTestId("title-input")).toHaveValue(postTitle);
  });

  for (const [who, errors] of [
    ["owner", ownerErrors],
    ["contributor", contributorErrors],
    ["editor", editorErrors],
  ] as const) {
    expect(errors, `uncaught page errors (${who}): ${errors.join("; ")}`).toEqual([]);
  }
});
