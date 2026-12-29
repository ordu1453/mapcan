// Pictures of the main screens in the light and the dark theme (playwright.visual.config.ts). A picture shows that the
// look has changed, not that it is wrong: an intended change comes with new pictures.
import { execFileSync } from "node:child_process";
import { utimesSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, openEditor, test as base, type Editor } from "../e2e/fixtures";

type Theme = "light" | "dark";

const test = base.extend({
  // What depends on the day and the release stays out of the pictures: the check for a new version (it asks GitHub)
  // and the version in the File menu
  page: async ({ page }, use) => {
    await page.route("**/api/update", (route) => route.fulfill({ json: { newer: false, latest: null, current: "0.0.0" } }));
    await page.route("**/api/meta", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), version: "0.0.0" } });
    });
    await use(page);
  },
});

const tree = (page: Page) => page.locator("aside");
const heading = (page: Page) => page.locator(".node-editor h2");

/** Select a node by its name in the tree; its page has `title` in the heading. */
async function open(page: Page, name: string, title = name): Promise<void> {
  await tree(page).getByText(name, { exact: true }).first().click();
  await expect(heading(page)).toContainText(title);
}

/** The working folder of a test has a random name: the same one in every picture. */
function steadyFolder(): void {
  const steady = (s: string) => s.replace(/mapcan-e2e-\w{6}/g, "mapcan-e2e-folder");
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = texts.nextNode(); n; n = texts.nextNode()) if (n.nodeValue !== steady(n.nodeValue!)) n.nodeValue = steady(n.nodeValue!);
  for (const input of document.querySelectorAll("input")) if (input.value !== steady(input.value)) input.value = steady(input.value);
}

/** Compare the window with its picture. All pictures of a test are compared, also after one that differs. */
async function shot(page: Page, theme: Theme, name: string): Promise<void> {
  await expect(page.getByText("offline", { exact: true })).toHaveCount(0);      // shown until the server's events connect
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width - 3, Math.round(height / 2));     // what is under the pointer is highlighted
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.evaluate(steadyFolder);
  await expect.soft(page).toHaveScreenshot(`${name}-${theme}.png`);
}

/** A repository with one commit, the same on every run. */
function commit({ dir }: Editor, file: string): void {
  const git = (...args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args], {
    cwd: dir,
    stdio: "ignore",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Jane Smith", GIT_AUTHOR_EMAIL: "jane@example.com", GIT_AUTHOR_DATE: "2026-01-15T12:00:00Z",
      GIT_COMMITTER_NAME: "Jane Smith", GIT_COMMITTER_EMAIL: "jane@example.com", GIT_COMMITTER_DATE: "2026-01-15T12:00:00Z",
    },
  });
  git("init", "-b", "main");
  git("add", file);
  git("commit", "-m", "First version of the map");
}

for (const theme of ["light", "dark"] as const) {
  test.describe(theme, () => {
    test.use({ colorScheme: theme });

    test("start screen", async ({ page, editor }) => {
      await page.goto(editor.url);
      await expect(page.getByRole("button", { name: /^Open/ })).toBeVisible();
      await shot(page, theme, "start");
    });

    test.describe("a small map", () => {
      test.use({ files: { "minimal.yaml": "examples/minimal.yaml" }, open: "minimal.yaml" });

      test("a frame, a signal, a narrow window and the YAML tab", async ({ page, editor }) => {
        await openEditor(page, editor);
        await open(page, "Pump");
        await open(page, "pump_state");
        await shot(page, theme, "frame");
        await page.setViewportSize({ width: 1000, height: 1000 });
        await shot(page, theme, "frame-narrow");
        await page.setViewportSize({ width: 1920, height: 1000 });
        await shot(page, theme, "frame-wide");
        await page.setViewportSize({ width: 1280, height: 1000 });
        await page.locator(".view-switch").getByRole("button", { name: "Objects" }).click();
        await shot(page, theme, "frame-objects");
        await page.locator(".node-editor tr.clickable").filter({ hasText: "pressure" }).first().click();
        await expect(heading(page)).toContainText("pressure");
        await shot(page, theme, "signal");
        await page.getByRole("button", { name: "YAML", exact: true }).click();
        await expect(page.locator(".yaml-editor textarea")).toBeVisible();
        await shot(page, theme, "yaml");
      });

      test("menus and a dialog", async ({ page, editor }) => {
        const day = new Date("2026-01-15T12:00:00Z");               // the file dialog shows the date
        utimesSync(join(editor.dir, "minimal.yaml"), day, day);
        commit(editor, "minimal.yaml");
        await openEditor(page, editor);
        await open(page, "Pump");
        await page.getByRole("button", { name: "File", exact: true }).click();
        await expect(page.getByRole("button", { name: "Import DBC…" })).toBeVisible();
        await shot(page, theme, "menu-file");
        await page.getByRole("button", { name: "New map…" }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await shot(page, theme, "dialog-new");
        await page.keyboard.press("Escape");
        await page.locator(".opt-git > button").click();
        await expect(page.getByText("First version of the map")).toBeVisible();
        await shot(page, theme, "menu-git");
        await page.keyboard.press("Escape");
        await page.locator(".opt-export > button").click();
        await expect(page.locator(".export-menu")).toBeVisible();
        await shot(page, theme, "menu-export");
      });
    });

    test.describe("a larger map", () => {
      test.use({ files: { "vehicle-can.yaml": "examples/vehicle-can.yaml" }, open: "vehicle-can.yaml" });

      test("the document, a bus and a device", async ({ page, editor }) => {
        await openEditor(page, editor);
        await open(page, "Electric vehicle example map");
        await shot(page, theme, "document");
        await open(page, "Powertrain bus");
        await shot(page, theme, "bus");
        await open(page, "Battery management system");
        await shot(page, theme, "device");
      });
    });

    test.describe("a CANopen map", () => {
      test.use({ files: { "canopen-node.yaml": "examples/canopen-node.yaml" }, open: "canopen-node.yaml" });

      test("the object dictionary, a table of states and a small dialog", async ({ page, editor }) => {
        await openEditor(page, editor);
        await open(page, "Drive bus");
        await page.locator(".group-name").click();
        await page.getByRole("tab", { name: "Objects", exact: true }).click();
        await expect(page.locator(".node-editor table").first()).toBeVisible();
        await shot(page, theme, "objects");
        await page.getByRole("tab", { name: "States", exact: true }).click();
        await expect(page.locator(".structure-values").first()).toBeVisible();
        await shot(page, theme, "states");
        await page.locator(".avatar-btn").click();
        await expect(page.getByRole("dialog", { name: "Author profile" })).toBeVisible();
        await shot(page, theme, "dialog-profile");
      });
    });

    test.describe("a map with problems", () => {
      test.use({ files: { "problems.yaml": "web/visual/problems.yaml" }, open: "problems.yaml" });

      test("messages in the Validation panel, the tree and the layout", async ({ page, editor }) => {
        await openEditor(page, editor);
        await open(page, "Pump");
        await open(page, "pump_state");
        await shot(page, theme, "problems");
      });
    });
  });
}
