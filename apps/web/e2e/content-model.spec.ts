import { expect, test, type Page } from "@playwright/test";
import { createEntry, createOrgAndSite, liveUrl, newPage, publish, signUp, trackPageErrors, typeBody, uniqueId, waitUntilSaved } from "./helpers/app";

/**
 * The content model on the public site: pages, categories, tags and posts related to them, navigation, sitemap,
 * home page listing, RSS feed, and redirects after a published post changes its address.
 */

const unique = uniqueId();

async function ldTypes(page: Page): Promise<string[]> {
  const scripts = await page.locator('script[type="application/ld+json"]').allTextContents();
  return scripts.flatMap((s) => {
    const data = JSON.parse(s) as { "@type": string } | Array<{ "@type": string }>;
    return (Array.isArray(data) ? data : [data]).map((x) => x["@type"]);
  });
}

/** Picks `title` in the relation picker for entries of `typeKey` in the Document tab. */
async function pickRelation(page: Page, typeKey: string, title: string): Promise<void> {
  const picker = page.getByTestId(`relation-${typeKey}`);
  await picker.getByRole("combobox").fill(title);
  await picker.getByRole("option", { name: new RegExp(title) }).click();
  await expect(picker.getByRole("list")).toContainText(title);
}

test("pages, categories and tags organize published posts on the public site", async ({ page, browser }) => {
  const pageErrors = trackPageErrors(page);
  await signUp(page, `model-${unique}@example.com`);
  const site = await createOrgAndSite(page, `Model Org ${unique}`, "Model Blog");
  const pageTitle = `About us ${unique}`;
  const categoryTitle = `Guides ${unique}`;
  const tagTitle = `Tips ${unique}`;
  const postTitle = `How to garden ${unique}`;

  let pageUrl = "";
  await test.step("a page", async () => {
    await createEntry(page, site.siteId, "page", pageTitle);
    await typeBody(page, "We are a small team that writes about gardens.");
    await waitUntilSaved(page);
    await publish(page);
    pageUrl = await liveUrl(page);
    expect(pageUrl).toMatch(new RegExp(`${site.publicPath}/about-us-${unique}$`));
  });

  let categoryUrl = "";
  await test.step("a category", async () => {
    await createEntry(page, site.siteId, "category", categoryTitle);
    await page.getByTestId("field-description").fill("Step-by-step guides.");
    await waitUntilSaved(page);
    await publish(page);
    categoryUrl = await liveUrl(page);
    expect(categoryUrl).toMatch(new RegExp(`${site.publicPath}/category/guides-${unique}$`));
  });

  let tagUrl = "";
  await test.step("a tag", async () => {
    await createEntry(page, site.siteId, "tag", tagTitle);
    await publish(page);
    tagUrl = await liveUrl(page);
    expect(tagUrl).toMatch(new RegExp(`${site.publicPath}/tag/tips-${unique}$`));
  });

  let postEditor = "";
  let postUrl = "";
  await test.step("a post in the category with the tag", async () => {
    postEditor = await createEntry(page, site.siteId, "post", postTitle);
    await typeBody(page, "Start with good soil and water regularly.");
    await page.getByTestId("tab-document").click();
    await pickRelation(page, "category", categoryTitle);
    await pickRelation(page, "tag", tagTitle);
    await waitUntilSaved(page);
    await page.reload();
    await expect(page.getByTestId("relation-category").getByRole("list")).toContainText(categoryTitle);
    await expect(page.getByTestId("relation-tag").getByRole("list")).toContainText(tagTitle);
    await publish(page);
    postUrl = await liveUrl(page);
  });

  await test.step("navigation in Settings links to the page", async () => {
    await page.goto(`/dashboard/sites/${site.siteId}/settings`);
    const nav = page.locator("#navigation");
    await nav.getByRole("button", { name: "Add link" }).click();
    await nav.getByLabel("Label 1").fill("About");
    await nav.getByLabel("Address 1").fill(`/about-us-${unique}`);
    await nav.getByRole("button", { name: "Save navigation" }).click();
    await expect(page.getByText("Navigation saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator("#navigation").getByLabel("Label 1")).toHaveValue("About");
  });

  const anon = await newPage(browser);
  const anonErrors = trackPageErrors(anon);

  await test.step("the page is public with WebPage structured data", async () => {
    const r = await anon.goto(pageUrl);
    expect(r?.status()).toBe(200);
    await expect(anon.getByTestId("article-title")).toHaveText(pageTitle);
    await expect(anon.getByTestId("article-body")).toContainText("small team");
    expect(await ldTypes(anon)).toContain("WebPage");
  });

  await test.step("the category and tag pages list the post", async () => {
    for (const url of [categoryUrl, tagUrl]) {
      const r = await anon.goto(url);
      expect(r?.status(), url).toBe(200);
      await expect(anon.getByTestId("post-list").getByTestId("post-link")).toHaveText([postTitle]);
    }
    await anon.goto(categoryUrl);
    await expect(anon.getByTestId("article-title")).toHaveText(categoryTitle);
  });

  await test.step("the post links to its category and tag", async () => {
    const r = await anon.goto(postUrl);
    expect(r?.status()).toBe(200);
    await expect(anon.getByRole("list", { name: "Categories" }).getByRole("link", { name: categoryTitle })).toHaveAttribute(
      "href",
      new URL(categoryUrl).pathname,
    );
    await expect(anon.getByRole("link", { name: `#${tagTitle}` })).toHaveAttribute("href", new URL(tagUrl).pathname);
    expect(await ldTypes(anon)).toContain("BlogPosting");
  });

  await test.step("site navigation shows the configured link", async () => {
    await anon.goto(site.publicPath);
    const link = anon.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "About" });
    await expect(link.first()).toHaveAttribute("href", `${site.publicPath}/about-us-${unique}`);
    await link.first().click();
    await expect(anon).toHaveURL(new RegExp(`${site.publicPath}/about-us-${unique}$`));
    await expect(anon.getByTestId("article-title")).toHaveText(pageTitle);
  });

  await test.step("the home page lists the post", async () => {
    await anon.goto(site.publicPath);
    await expect(anon.getByTestId("post-list").getByTestId("post-link").filter({ hasText: postTitle })).toHaveAttribute("href", new URL(postUrl).pathname);
  });

  await test.step("sitemap contains page, post and category", async () => {
    const r = await anon.request.get(`${site.publicPath}/sitemap.xml`);
    expect(r.status()).toBe(200);
    const xml = await r.text();
    for (const url of [pageUrl, postUrl, categoryUrl, tagUrl]) expect(xml).toContain(`<loc>${url}</loc>`);
  });

  await test.step("RSS feed contains the post", async () => {
    const r = await anon.request.get(`${site.publicPath}/feed.xml`);
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toMatch(/xml/);
    const xml = await r.text();
    expect(xml).toContain("<rss");
    expect(xml).toContain(`<title>${postTitle}</title>`);
    expect(xml).toContain(postUrl);
    expect(xml).not.toContain(pageTitle);
  });

  await test.step("changing the address of a published post and republishing redirects the old address", async () => {
    await page.goto(postEditor);
    await page.getByTestId("tab-document").click();
    await page.getByTestId("slug-input").fill(`growing-gardens-${unique}`);
    await waitUntilSaved(page);
    // Not yet published: the old address still serves the post.
    expect((await anon.goto(postUrl))?.status()).toBe(200);
    await page.getByTestId("publish-button").click();
    await expect(page.getByTestId("editor-notice")).toHaveText("Published. The public page is live.", { timeout: 30_000 });
    const newUrl = await liveUrl(page);
    expect(newUrl).toMatch(new RegExp(`/growing-gardens-${unique}$`));

    const redirect = await anon.request.get(postUrl, { maxRedirects: 0 });
    expect([301, 307, 308]).toContain(redirect.status());
    expect(new URL(redirect.headers()["location"] ?? "", postUrl).pathname).toBe(new URL(newUrl).pathname);
    const r = await anon.goto(postUrl);
    expect(r?.status()).toBe(200);
    expect(anon.url()).toBe(newUrl);
    await expect(anon.getByTestId("article-title")).toHaveText(postTitle);
  });

  await anon.context().close();
  expect(pageErrors, `uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
  expect(anonErrors, `uncaught page errors: ${anonErrors.join("; ")}`).toEqual([]);
});
