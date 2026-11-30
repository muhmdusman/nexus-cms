import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { createEntry, createOrgAndSite, publish, signUp, trackPageErrors, uniqueId, waitUntilSaved } from "./helpers/app";

/** The media library: uploads of each kind, processing, search and filters, details editing, and deletion rules. */

const unique = uniqueId();

/** A minimal, valid one-page PDF. */
function pdf(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << >> >>",
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** A 1 s test-pattern MP4 made with ffmpeg, or null when ffmpeg is not installed. */
function mp4(): Buffer | null {
  if (spawnSync("ffmpeg", ["-version"]).status !== 0) return null;
  const dir = mkdtempSync(join(tmpdir(), "nexus-e2e-"));
  try {
    const file = join(dir, "out.mp4");
    const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=duration=1:size=320x240:rate=10", "-pix_fmt", "yuv420p", file]);
    if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.toString()}`);
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function upload(page: Page, name: string, mimeType: string, buffer: Buffer): Promise<void> {
  await page.getByTestId("media-file-input").setInputFiles({ name, mimeType, buffer });
  const row = page.getByTestId("upload-list").locator("li").filter({ hasText: name });
  await expect(row).toHaveAttribute("data-state", /ready|error/, { timeout: 120_000 });
  if ((await row.getAttribute("data-state")) === "error") throw new Error(`upload of ${name} failed: ${await row.textContent()}`);
}

const item = (page: Page, name: string) => page.getByTestId("media-item").filter({ hasText: name });

test("upload, find, describe and delete media", async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await signUp(page, `media-${unique}@example.com`);
  const site = await createOrgAndSite(page, `Media Org ${unique}`, "Media Site");
  const library = `/dashboard/sites/${site.siteId}/media`;
  const video = mp4();

  await test.step("upload an image, a PDF and a video; each becomes ready", async () => {
    await page.goto(library);
    await expect(page.getByText("No media yet")).toBeVisible();
    const png = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#3a7d44" } })
      .png()
      .toBuffer();
    await upload(page, `meadow-${unique}.png`, "image/png", png);
    await upload(page, `brochure-${unique}.pdf`, "application/pdf", pdf());
    if (video) await upload(page, `clip-${unique}.mp4`, "video/mp4", video);
    await page.reload();
    await expect(page.getByTestId("media-item")).toHaveCount(video ? 3 : 2);
    for (const name of [`meadow-${unique}.png`, `brochure-${unique}.pdf`, ...(video ? [`clip-${unique}.mp4`] : [])])
      await expect(item(page, name)).toHaveAttribute("data-status", "READY");
  });
  if (!video) test.info().annotations.push({ type: "skip", description: "ffmpeg is not installed: the video upload part was skipped" });

  await test.step("search and filter by kind", async () => {
    await page.getByTestId("media-search").fill("brochure");
    await expect(page).toHaveURL(/q=brochure/);
    await expect(page.getByTestId("media-item")).toHaveCount(1);
    await expect(item(page, `brochure-${unique}.pdf`)).toBeVisible();
    await page.getByTestId("media-search").fill("");
    await expect(page).not.toHaveURL(/q=/);
    await expect(page.getByTestId("media-item")).toHaveCount(video ? 3 : 2);

    await page.getByTestId("media-kind-filter").selectOption("image");
    await expect(page).toHaveURL(/kind=image/);
    await expect(page.getByTestId("media-item")).toHaveCount(1);
    await expect(item(page, `meadow-${unique}.png`)).toBeVisible();
    await page.getByTestId("media-kind-filter").selectOption("document");
    await expect(page).toHaveURL(/kind=document/);
    await expect(page.getByTestId("media-item")).toHaveCount(1);
    await expect(item(page, `brochure-${unique}.pdf`)).toBeVisible();
    if (video) {
      await page.getByTestId("media-kind-filter").selectOption("video");
      await expect(page).toHaveURL(/kind=video/);
      await expect(page.getByTestId("media-item")).toHaveCount(1);
      await expect(item(page, `clip-${unique}.mp4`)).toBeVisible();
    }
    await page.getByTestId("media-kind-filter").selectOption("");
    await expect(page.getByTestId("media-item")).toHaveCount(video ? 3 : 2);
  });

  if (video) {
    await test.step("the video plays from its transcoded MP4", async () => {
      await item(page, `clip-${unique}.mp4`).getByRole("link").click();
      await expect(page.getByTestId("media-status")).toHaveText("Ready");
      const preview = page.getByTestId("media-preview");
      await expect(preview).toBeVisible();
      await expect.poll(() => preview.evaluate((v) => (v as HTMLVideoElement).readyState), { timeout: 30_000 }).toBeGreaterThan(0);
      await page.goto(library);
    });
  }

  await test.step("edit the title and alt text of the image; they persist", async () => {
    await item(page, `meadow-${unique}.png`).getByRole("link").click();
    await expect(page.getByTestId("media-status")).toHaveText("Ready");
    await page.getByTestId("media-title").fill(`Green meadow ${unique}`);
    await page.getByTestId("media-alt").fill("A flat green rectangle standing in for a meadow");
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByText("Media details saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("media-title")).toHaveValue(`Green meadow ${unique}`);
    await expect(page.getByTestId("media-alt")).toHaveValue("A flat green rectangle standing in for a meadow");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Green meadow ${unique}`);
    // Alt text is searchable.
    await page.goto(library);
    await page.getByTestId("media-search").fill("rectangle");
    await expect(page.getByTestId("media-item")).toHaveCount(1);
    await expect(item(page, `Green meadow ${unique}`)).toBeVisible();
  });

  await test.step("delete an unused file", async () => {
    await page.goto(library);
    await item(page, `brochure-${unique}.pdf`).getByRole("link").click();
    await expect(page.getByTestId("media-preview")).toContainText(`brochure-${unique}.pdf`);
    await page.getByTestId("media-delete").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await page.waitForURL((u) => u.pathname === library);
    await expect(page.getByText("File deleted", { exact: true })).toBeVisible();
    await expect(item(page, `brochure-${unique}.pdf`)).toHaveCount(0);
    await expect(page.getByTestId("media-item")).toHaveCount(video ? 2 : 1);
  });

  await test.step("a file used by a published post cannot be deleted", async () => {
    await createEntry(page, site.siteId, "post", `Meadow post ${unique}`);
    await page.getByTestId("tab-document").click();
    await page.getByTestId("document-panel").getByRole("button", { name: "Choose from library" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(`Green meadow ${unique}`) })
      .click();
    await expect(page.getByTestId("featured-preview")).toBeVisible();
    await waitUntilSaved(page);
    await publish(page);

    await page.goto(library);
    await item(page, `Green meadow ${unique}`).getByRole("link").click();
    await expect(page.getByRole("link", { name: `Meadow post ${unique}` })).toBeVisible();
    await page.getByTestId("media-delete").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Not deleted" })).toContainText(/publish|in use|used/i);
    await page.reload();
    await expect(page.getByTestId("media-title")).toHaveValue(`Green meadow ${unique}`);
    await page.goto(library);
    await expect(item(page, `Green meadow ${unique}`)).toBeVisible();
  });

  expect(pageErrors, `uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
});
