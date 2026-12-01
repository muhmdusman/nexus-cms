import { expect, test, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";

/**
 * The acceptance flow from the project brief, driven through a real browser against the real stack
 * (Next.js production build, Postgres, S3-compatible storage, the media worker with Sharp):
 * create an account, a website and an article, upload and process an image, set SEO, preview, publish.
 */

const PASSWORD = "correct horse battery staple";
const SHOTS = "e2e-artifacts/screenshots";
const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function image(width: number, height: number, color: string): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: color } })
    .png()
    .toBuffer();
}

async function signUp(page: Page, email: string): Promise<void> {
  await page.goto("/sign-up");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/dashboard");
}

/** Waits until autosave has stored everything. If saving fails, fails with the message the user would see. */
async function waitUntilSaved(page: Page): Promise<void> {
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

async function imageLoaded(page: Page, selector: string): Promise<boolean> {
  return page
    .locator(selector)
    .first()
    .evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0);
}

async function newAnonymousPage(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

test("a user can sign up, create a website, write an article with an image, set SEO, preview and publish it", async ({ page, context, browser }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  const email = `e2e-${unique}@example.com`;
  const articleTitle = `Hello from the end-to-end test ${unique}`;
  const seoTitle = `E2E SEO title ${unique}`;
  const seoDescription = "A description written by the end-to-end test so we can check that it reaches the published page's meta tags.";

  await test.step("account", async () => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "NEXUS CMS" })).toBeVisible();
    await page.getByRole("link", { name: "Create an account" }).click();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL("**/dashboard");
    await expect(page.getByTestId("current-user")).toHaveText(email);
    await page.screenshot({ path: `${SHOTS}/01-dashboard-empty.png` });
  });

  await test.step("organization and website", async () => {
    await page.getByLabel("Organization name").fill(`E2E Org ${unique}`);
    await page.getByRole("button", { name: "Create organization" }).click();
    await expect(page.getByRole("heading", { name: "Your websites" })).toBeVisible();
    await page.getByLabel("New website").fill("E2E Blog");
    await page.getByRole("button", { name: "Create website" }).click();
    await page.waitForURL("**/dashboard/sites/*");
    await expect(page.getByRole("heading", { name: "E2E Blog" })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/02-site.png` });
  });

  await test.step("article", async () => {
    await page.getByLabel("New article title").fill(articleTitle);
    await page.getByRole("button", { name: "Create article" }).click();
    await page.waitForURL("**/dashboard/entries/*");
    await expect(page.getByTestId("title-input")).toHaveValue(articleTitle);
  });
  const editorUrl = page.url();

  await test.step("write the body", async () => {
    const body = page.getByTestId("editor-body");
    await body.click();
    await page.getByTestId("tool-h2").click();
    // Wait for the editor to report the heading tool active and to hold focus before typing.
    await expect(page.getByTestId("tool-h2")).toHaveAttribute("aria-pressed", "true");
    await expect(body).toBeFocused();
    await page.keyboard.type("Why this works");
    await page.keyboard.press("Enter");
    await page.keyboard.type("This is the body of the first article, written in the editor.");
    await expect(body.locator("h2")).toHaveText("Why this works");
    await expect(body).toContainText("written in the editor");
  });

  await test.step("insert an image: it is uploaded, scanned and processed before it appears", async () => {
    await page.getByTestId("tool-image").click();
    await page
      .getByTestId("media-file-input")
      .first()
      .setInputFiles({ name: "inline photo.png", mimeType: "image/png", buffer: await image(1400, 900, "#2f6fed") });
    const inline = page.getByTestId("editor-body").locator("img[data-asset-id]");
    await expect(inline).toBeVisible({ timeout: 90_000 });
    await expect.poll(() => imageLoaded(page, '[data-testid="editor-body"] img[data-asset-id]'), { timeout: 30_000 }).toBe(true);
    await expect(page.getByTestId("image-alt")).toHaveValue("inline photo");
    await page.getByTestId("image-alt").fill("A blue test image");
  });

  await test.step("featured image", async () => {
    await page.getByTestId("media-file-input").setInputFiles({ name: "hero.png", mimeType: "image/png", buffer: await image(1600, 900, "#e8590c") });
    await expect(page.getByTestId("featured-preview")).toBeVisible({ timeout: 90_000 });
    await expect.poll(() => imageLoaded(page, '[data-testid="featured-preview"]'), { timeout: 30_000 }).toBe(true);
  });

  await test.step("SEO metadata", async () => {
    await page.getByTestId("tab-seo").click();
    await page.getByTestId("seo-title").fill(seoTitle);
    await page.getByTestId("seo-description").fill(seoDescription);
    await page.waitForTimeout(1600);
    await waitUntilSaved(page);
    await page.screenshot({ path: `${SHOTS}/03-editor.png`, fullPage: true });
  });

  await test.step("reload: nothing was lost", async () => {
    await page.reload();
    await expect(page.getByTestId("title-input")).toHaveValue(articleTitle);
    await expect(page.getByTestId("editor-body")).toContainText("written in the editor");
    await page.getByTestId("tab-seo").click();
    await expect(page.getByTestId("seo-title")).toHaveValue(seoTitle);
    await page.getByTestId("tab-document").click();
    await expect(page.getByTestId("featured-preview")).toBeVisible();
    await expect(page.getByTestId("editor-body").locator("img[data-asset-id]")).toBeVisible();
  });

  await test.step("preview shows the draft to the signed-in author only", async () => {
    const [preview] = await Promise.all([context.waitForEvent("page"), page.getByTestId("preview-link").click()]);
    await preview.waitForLoadState();
    await expect(preview.getByTestId("preview-title")).toHaveText(articleTitle);
    await expect(preview.getByTestId("preview-body")).toContainText("written in the editor");
    await expect.poll(() => imageLoaded(preview, '[data-testid="preview-body"] img'), { timeout: 30_000 }).toBe(true);
    await preview.screenshot({ path: `${SHOTS}/04-preview.png`, fullPage: true });
    const previewUrl = preview.url();
    await preview.close();

    const anon = await newAnonymousPage(browser);
    await anon.goto(previewUrl);
    await expect(anon).toHaveURL(/\/sign-in/);
    await anon.context().close();
  });

  let liveUrl = "";
  await test.step("publish", async () => {
    await page.getByTestId("publish-button").click();
    await expect(page.getByText("Published. The public page is live.")).toBeVisible({ timeout: 30_000 });
    liveUrl = (await page.getByTestId("live-link").getAttribute("href")) ?? "";
    expect(liveUrl).toMatch(/\/s\/[^/]+\/[^/]+\/hello-from-the-end-to-end-test/);
  });

  await test.step("the public page is served to anonymous visitors from the processed, optimized assets", async () => {
    const anon = await newAnonymousPage(browser);
    const response = await anon.goto(liveUrl);
    expect(response?.status()).toBe(200);
    await expect(anon.getByTestId("article-title")).toHaveText(articleTitle);
    await expect(anon.getByTestId("article-body")).toContainText("written in the editor");

    // SEO: title, description, canonical, Open Graph and structured data.
    await expect(anon).toHaveTitle(seoTitle);
    await expect(anon.locator('meta[name="description"]')).toHaveAttribute("content", seoDescription);
    await expect(anon.locator('link[rel="canonical"]')).toHaveAttribute("href", liveUrl);
    const ogImage = await anon.locator('meta[property="og:image"]').getAttribute("content");
    expect(ogImage).toContain("/assets/processed/");
    const ld = JSON.parse((await anon.locator('script[type="application/ld+json"]').first().textContent()) ?? "[]") as Array<{
      "@type": string;
      headline?: string;
    }>;
    expect(ld.map((x) => x["@type"])).toEqual(["BlogPosting", "BreadcrumbList"]);
    expect(ld[0]?.headline).toBe(articleTitle);

    // Images: processed variants only, in modern formats, and they actually load.
    const hero = anon.getByTestId("article-hero");
    await expect(hero).toBeVisible();
    const heroSrc = (await hero.getAttribute("src")) ?? "";
    expect(heroSrc).toContain("/assets/processed/");
    expect(heroSrc).toMatch(/\.webp$/);
    expect(heroSrc).not.toContain("/original/");
    expect(heroSrc).not.toContain("/quarantine/");
    expect(await anon.locator('picture source[type="image/avif"]').count()).toBeGreaterThan(0);
    await expect.poll(() => imageLoaded(anon, '[data-testid="article-hero"]'), { timeout: 30_000 }).toBe(true);
    await expect.poll(() => imageLoaded(anon, '[data-testid="article-body"] img'), { timeout: 30_000 }).toBe(true);
    expect(await anon.content()).not.toContain("/api/media/");
    await anon.screenshot({ path: `${SHOTS}/05-published.png`, fullPage: true });

    // Originals and quarantined uploads are never reachable.
    const assetBase = heroSrc.replace(/\/[^/]+\/image\.webp$/, "");
    for (const forbidden of [`${assetBase}/original/hero.png`, heroSrc.replace("/assets/processed/", "/assets/quarantine/")]) {
      const r = await anon.request.get(forbidden);
      expect(r.status(), forbidden).toBe(404);
    }
    const sitemap = await anon.request.get(liveUrl.replace(/\/[^/]+$/, "/sitemap.xml"));
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).toContain(liveUrl);
    await anon.context().close();
  });

  await test.step("a different tenant cannot reach this article", async () => {
    const other = await newAnonymousPage(browser);
    await signUp(other, `e2e-other-${unique}@example.com`);
    const r = await other.goto(editorUrl);
    expect(r?.status()).toBe(404);
    const preview = await other.goto(editorUrl.replace("/dashboard/entries/", "/preview/"));
    expect(preview?.status()).toBe(404);
    await other.context().close();
  });

  await test.step("a disguised file is rejected by the pipeline", async () => {
    await page.goto("/dashboard");
    await page.getByRole("link", { name: /E2E Blog/ }).click();
    await page
      .getByTestId("media-file-input")
      .setInputFiles({ name: "innocent.png", mimeType: "image/png", buffer: Buffer.from("<html><script>alert('xss')</script></html>") });
    await expect(page.getByTestId("upload-list")).toContainText(/rejected/i, { timeout: 60_000 });
    await expect(page.getByTestId("upload-list")).toContainText(/unsupported or unrecognized/i);
  });

  await test.step("unpublishing takes the page offline", async () => {
    await page.goto(editorUrl);
    await page.getByTestId("unpublish-button").click();
    await expect(page.getByText("Unpublished. The page is no longer public.")).toBeVisible();
    const anon = await newAnonymousPage(browser);
    const r = await anon.goto(liveUrl);
    expect(r?.status()).toBe(404);
    await anon.context().close();
  });

  expect(pageErrors, `uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
});
