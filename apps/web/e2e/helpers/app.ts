import { expect, type Browser, type Page } from "@playwright/test";

/** Shared UI steps for the specs. Every spec still creates its own users, organization and site. */

export const PASSWORD = "correct horse battery staple";

export const uniqueId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function newPage(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

/** Collects uncaught page errors; assert `errors` is empty at the end of the test. */
export function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

export async function signUp(page: Page, email: string): Promise<void> {
  await page.goto("/sign-up");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/dashboard");
}

export interface SiteInfo {
  siteId: string;
  /** e.g. /s/acme/blog */
  publicPath: string;
  orgSlug: string;
  siteSlug: string;
  dashboardUrl: string;
}

/** On the empty dashboard: creates an organization and a website through the UI and returns the site's ids. */
export async function createOrgAndSite(page: Page, orgName: string, siteName: string): Promise<SiteInfo> {
  await page.getByLabel("Organization name").fill(orgName);
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByRole("heading", { name: "Your websites" })).toBeVisible();
  await page.getByLabel("New website").fill(siteName);
  await page.getByRole("button", { name: "Create website" }).click();
  await page.waitForURL("**/dashboard/sites/*");
  await expect(page.getByRole("heading", { name: siteName })).toBeVisible();
  const siteId = /\/dashboard\/sites\/([0-9a-f-]+)/.exec(page.url())?.[1] ?? "";
  const publicPath = (await page.getByTestId("site-public-link").getAttribute("href")) ?? "";
  const [, orgSlug = "", siteSlug = ""] = /^\/s\/([^/]+)\/([^/]+)$/.exec(publicPath) ?? [];
  expect(siteId).not.toBe("");
  expect(orgSlug).not.toBe("");
  return { siteId, publicPath, orgSlug, siteSlug, dashboardUrl: page.url() };
}

/** Creates an entry of `typeKey` through the content list "New …" dialog and waits for the editor. Returns the editor URL. */
export async function createEntry(page: Page, siteId: string, typeKey: string, title: string): Promise<string> {
  await page.goto(`/dashboard/sites/${siteId}/content?type=${typeKey}`);
  await page.getByTestId(`new-entry-${typeKey}`).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("button", { name: /^Create / }).click();
  await page.waitForURL("**/dashboard/entries/*");
  await expect(page.getByTestId("title-input")).toHaveValue(title);
  return page.url();
}

/** Waits until autosave has stored everything; fails with the message the user would see. */
export async function waitUntilSaved(page: Page): Promise<void> {
  const state = page.getByTestId("save-state");
  await expect
    .poll(
      async () => {
        const s = await state.getAttribute("data-state");
        if (s === "error" || s === "conflict") throw new Error(`autosave failed (${s}): ${await page.getByTestId("save-error").textContent()}`);
        return s;
      },
      { timeout: 25_000 },
    )
    .toBe("saved");
}

/** Types into the editor body (at the end). */
export async function typeBody(page: Page, text: string): Promise<void> {
  const body = page.getByTestId("editor-body");
  await body.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(text);
}

export async function publish(page: Page): Promise<void> {
  await page.getByTestId("publish-button").click();
  await expect(page.getByTestId("editor-notice")).toHaveText("Published. The public page is live.", { timeout: 30_000 });
}

export async function liveUrl(page: Page): Promise<string> {
  const href = (await page.getByTestId("live-link").getAttribute("href")) ?? "";
  expect(href).toMatch(/^https?:\/\//);
  return href;
}

/** Reads the newest email to `to` with `subjectPart` from Mailpit and returns all links in it. */
export { waitForMail, mailAvailable } from "./mail";
