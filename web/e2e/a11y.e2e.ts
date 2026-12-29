// Accessibility of the main screens with axe-core. The rules the editor does not meet yet are listed in KNOWN and
// tracked in #80; any other violation fails the test, so the editor does not get worse meanwhile.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, openEditor, test } from "./fixtures";

const KNOWN = new Set([
  "page-has-heading-one",
  "region",                         // the validation panel is outside the landmarks
  "landmark-no-duplicate-banner",   // the header of a dialog
  "landmark-unique",
]);

async function check(page: Page, screen: string): Promise<void> {
  // Contrast: a logo has no requirement, and the bar under the name of a flag is a pseudo-element, which axe does not see
  const { violations } = await new AxeBuilder({ page }).exclude(".brandmark").exclude(".bg-label.on-pill").analyze();
  const found = violations.filter((v) => !KNOWN.has(v.id))
    .map((v) => `${screen}: ${v.id} (${v.impact}) ${v.help}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(found).toEqual([]);
}

test("the start screen", async ({ page, editor }) => {
  await page.goto(editor.url);
  await expect(page.getByRole("button", { name: /^Open/ })).toBeVisible();
  await check(page, "start screen");
});

test.describe("a map", () => {
  test.use({ files: { "minimal.yaml": "examples/minimal.yaml" }, open: "minimal.yaml" });

  test("the editor, a signal, the file dialog and the YAML tab", async ({ page, editor }) => {
    await openEditor(page, editor);
    await check(page, "document");
    const tree = page.locator("aside");
    // A click selects a frame (#146); its objects are in the frame's table, not in the tree
    for (const label of ["Pump", "pump_state"]) await tree.getByText(label).first().click();
    await check(page, "frame");
    await page.locator(".view-switch").getByRole("button", { name: "Objects" }).click();
    await check(page, "objects of a frame");
    await tree.getByText("Pump").first().click({ button: "right" });
    await check(page, "menu of a node");
    await page.keyboard.press("Escape");
    await tree.getByText("Pump").first().click();
    await page.locator(".group-name").click();
    await check(page, "device with its structures");
    await tree.getByText("pump_state").first().click();
    await page.getByRole("searchbox").fill("pressure");
    await expect(tree.getByRole("button", { name: "pressure" })).toBeVisible();
    await check(page, "search");
    await page.locator(".node-editor tr.clickable").filter({ hasText: "pressure" }).first().click();
    await expect(page.getByRole("heading", { name: "pressure Object" })).toBeVisible();
    await check(page, "signal");
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("button", { name: "Open…" }).click();
    await check(page, "file dialog");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "YAML", exact: true }).click();
    await check(page, "YAML tab");
  });
});
