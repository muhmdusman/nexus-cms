import { expect, test, type Browser, type Page } from "@playwright/test";
import { createEntry, createOrgAndSite, liveUrl, newPage, PASSWORD, publish, signUp, trackPageErrors, typeBody, uniqueId, waitUntilSaved } from "./helpers/app";

/** The profile page (display name, password, sessions) and the Content-Security-Policy on the main kinds of pages. */

const unique = uniqueId();
const NEW_PASSWORD = "a brand new profile passphrase";

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function expectSignedOut(page: Page): Promise<void> {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in/);
}

test("profile: display name, password change and sessions", async ({ browser }) => {
  const email = `profile-${unique}@example.com`;
  const page = await newPage(browser);
  const pageErrors = trackPageErrors(page);
  await signUp(page, email);
  // A second browser signed in to the same account.
  const other = await newPage(browser);
  await signIn(other, email, PASSWORD);
  await other.waitForURL("**/dashboard");

  await test.step("change the display name", async () => {
    await page.goto("/dashboard/profile");
    await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
    await page.getByTestId("display-name").fill(`Profile Person ${unique}`);
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Profile saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("display-name")).toHaveValue(`Profile Person ${unique}`);
  });

  await test.step("the session list shows both browsers", async () => {
    const list = page.getByTestId("session-list");
    await expect(list.getByRole("columnheader", { name: "Last active" })).toBeVisible();
    expect(await list.locator("tbody tr").count()).toBeGreaterThanOrEqual(2);
    await expect(list.locator("tbody tr[data-current]")).toHaveCount(1);
    await expect(list.locator("tbody tr[data-current]")).toContainText("This device");
  });

  await test.step("change the password: other sessions end, this one stays", async () => {
    const form = page.getByTestId("change-password-form");
    await form.getByLabel("Current password").fill("not the current password");
    await form.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await form.getByLabel("Confirm new password").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(form.getByText("The current password is not correct")).toBeVisible();

    await form.getByLabel("Current password").fill(PASSWORD);
    await form.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await form.getByLabel("Confirm new password").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(form.getByText("Password changed. Other devices have been signed out.")).toBeVisible();

    await expectSignedOut(other);
    await page.goto("/dashboard/profile");
    await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
    await expect(page.getByTestId("session-list").locator("tbody tr")).toHaveCount(1);
  });

  const third = await newPage(browser);
  await test.step("the old password is refused, the new one works", async () => {
    await signIn(third, email, PASSWORD);
    await expect(third.locator("form [role=alert]")).toContainText("Invalid email or password");
    await third.getByLabel("Password").fill(NEW_PASSWORD);
    await third.getByRole("button", { name: "Sign in", exact: true }).click();
    await third.waitForURL("**/dashboard");
  });

  await test.step("sign out other sessions", async () => {
    await page.reload();
    const list = page.getByTestId("session-list");
    await expect(list.locator("tbody tr")).toHaveCount(2);
    await page.getByRole("button", { name: "Sign out other sessions" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sign out others" }).click();
    await expect(page.getByText("Other sessions signed out").first()).toBeVisible();
    await expect(list.locator("tbody tr")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Sign out other sessions" })).toBeDisabled();
    await expectSignedOut(third);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard$/);
  });
  expect(pageErrors).toEqual([]);
});

/** Records CSP violations (console messages and securitypolicyviolation events) on a fresh page. */
async function cspPage(browser: Browser): Promise<{ page: Page; consoleViolations: string[]; pageErrors: string[] }> {
  const page = await newPage(browser);
  const consoleViolations: string[] = [];
  page.on("console", (m) => {
    if (m.text().includes("Content Security Policy")) consoleViolations.push(m.text());
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`));
  });
  return { page, consoleViolations, pageErrors: trackPageErrors(page) };
}

/** Loads `url` and checks the policy header, the security headers, the nonces of inline scripts and that nothing was blocked. */
async function checkCsp(page: Page, consoleViolations: string[], url: string): Promise<void> {
  const response = await page.goto(url);
  expect(response?.ok(), `${url} loads`).toBe(true);
  const headers = response!.headers();
  const csp = headers["content-security-policy"] ?? "";
  const scriptSrc =
    csp
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith("script-src ")) ?? "";
  const nonce = /'nonce-([^']+)'/.exec(scriptSrc)?.[1] ?? "";
  expect(nonce, `${url}: script-src has a nonce (${csp})`).not.toBe("");
  expect(csp).not.toContain("'unsafe-eval'");
  expect(scriptSrc).not.toContain("'unsafe-inline'");
  expect(csp).toContain("object-src 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBeTruthy();
  expect(headers["x-frame-options"] === "DENY" || csp.includes("frame-ancestors 'none'")).toBe(true);

  await page.waitForLoadState("networkidle");
  // Every inline script that the browser executes carries this response's nonce (read from the property: browsers hide the attribute).
  const inline = await page.evaluate(() =>
    Array.from(document.querySelectorAll("script:not([src])"))
      .filter((s) => (s.getAttribute("type") ?? "") !== "application/ld+json")
      .map((s) => ({ nonce: (s as HTMLScriptElement).nonce, text: (s.textContent ?? "").slice(0, 80) })),
  );
  expect(inline.length, `${url} has inline scripts to check`).toBeGreaterThan(0);
  for (const s of inline) expect(s.nonce, `inline script ${JSON.stringify(s.text)}`).toBe(nonce);
  // Scripts loaded from files are allowed through 'strict-dynamic' only when a nonced script added them, or carry the nonce themselves.
  const external = await page.evaluate(() => Array.from(document.querySelectorAll("script[src]")).map((s) => (s as HTMLScriptElement).nonce));
  for (const n of external) expect([nonce, ""]).toContain(n);

  const violations = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
  expect(violations, `${url}: CSP violations`).toEqual([]);
  expect(consoleViolations, `${url}: CSP console messages`).toEqual([]);
}

test("Content-Security-Policy with nonces on the dashboard, the editor, a public post and sign-in", async ({ browser }) => {
  const author = await newPage(browser);
  const authorErrors = trackPageErrors(author);
  await signUp(author, `csp-${unique}@example.com`);
  const site = await createOrgAndSite(author, `CSP Org ${unique}`, "CSP Site");
  const editorUrl = await createEntry(author, site.siteId, "post", `CSP post ${unique}`);
  await typeBody(author, "A post that renders under a strict policy.");
  await waitUntilSaved(author);
  await publish(author);
  const postUrl = await liveUrl(author);

  // The signed-in pages, in a context that shares the author's session.
  const { page, consoleViolations, pageErrors } = await cspPage(browser);
  await page.context().addCookies(await author.context().cookies());
  await checkCsp(page, consoleViolations, site.dashboardUrl);
  await checkCsp(page, consoleViolations, "/dashboard");
  await checkCsp(page, consoleViolations, editorUrl);
  await expect(page.getByTestId("editor-body")).toBeVisible();
  await expect(page.getByTestId("title-input")).toHaveValue(`CSP post ${unique}`);

  // Anonymous pages.
  const anon = await cspPage(browser);
  await checkCsp(anon.page, anon.consoleViolations, postUrl);
  await expect(anon.page.getByRole("heading", { name: `CSP post ${unique}` })).toBeVisible();
  await checkCsp(anon.page, anon.consoleViolations, "/sign-in");
  await expect(anon.page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();

  // A fresh nonce for every response.
  const a = (await anon.page.request.get("/sign-in")).headers()["content-security-policy"];
  const b = (await anon.page.request.get("/sign-in")).headers()["content-security-policy"];
  expect(a).not.toEqual(b);

  expect(pageErrors).toEqual([]);
  expect(anon.pageErrors).toEqual([]);
  expect(authorErrors).toEqual([]);
});
