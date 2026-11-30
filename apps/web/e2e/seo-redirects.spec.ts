import { expect, test, type Page } from "@playwright/test";
import { createEntry, createOrgAndSite, liveUrl, newPage, publish, signUp, trackPageErrors, typeBody, uniqueId, waitUntilSaved } from "./helpers/app";

/** Redirects managed in the SEO section, site-wide noindex and extra robots rules, and the editor's SEO analysis. */

const unique = uniqueId();

/** The page's meta robots value, or "" when there is none. */
async function robotsMeta(page: Page): Promise<string> {
  const meta = page.locator('meta[name="robots"]');
  return (await meta.count()) ? ((await meta.first().getAttribute("content")) ?? "") : "";
}

test("redirects, robots.txt, site noindex and the SEO analyzer", async ({ page, browser }) => {
  const pageErrors = trackPageErrors(page);
  await signUp(page, `seo-${unique}@example.com`);
  const site = await createOrgAndSite(page, `SEO Org ${unique}`, "SEO Blog");
  const postTitle = `Spring sale ${unique}`;
  const postSlug = `spring-sale-${unique}`;

  let postUrl = "";
  await test.step("a published post, and the SEO tab analyzes it", async () => {
    await createEntry(page, site.siteId, "post", postTitle);
    await typeBody(page, "Everything in the shop is cheaper this spring. Come and see the garden tools.");
    await page.getByTestId("tab-seo").click();
    const score = page.getByTestId("seo-score");
    await expect(score).toHaveText(/^Score \d{1,3}\/100$/);
    const before = Number(/Score (\d+)/.exec((await score.textContent()) ?? "")?.[1]);
    const analysis = page.getByTestId("seo-analysis");
    await expect(analysis.getByRole("listitem").first()).toBeVisible();
    await expect(analysis).toContainText(/description/i);
    // Fixing a finding changes the score.
    await page
      .getByTestId("seo-description")
      .fill("Everything in the garden shop is cheaper this spring: tools, seeds and pots. See the spring sale offers before they end this month.");
    await page.getByTestId("seo-keyword").fill("spring sale");
    await expect.poll(async () => Number(/Score (\d+)/.exec((await score.textContent()) ?? "")?.[1])).toBeGreaterThan(before);
    await waitUntilSaved(page);
    await publish(page);
    postUrl = await liveUrl(page);
    expect(postUrl).toMatch(new RegExp(`/${postSlug}$`));
  });

  await test.step("create an internal and an external redirect", async () => {
    await page.goto(`/dashboard/sites/${site.siteId}/seo`);
    for (const [from, to, type] of [
      ["/old-promo", `/${postSlug}`, "301"],
      ["/partner", "https://partner.example.com/offer", "302"],
    ] as const) {
      await page.getByTestId("new-redirect").click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("From").fill(from);
      await dialog.getByLabel("To").fill(to);
      await dialog.getByLabel("Type").selectOption(type);
      await dialog.getByRole("button", { name: "Create redirect" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByTestId("redirect-table")).toContainText(from);
    }
    await page.reload();
    await expect(page.getByTestId("redirect-table")).toContainText("/old-promo");
    await expect(page.getByTestId("redirect-table")).toContainText("https://partner.example.com/offer");
  });

  const anon = await newPage(browser);
  await test.step("anonymous visitors are redirected", async () => {
    const first = await anon.request.get(`${site.publicPath}/old-promo`, { maxRedirects: 0 });
    expect([301, 308]).toContain(first.status());
    expect(new URL(first.headers()["location"] ?? "", postUrl).href).toBe(postUrl);

    const r = await anon.goto(`${site.publicPath}/old-promo`);
    expect(r?.status()).toBe(200);
    expect(anon.url()).toBe(postUrl);
    const chain: number[] = [];
    for (let req = r?.request().redirectedFrom(); req; req = req.redirectedFrom()) chain.push((await req.response())?.status() ?? 0);
    expect(chain.some((s) => [301, 307, 308].includes(s))).toBe(true);
    await expect(anon.getByTestId("article-title")).toHaveText(postTitle);

    const external = await anon.request.get(`${site.publicPath}/partner`, { maxRedirects: 0 });
    expect([302, 307]).toContain(external.status());
    expect(external.headers()["location"]).toBe("https://partner.example.com/offer");
  });

  await test.step("extra robots rules are prefixed with the site path", async () => {
    await page.goto(`/dashboard/sites/${site.siteId}/seo`);
    const form = page.getByTestId("seo-settings-form");
    await form.getByLabel("Extra robots.txt rules").fill("User-agent: *\nDisallow: /drafts/\nAllow: /drafts/public");
    await form.getByRole("button", { name: "Save SEO settings" }).click();
    await expect(page.getByTestId("robots-sanitized")).toContainText("Disallow: /drafts/");
    const robots = await (await anon.request.get("/robots.txt")).text();
    expect(robots).toContain(`Disallow: ${site.publicPath}/drafts/`);
    expect(robots).toContain(`Allow: ${site.publicPath}/drafts/public`);
    expect(robots).toMatch(new RegExp(`Sitemap: https?://[^\\s]+${site.publicPath}/sitemap\\.xml`));
    expect(robots).not.toContain(`Disallow: ${site.publicPath}/\n`);

    await anon.goto(postUrl);
    expect(await robotsMeta(anon)).not.toMatch(/noindex/);
  });

  await test.step("hiding the site from search engines updates robots.txt and the page meta robots", async () => {
    const form = page.getByTestId("seo-settings-form");
    await form.getByLabel("Hide the whole website from search engines").click();
    await expect(form.getByRole("switch", { name: "Hide the whole website from search engines" })).toBeChecked();
    await form.getByRole("button", { name: "Save SEO settings" }).click();
    await expect(page.getByText("SEO settings saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("seo-settings-form").getByRole("switch", { name: "Hide the whole website from search engines" })).toBeChecked();

    const robots = await (await anon.request.get("/robots.txt")).text();
    expect(robots).toContain(`Disallow: ${site.publicPath}/\n`);
    expect(robots).not.toContain(`${site.publicPath}/drafts/`);
    expect(robots).not.toContain(`${site.publicPath}/sitemap.xml`);

    await anon.goto(postUrl);
    await expect(anon.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await anon.goto(site.publicPath);
    await expect(anon.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  await test.step("turning it off again makes the site indexable", async () => {
    const form = page.getByTestId("seo-settings-form");
    await form.getByRole("switch", { name: "Hide the whole website from search engines" }).click();
    await form.getByRole("button", { name: "Save SEO settings" }).click();
    await expect(page.getByText("SEO settings saved", { exact: true }).first()).toBeVisible();
    await expect.poll(async () => (await (await anon.request.get("/robots.txt")).text()).includes(`Disallow: ${site.publicPath}/\n`)).toBe(false);
    await anon.goto(postUrl);
    expect(await robotsMeta(anon)).not.toMatch(/noindex/);
  });

  await anon.context().close();
  expect(pageErrors, `uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
});
