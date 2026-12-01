import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { createEntry, createOrgAndSite, liveUrl, newPage, publish, signUp, trackPageErrors, uniqueId, waitUntilSaved } from "./helpers/app";

/** The block editor: slash menu, tables, callouts, embeds, custom blocks, moving blocks, Markdown, draft recovery, dark mode. */

const unique = uniqueId();

const body = (page: Page) => page.getByTestId("editor-body");

/** Puts the caret in the empty paragraph the editor always keeps at the end of the document. */
async function newParagraph(page: Page): Promise<void> {
  await body(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  expect(await body(page).evaluate((el) => el.lastElementChild?.tagName === "P" && (el.lastElementChild.textContent ?? "") === "")).toBe(true);
}

/** Top-level block elements of the editor body, as tag names with their text, without the trailing empty paragraph. */
async function topLevel(page: Page): Promise<string[]> {
  const blocks = await body(page).evaluate((el) => Array.from(el.children).map((c) => `${c.tagName.toLowerCase()}:${(c.textContent ?? "").trim()}`));
  return blocks.at(-1) === "p:" ? blocks.slice(0, -1) : blocks;
}

test("editing with the block editor", async ({ page, browser }) => {
  const pageErrors = trackPageErrors(page);
  await signUp(page, `editor-${unique}@example.com`);
  const site = await createOrgAndSite(page, `Editor Org ${unique}`, "Editor Site");
  const editorUrl = await createEntry(page, site.siteId, "post", `Editor tour ${unique}`);

  await test.step("write a heading and two paragraphs", async () => {
    await body(page).click();
    await page.getByTestId("tool-h2").click();
    await expect(page.getByTestId("tool-h2")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.type("Tour heading");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Alpha paragraph");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Beta paragraph");
    expect(await topLevel(page)).toEqual(["h2:Tour heading", "p:Alpha paragraph", "p:Beta paragraph"]);
  });

  await test.step("move a block up and down", async () => {
    // The caret is in "Beta paragraph".
    await page.getByTestId("tool-block-up").click();
    expect(await topLevel(page)).toEqual(["h2:Tour heading", "p:Beta paragraph", "p:Alpha paragraph"]);
    await page.getByTestId("tool-block-down").click();
    expect(await topLevel(page)).toEqual(["h2:Tour heading", "p:Alpha paragraph", "p:Beta paragraph"]);
    await page.keyboard.press("Alt+Shift+ArrowUp");
    expect(await topLevel(page)).toEqual(["h2:Tour heading", "p:Beta paragraph", "p:Alpha paragraph"]);
  });

  await test.step("slash menu inserts a table; table controls add a row", async () => {
    await newParagraph(page);
    await page.keyboard.type("/table");
    await expect(page.getByTestId("slash-menu")).toBeVisible();
    await page.getByTestId("slash-item-table").click();
    await expect(page.getByTestId("slash-menu")).toHaveCount(0);
    const table = body(page).locator("table");
    await expect(table).toHaveCount(1);
    await expect(table.locator("tr")).toHaveCount(3);
    await expect(table.locator("th")).toHaveCount(3);
    await table.locator("th").first().click();
    await page.keyboard.type("Plant");
    await expect(page.getByTestId("table-toolbar")).toBeVisible();
    await page.getByTestId("table-toolbar").getByRole("button", { name: "Row below" }).click();
    await expect(table.locator("tr")).toHaveCount(4);
    await page.getByTestId("table-toolbar").getByRole("button", { name: "Column right" }).click();
    await expect(table.locator("tr").first().locator("th")).toHaveCount(4);
    await expect(table.locator("th").first()).toHaveText("Plant");
  });

  await test.step("slash menu inserts a callout", async () => {
    await newParagraph(page);
    await page.keyboard.type("/callout");
    await page.getByTestId("slash-item-calloutWarning").click();
    await page.keyboard.type("Water before noon.");
    const callout = body(page).locator("aside[data-callout]");
    await expect(callout).toHaveAttribute("data-tone", "warning");
    await expect(callout).toHaveText("Water before noon.");
  });

  await test.step("embed a YouTube video", async () => {
    await newParagraph(page);
    await page.getByTestId("tool-embed").click();
    const dialog = page.getByRole("dialog", { name: "Embed a video" });
    await dialog.getByTestId("embed-url").fill("not a video link");
    await dialog.getByRole("button", { name: "Embed" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("embed-url").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    await dialog.getByLabel("Title").fill("Garden tour video");
    await dialog.getByRole("button", { name: "Embed" }).click();
    await expect(dialog).toHaveCount(0);
    const iframe = body(page).locator("iframe");
    await expect(iframe).toHaveAttribute("src", /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
    await expect(iframe).toHaveAttribute("title", "Garden tour video");
  });

  await test.step("insert a call-to-action block and edit its fields", async () => {
    await page.getByTestId("tool-block").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /^Call to action/ }).click();
    await dialog.getByLabel("Heading").fill("Join the garden club");
    await dialog.getByLabel("Button label").fill("Sign up");
    await dialog.getByLabel("Button URL").fill("/club");
    await dialog.getByTestId("block-submit").click();
    await expect(dialog).toHaveCount(0);
    const preview = body(page).locator(".nx-block-preview");
    await expect(preview).toContainText("Join the garden club");
    await expect(preview).toContainText("Sign up");

    await body(page).getByRole("button", { name: "Edit block settings" }).click();
    const edit = page.getByRole("dialog", { name: "Edit Call to action" });
    await expect(edit.getByLabel("Heading")).toHaveValue("Join the garden club");
    await edit.getByLabel("Heading").fill("Join the garden club today");
    await edit.getByRole("button", { name: "Save block" }).click();
    await expect(edit).toHaveCount(0);
    await expect(preview).toContainText("Join the garden club today");
  });

  await test.step("everything is saved and survives a reload", async () => {
    await waitUntilSaved(page);
    await page.reload();
    await expect(body(page).locator(":scope > h2")).toHaveText("Tour heading");
    await expect(body(page).locator("table tr")).toHaveCount(4);
    await expect(body(page).locator("aside[data-callout]")).toHaveText("Water before noon.");
    await expect(body(page).locator("iframe")).toHaveAttribute("src", /dQw4w9WgXcQ/);
    await expect(body(page).locator(".nx-block-preview")).toContainText("Join the garden club today");
  });

  await test.step("export to Markdown", async () => {
    await page.getByTestId("tool-markdown").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Download as Markdown" }).click()]);
    expect(download.suggestedFilename()).toBe(`editor-tour-${unique}.md`);
    const md = await readFile((await download.path())!, "utf8");
    expect(md).toContain("## Tour heading");
    expect(md).toContain("Beta paragraph");
    expect(md).toMatch(/\| *Plant *\|/);
  });

  await test.step("import Markdown after the current block", async () => {
    await body(page).locator(":scope > h2").click();
    await page.getByTestId("tool-markdown").click();
    await page.getByRole("menuitem", { name: "Import Markdown…" }).click();
    const dialog = page.getByRole("dialog", { name: "Import Markdown" });
    await dialog.getByTestId("markdown-source").fill("### Imported section\n\nImported **bold** words.\n\n- one\n- two\n");
    await expect(dialog.getByRole("status")).toContainText("3 blocks");
    await dialog.getByRole("button", { name: "Insert after current block" }).click();
    await expect(dialog).toHaveCount(0);
    const blocks = await topLevel(page);
    expect(blocks.slice(0, 4)).toEqual(["h2:Tour heading", "h3:Imported section", "p:Imported bold words.", "ul:onetwo"]);
    await expect(body(page).locator("p strong")).toHaveText("bold");
    await waitUntilSaved(page);
  });

  await test.step("the public page renders the blocks", async () => {
    await publish(page);
    const anon = await newPage(browser);
    expect((await anon.goto(await liveUrl(page)))?.status()).toBe(200);
    const article = anon.getByTestId("article-body");
    await expect(article.locator("table th").first()).toHaveText("Plant");
    await expect(article.locator("aside, [data-callout], .nx-callout").first()).toContainText("Water before noon.");
    await expect(article.getByRole("link", { name: "Sign up" })).toHaveAttribute("href", `${site.publicPath}/club`);
    await expect(article.locator("h3")).toHaveText("Imported section");
    await anon.context().close();
  });

  await test.step("draft recovery after a failed save", async () => {
    page.on("dialog", (d) => void d.accept());
    await page.goto(editorUrl);
    await expect(body(page).locator(":scope > h2")).toHaveText("Tour heading");
    await page.context().setOffline(true);
    await body(page).locator(":scope > h2").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" written offline");
    await expect(page.getByTestId("save-state")).toHaveAttribute("data-state", "error", { timeout: 20_000 });
    await expect(page.getByTestId("save-error")).toContainText("Could not reach the server");
    await page.context().setOffline(false);
    await page.reload();
    await expect(page.getByTestId("draft-recovery")).toBeVisible();
    await expect(body(page).locator(":scope > h2")).toHaveText("Tour heading");
    await page.getByTestId("draft-restore").click();
    await expect(page.getByTestId("draft-recovery")).toHaveCount(0);
    await expect(body(page).locator(":scope > h2")).toHaveText("Tour heading written offline");
    await waitUntilSaved(page);
    await page.reload();
    await expect(page.getByTestId("draft-recovery")).toHaveCount(0);
    await expect(body(page).locator(":scope > h2")).toHaveText("Tour heading written offline");
  });

  await test.step("dark mode toggle switches the theme and persists", async () => {
    const html = page.locator("html");
    const wasDark = ((await html.getAttribute("class")) ?? "").split(/\s+/).includes("dark");
    const toggle = page.getByRole("button", { name: wasDark ? "Switch to light theme" : "Switch to dark theme" });
    await toggle.click();
    if (wasDark) await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
    else await expect(html).toHaveClass(/(^|\s)dark(\s|$)/);
    await page.goto("/dashboard");
    if (wasDark) await expect(page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
    else await expect(page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/);
    await expect(page.getByRole("button", { name: wasDark ? "Switch to dark theme" : "Switch to light theme" })).toBeVisible();
    await expect(page.locator("html")).toHaveCSS("color-scheme", wasDark ? "light" : "dark");
  });

  expect(pageErrors, `uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
});
