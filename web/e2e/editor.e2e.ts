// User flows of the web editor in a browser, each against a `mapcan serve` of its own (fixtures.ts).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, mapcan, openEditor, repo, test } from "./fixtures";

const tree = (page: Page) => page.locator("aside");

/** The layout of a frame has two views: the bit map and the list of its objects. */
const view = (page: Page, name: "Grid" | "Objects" | "Signals") => page.locator(".view-switch").getByRole("button", { name }).click();
/** The structures of a bus or a device are a group of tabs, closed at first. */
async function openStructure(page: Page, name: string): Promise<void> {
  const group = page.locator(".group-name");
  if ((await group.getAttribute("aria-expanded")) === "false") await group.click();
  await page.locator(".tab-group").getByRole("tab", { name, exact: true }).click();
}

/** Select a node in the tree by the texts of the nodes on the way to it (a closed node on the way opens with its twisty);
 * a signal, which the tree does not show, is selected in the list of its frame, and the frame is left at its bit map. */
async function select(page: Page, ...labels: string[]): Promise<void> {
  for (const [i, label] of labels.entries()) {
    const row = tree(page).locator(".tree-row").filter({ has: page.getByText(label, { exact: false }) }).first();
    if (!(await row.count())) {
      if (!(await page.locator(".view-switch").count())) await page.keyboard.press("Escape");
      await page.locator(".view-switch button").nth(1).click();
      await page.locator(".node-editor tr.clickable").filter({ hasText: label }).first().click();
      continue;
    }
    await row.click();
    const twisty = row.locator(".twisty");
    if (i < labels.length - 1 && (await twisty.isVisible()) && (await twisty.getAttribute("aria-expanded")) === "false") await twisty.click();
  }
}

const field = (page: Page, label: string) => page.getByRole("textbox", { name: label });
// The sections of the form are open; a rare one (Multiplexing, Object dictionary) is folded while it is empty
async function openSection(page: Page, name: string): Promise<void> {
  const toggle = page.locator(".sec-toggle").filter({ hasText: name });
  await expect(page.locator(".insp .form-section").filter({ hasText: name })).toBeVisible();
  if ((await toggle.count()) && (await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
}

test.describe("a map opened by mapcan serve", () => {
  test.use({ files: { "minimal.yaml": "examples/minimal.yaml" }, open: "minimal.yaml" });

  test("a field edited in the form goes to the YAML, is saved, survives a reload and is undone", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state", "pressure");
    await expect(page.getByRole("heading", { name: "pressure Object" })).toBeVisible();

    await openSection(page, "Value");
    const factor = field(page, "Factor (scale)");
    await expect(factor).toHaveValue("0.01");
    await factor.fill("0.02");
    await factor.press("Enter");
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();

    await page.getByRole("button", { name: "YAML", exact: true }).click();
    await expect(page.locator(".yaml-editor textarea")).toHaveValue(/\n {16}factor: 0\.02\n/);
    await page.getByRole("button", { name: "Editor", exact: true }).click();

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    expect(readFileSync(join(editor.dir, "minimal.yaml"), "utf8")).toMatch(/\n {16}factor: 0\.02\n/);

    // A reload of the page keeps the server's undo history
    await page.reload();
    await expect(tree(page).getByText("Demo bus")).toBeVisible();
    await select(page, "Pump", "pump_state", "pressure");
    await openSection(page, "Value");
    await expect(field(page, "Factor (scale)")).toHaveValue("0.02");
    await page.getByRole("button", { name: "Undo (Ctrl+Z)" }).click();
    await expect(field(page, "Factor (scale)")).toHaveValue("0.01");
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  });

  test("the tree contains traffic and the frame table opens its objects", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state");
    await expect(tree(page).getByText("pressure", { exact: true })).toHaveCount(0);
    await view(page, "Objects");
    await page.locator(".node-editor tr.clickable").filter({ hasText: "pressure" }).click();
    await expect(page.getByRole("heading", { name: "pressure Object" })).toBeVisible();
  });

  test("the search counts what it finds, lists the objects under their frame and opens them", async ({ page, editor }) => {
    await openEditor(page, editor);
    const search = page.getByRole("searchbox");
    const status = tree(page).getByRole("status");
    await search.fill("pressure");
    await expect(status).toHaveText("1 found");
    await expect(tree(page).locator(".tree-row.match")).toHaveText(["pressure"]);
    await tree(page).getByRole("button", { name: "pressure" }).click();
    await expect(page.getByRole("heading", { name: "pressure Object" })).toBeVisible();
    await expect(tree(page).locator(".tree-row.hit.selected")).toHaveCount(1);
    await search.fill("nothing like that");
    await expect(status).toHaveText("no matches");
    // Without the search the tree has no objects again
    await search.fill("");
    await expect(status).toHaveCount(0);
    await expect(tree(page).getByText("pressure", { exact: true })).toHaveCount(0);
    await expect(tree(page).getByText("pump_state")).toBeVisible();
  });

  test("a value that cannot be is explained at its field and in the panel, until it is corrected", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state", "pressure");
    await openSection(page, "Value");
    const factor = field(page, "Factor (scale)");
    await factor.fill("0");
    await factor.press("Enter");
    await expect(page.locator(".field-msg.error")).toContainText("enter a nonzero scale");
    const message = page.locator(".diag-panel li.error");
    await expect(message).toContainText("enter a nonzero scale");
    await expect(message.locator(".path")).toHaveAttribute("title", "buses[0].devices[0].frames[0].signals[2].factor");
    await expect(page.locator(".diag-count.error")).toHaveText(/errors\s*1/);
    // The message leads to its field, from the keyboard as well: the section of the field opens
    await page.getByRole("button", { name: "Back to frame" }).click();
    await openSection(page, "General");
    await message.getByRole("button").press("Enter");
    await expect(factor).toBeFocused();
    await factor.fill("0.02");
    await factor.press("Enter");
    await expect(message).toHaveCount(0);
    await expect(page.getByText("Map is valid")).toBeVisible();
  });

  test("a new encoding starts with its own fields, and a bit field gets flags", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state", "pressure");
    const encoding = page.getByRole("combobox", { name: "Encoding" });
    await openSection(page, "Value");
    await expect(field(page, "Factor (scale)")).toHaveValue("0.01");

    // number → enum: factor, unit and range go with the former encoding
    await openSection(page, "General");
    await encoding.selectOption("enum");
    await expect(field(page, "Factor (scale)")).toHaveCount(0);
    await expect(page.getByLabel("Unit", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Values" })).toBeVisible();

    // enum → bitfield: the flags table, and a flag added from it
    await encoding.selectOption("bitfield");
    await page.getByRole("button", { name: "+ Field" }).click();
    await page.getByRole("button", { name: "YAML", exact: true }).click();
    const yaml = page.locator(".yaml-editor textarea");
    await expect(yaml).toHaveValue(/ {16}encoding: bitfield\n {16}byte: 2\n {16}byte_length: 2\n {16}flags:\n {18}- bit: 0\n/);
    await expect(yaml).not.toHaveValue(/factor: 0\.01|unit: bar/);
    // No conflicts left between the encoding and its fields
    await expect(page.getByText("Map is valid")).toBeVisible();
  });

  test("the bit layout adds signals on purpose only, and dims the others around the selected one", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state");
    const cell = (bit: number) => page.locator(`.bg-cell[data-bit="${bit}"]`);
    const yamlText = async () => {
      await page.getByRole("button", { name: "YAML", exact: true }).click();
      const text = await page.locator(".yaml-editor textarea").inputValue();
      await page.getByRole("button", { name: "Editor", exact: true }).click();
      return text;
    };
    const signals = (text: string) => (text.match(/^ {14}- name: /gm) ?? []).length;
    const before = signals(await yamlText());

    // A click on a free bit adds nothing
    await cell(60).click();
    expect(signals(await yamlText())).toBe(before);
    // A drag over two free bits adds a 2-bit signal, a double click a 1-bit one
    await cell(63).hover();
    await page.mouse.down();
    await cell(62).hover();
    await page.mouse.up();
    await expect(page.getByRole("heading", { name: /^object.* Object$/ })).toBeVisible();
    await select(page, "pump_state");
    await cell(60).dblclick();
    await expect.poll(async () => signals(await yamlText())).toBe(before + 2);

    // The selected signal keeps its color, the others are dimmed; there is no ring around it and no visible handles
    await select(page, "pressure");
    await expect(cell(16)).toHaveClass(/\bselected\b/);
    expect(await cell(16).evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    expect(await cell(16).evaluate((e) => getComputedStyle(e, "::after").content)).toBe("none");
    await expect(cell(32)).not.toHaveClass(/\bselected\b/);
    // dimmed by mixing the colour with the panel: an opacity per cell leaves seams between the cells at a fractional scale
    expect(await cell(32).evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    expect(await cell(32).evaluate((e) => e.getAttribute("style"))).toContain("color-mix");
    expect(await cell(16).evaluate((e) => e.getAttribute("style"))).not.toContain("color-mix");
    expect(await cell(16).locator(".grip").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  });

  test("the first click on a signal in the layout selects it, only the selected one is moved", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state");
    const cell = (bit: number) => page.locator(`.bg-cell[data-bit="${bit}"]`);
    const drag = async (from: number, to: number) => {
      await cell(from).hover();
      await page.mouse.down();
      await cell(to).hover();
      await page.mouse.up();
    };
    // temperature (byte 4) not selected: the drag only selects it
    await drag(33, 34);
    await expect(page.getByRole("heading", { name: /^temperature/ })).toBeVisible();
    await expect(cell(32)).toHaveClass(/\bselected\b/);
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    // selected: the same drag moves it by a bit
    await drag(33, 34);
    await expect(cell(33)).toHaveClass(/\bselected\b/);
    await expect(cell(32)).not.toHaveClass(/\bselected\b/);
  });

  test("Esc in a signal goes back to its frame, a field being typed in is written first", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state", "pressure");
    await field(page, "Identifier").fill("pressure_new");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: /^pump_state/ })).toBeVisible();
    await view(page, "Objects");
    await expect(page.locator(".node-editor tr.clickable").filter({ hasText: "pressure_new" })).toBeVisible();
    // Esc in a frame stays there
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: /^pump_state/ })).toBeVisible();
  });

  test("a name typed in the form goes to its own signal when another one is clicked in the layout", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state", "pressure");
    const name = field(page, "Identifier");
    await name.fill("pressure_new");
    await page.locator('.bg-cell[data-bit="32"]').click();
    await expect(page.getByRole("heading", { name: /^temperature/ })).toBeVisible();
    await page.getByRole("button", { name: "YAML", exact: true }).click();
    const yaml = page.locator(".yaml-editor textarea");
    await expect(yaml).toHaveValue(/- name: pressure_new\b/);
    await expect(yaml).toHaveValue(/- name: temperature\b/);
  });

  test("a signal has a page of its own without the data of the frame, and a way back (#165)", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state");
    const frame = page.getByRole("heading", { name: /^pump_state/ });
    const objects = page.locator(".view-switch");
    const labels = page.locator(".bitgrid .bg-label, .bitgrid .bg-field-label");
    await expect(frame).toContainText("0x1A1");
    await expect(objects).toBeVisible();
    await expect(page.locator(".frame-route")).toBeVisible();

    await page.locator('.bg-cell[data-bit="8"]').click();
    await expect(page.getByRole("heading", { name: "alarms Object" })).toBeVisible();
    await expect(frame).toHaveCount(0);
    await expect(objects).toHaveCount(0);
    await expect(page.locator(".frame-route")).toHaveCount(0);
    // Its own flags are there, the other signals are in the layout without their names
    await expect(page.getByRole("heading", { name: /^Bit field flags/ })).toBeVisible();
    await expect(labels.filter({ hasText: "sensor_state" })).toBeVisible();
    await expect(labels.filter({ hasText: /pressure|mode|speed/ })).toHaveCount(0);

    // From the keyboard a flag opens from its row, and Esc returns there
    const open = page.locator("tr").filter({ has: page.locator('input[value="dry_run"]') }).getByRole("button", { name: "Open" });
    await open.press("Enter");
    await expect(page.getByRole("heading", { name: "dry_run Flag" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(open).toBeFocused();
    // A flag goes back to its object, the object to its frame
    await page.locator('.bg-cell[data-bit="8"]').click();
    await expect(page.getByRole("heading", { name: "overheat Flag" })).toBeVisible();
    await page.getByRole("button", { name: "Back to object" }).last().click();
    await expect(page.getByRole("heading", { name: "alarms Object" })).toBeVisible();
    await page.getByRole("button", { name: "Back to frame" }).last().click();
    await expect(frame).toBeVisible();
    await expect(objects).toBeVisible();
    await expect(labels.filter({ hasText: "pressure" }).first()).toBeVisible();
  });

  test("the tip at the pointer names what is under it; the values of the selected object are in the heading and the form", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state");
    const facts = page.locator(".ne-head .facts");
    const tip = page.locator(".bit-peek");
    const cell = (bit: number) => page.locator(`.bg-cell[data-bit="${bit}"]`);
    // Nothing on the page moves when the pointer goes over the layout: the tip is beside it
    const place = async () => (await page.locator(".bitgrid-hint").boundingBox())!.y;
    const before = await place();
    await cell(45).hover();
    await expect(tip).toHaveText(/speed\s*bits 40–55 · 16 bits\s*number, unsigned · little-endian\s*bit 45 — byte 5, bit 5/);
    expect(await place()).toBe(before);
    await cell(60).hover();
    await expect(tip).toHaveText(/Free\s*bit 60 — byte 7, bit 4/);

    await cell(45).click();
    await expect(facts).toHaveText("bytes 5–6, bits 40–55, little-endian");
    await cell(8).click();
    await expect(facts).toHaveText("byte 1, bits 8–15");
    await cell(9).hover();
    await expect(tip).toContainText("alarms · dry_run");
    await cell(8).click();
    await expect(page.getByRole("heading", { name: "overheat Flag" })).toBeVisible();
    await expect(facts).toHaveText("byte 1, bit 8");
  });

  test("a page has one scrollbar, and the form scrolls with the layout", async ({ page, editor }) => {
    await page.setViewportSize({ width: 1280, height: 480 });
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state");
    const scrollers = () => page.locator(".content, .content *").evaluateAll((all) => all.filter((el) =>
      el.scrollHeight > el.clientHeight + 1 && ["auto", "scroll"].includes(getComputedStyle(el).overflowY)).map((el) => el.className));
    expect(await scrollers()).toEqual(["content"]);
    await view(page, "Objects");
    await page.locator(".node-editor tr.clickable").filter({ hasText: "pressure" }).click();
    await expect(page.getByRole("heading", { name: "pressure Object" })).toBeVisible();
    expect(await scrollers()).toEqual(["content"]);
    const tops = async () => Promise.all([".ne-main", ".ne-side"].map(async (s) => (await page.locator(s).boundingBox())!.y));
    const before = await tops();
    const by = await page.locator(".content").evaluate((e) => { e.scrollTop = e.scrollHeight; return e.scrollTop; });
    expect(by).toBeGreaterThan(0);
    const after = await tops();
    for (const i of [0, 1]) expect(Math.abs(before[i] - after[i] - by)).toBeLessThanOrEqual(1);
  });

  // In a narrow window the heading of the frame takes more lines than that of a signal; in a low one the page is scrolled
  for (const [width, height] of [[1280, 800], [900, 800], [1280, 480]]) {
    test(`selecting a signal in the layout does not move the layout: ${width}×${height}`, async ({ page, editor }) => {
      await page.setViewportSize({ width, height });
      await openEditor(page, editor);
      await select(page, "Pump", "pump_state");
      const cell = page.locator('.bg-cell[data-bit="33"]');
      await page.locator(".content").evaluate((e) => { e.scrollTop = 120; });
      await cell.scrollIntoViewIfNeeded();
      const before = (await cell.boundingBox())!;
      await page.mouse.click(before.x + 5, before.y + 5);
      await expect(page.getByRole("heading", { name: /^temperature/ })).toBeAttached();
      await expect.poll(async () => Math.abs((await cell.boundingBox())!.y - before.y)).toBeLessThanOrEqual(1);
    });
  }

  test("a signal opened from a scrolled list starts at the top; back in the frame the list is where it was", async ({ page, editor }) => {
    await page.setViewportSize({ width: 860, height: 300 });
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state");
    const content = page.locator(".content");
    const scroll = () => content.evaluate((e) => e.scrollTop);
    await view(page, "Objects");
    await page.locator(".node-editor tr.clickable").filter({ hasText: "counter" }).scrollIntoViewIfNeeded();
    const list = await scroll();
    expect(list).toBeGreaterThan(100);
    await page.locator(".node-editor tr.clickable").filter({ hasText: "counter" }).click();
    await expect(page.getByRole("button", { name: "Back to frame" })).toBeInViewport();
    expect(await scroll()).toBe(0);
    await page.getByRole("button", { name: "Back to frame" }).click();
    await expect.poll(scroll).toBe(list);
  });

  test("a frame names its sender in the heading line, in one size, and its form is open except for what it does not use", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state");
    const route = page.locator(".ne-head .frame-route");
    await expect(route).toHaveText(/Sender:\s*PMP\s*Pump.*Receivers:\s*none|Sender:\s*PMP.*Receivers:\s*none/);
    await expect(page.getByRole("textbox", { name: "Identifier" })).toBeVisible();
    await expect(page.getByLabel("Period, ms")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Description" })).toBeVisible();
    const looks = await page.locator(".ne-head :is(h2 span, .frame-route > *, .frame-route button)").evaluateAll((all) =>
      [...new Set(all.map((e) => { const c = getComputedStyle(e); return `${c.fontSize} ${c.fontFamily}`; }))]);
    expect(looks).toHaveLength(1);
    // The form is over the layout, and both are in view on a common screen
    expect((await page.locator(".insp").boundingBox())!.y).toBeLessThan((await page.locator(".bitgrid").boundingBox())!.y);
    await page.setViewportSize({ width: 1920, height: 950 });
    await expect(page.locator(".insp")).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".bitgrid")).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".sec-toggle")).toHaveCount(1);
    const mux = page.locator(".sec-toggle").filter({ hasText: "Multiplexing" });
    await expect(mux).toHaveAttribute("aria-expanded", "false");
    await expect(mux).toContainText("off");
    await route.getByRole("button").click();
    await expect(page.locator(".node-editor h2")).toContainText("Pump");
  });

  test("a device shows its exchange as one list under its form", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump");
    const table = page.locator("table.exchange");
    await expect(table.locator("tr.grp.tx")).toContainText("Transmits");
    await expect(table.locator("tr.grp.rx")).toContainText("Receives");
    await expect(page.locator(".card.insp .insp-title")).toContainText("Properties");
    expect((await page.locator(".insp").boundingBox())!.y).toBeLessThan((await table.boundingBox())!.y);
    // The frame opens from its row
    await table.locator("tr.clickable").first().click();
    await expect(page.getByRole("heading", { name: /^pump_state/ })).toBeVisible();
  });

  test("the document has an overview with its form and a PDF template tab; an empty history says what it is for", async ({ page, editor }) => {
    await openEditor(page, editor);
    await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".card.insp .insp-title")).toContainText("Properties");
    await expect(page.getByRole("heading", { name: "Buses" })).toBeVisible();
    await page.getByRole("tab", { name: "PDF template" }).click();
    await expect(page.getByText("Company logo")).toBeVisible();
    await expect(page.locator(".card.insp")).toHaveCount(0);
    await page.getByRole("tab", { name: "Overview" }).click();
    await page.getByRole("button", { name: "Open history" }).click();
    await expect(page.getByRole("heading", { name: "No revisions yet" })).toBeVisible();
    await page.getByRole("button", { name: "+ First entry" }).click();
    // The new entry opens; back in the history it is the first stop of the timeline
    await expect(page.locator(".node-editor h2")).toHaveText("0.1.0");
    await tree(page).getByText("Revision history").click();
    await expect(page.locator(".timeline .tl-entry")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "+ Entry" })).toBeVisible();
  });

  test("the multiplexing of a frame is set in the frame: its selector among its signals (#149)", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state");
    await openSection(page, "Multiplexing");
    const selector = page.getByRole("combobox", { name: /Selector \(mux\)/ });
    await expect(selector).toHaveValue("");
    // Only what has a value table: the enum and the field of the bit field, not the numbers
    await expect(selector.locator("option")).toHaveText(["off — no multiplexing", "mode", "alarms · sensor_state"]);
    await selector.selectOption({ label: "mode" });
    await expect(page.locator(".mux-bar")).toContainText("mode");
    // The selector is not chosen in the signal form any more; a switched signal names its selector values there
    await select(page, "pump_state", "pressure");
    await expect(page.getByRole("checkbox", { name: /mux selector/ })).toHaveCount(0);
    await openSection(page, "Multiplexing");
    const mux = field(page, "mux (selector values)");
    await mux.fill("1");
    await mux.press("Enter");
    await page.getByRole("button", { name: "YAML", exact: true }).click();
    await expect(page.locator(".yaml-editor textarea")).toHaveValue(/multiplexer: true[\s\S]*mux: 1/);
    await page.getByRole("button", { name: "Editor", exact: true }).click();

    // Off: after a question, the selector values of the signals go too
    await select(page, "pump_state");
    await openSection(page, "Multiplexing");
    await selector.selectOption("");
    await page.getByRole("button", { name: "Turn off" }).click();
    await page.getByRole("button", { name: "YAML", exact: true }).click();
    await expect(page.locator(".yaml-editor textarea")).not.toHaveValue(/multiplexer|mux:/);
  });

  test("flags of a bit field move by dragging in the layout and together from the table (#150)", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state", "alarms");
    const yaml = async () => {
      await page.getByRole("button", { name: "YAML", exact: true }).click();
      const text = await page.locator(".yaml-editor textarea").inputValue();
      await page.getByRole("button", { name: "Editor", exact: true }).click();
      return text;
    };
    // All flags one bit higher, in one step
    await page.getByRole("checkbox", { name: "Tick all flags" }).check();
    await page.getByRole("button", { name: "bit +1" }).click();
    await expect.poll(yaml).toMatch(/name: overheat, bit: 1[\s\S]*name: dry_run, bit: 2[\s\S]*name: sensor_state, bit: 5/);

    // In the layout (alarms is byte 1): a click selects a flag, a drag moves the selected one
    const cell = (bit: number) => page.locator(`.bg-cell[data-bit="${bit}"]`);
    await cell(9).click();
    await expect(page.getByRole("heading", { name: "overheat Flag" })).toBeVisible();
    await cell(9).hover();
    await page.mouse.down();
    await cell(12).hover();
    await page.mouse.up();
    await expect.poll(yaml).toMatch(/name: overheat, bit: 4/);
    // Over another flag it does not go
    await cell(12).hover();
    await page.mouse.down();
    await cell(13).hover();
    await page.mouse.up();
    await expect.poll(yaml).toMatch(/name: overheat, bit: 4/);
  });

  test("the export preview renders the map", async ({ page, editor }) => {
    await openEditor(page, editor);
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("button", { name: "Markdown", exact: false }).click();
    await expect(page.locator(".md-preview")).toContainText("pump_state");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("button", { name: "HTML", exact: false }).click();
    await expect(page.frameLocator(".preview-frame").getByText("pump_state").first()).toBeVisible();
  });

  test("a narrow window keeps the bar in one row; what it leaves out is in the menus", async ({ page, editor }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    await openEditor(page, editor);
    const bar = page.locator(".topbar");
    await expect(page.getByRole("button", { name: "Undo (Ctrl+Z)" })).toBeHidden();
    expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await bar.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(bar.getByRole("button", { name: /^Undo/ })).toBeVisible();
    await bar.getByRole("button", { name: "View", exact: true }).click();
    await expect(bar.getByRole("menuitemradio", { name: "YAML" })).toBeVisible();
    await bar.getByRole("button", { name: "Export", exact: true }).click();
    await expect(page.getByRole("button", { name: "Markdown", exact: false })).toBeInViewport({ ratio: 1 });
  });

  // Every action of the bar, wherever it is: a change of the menus must not lose one
  test("the menus have every action", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump", "pump_state");
    const bar = page.locator(".topbar");
    const menus: Record<string, string[]> = {
      File: ["New map…", "Open…", "Import DBC…", "Save", "Save as…", "Reload from disk", "Close map", "minimal.yaml"],
      Edit: ["Undo", "Redo", "Duplicate", "Delete", "Find in the map", "Author profile…"],
      View: ["Editor", "YAML", "System", "Light", "Dark"],
      Git: ["Compare versions…"],
      Export: ["PDF", "HTML", "Markdown", "Excel", "DBC", "EDS", "C code", "Python module"],
      Help: ["Documentation", "What's new", "Report an issue"],
    };
    await bar.getByRole("button", { name: "File", exact: true }).click();
    for (const [menu, rows] of Object.entries(menus)) {
      await bar.getByRole("button", { name: menu, exact: menu !== "Git" }).first().hover();       // an open menu follows the pointer
      for (const row of rows) await expect(bar.locator(".dropdown .dd-icon").filter({ hasText: row }).first(), `${menu}: ${row}`).toBeVisible();
    }
    // The theme and the actions on the node of the page
    await bar.getByRole("button", { name: "View", exact: true }).hover();
    await bar.getByRole("menuitemradio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await bar.getByRole("button", { name: "Edit", exact: true }).hover();
    await bar.getByRole("button", { name: "Duplicate" }).click();
    await expect(tree(page).locator(".tree-row").filter({ hasText: "pump_state" })).toHaveCount(2);
    await bar.getByRole("button", { name: "Edit", exact: true }).click();
    await bar.getByRole("button", { name: /^Undo\b.*Ctrl\+Z$/ }).click();
    await expect(tree(page).locator(".tree-row").filter({ hasText: "pump_state" })).toHaveCount(1);
    await bar.getByRole("button", { name: "Edit", exact: true }).click();
    await bar.getByRole("button", { name: "Find in the map" }).click();
    await expect(page.getByRole("searchbox")).toBeFocused();
  });
});

test.describe("the rows of the tree", () => {
  test.use({ files: { "vehicle-can.yaml": "examples/vehicle-can.yaml" }, open: "vehicle-can.yaml" });

  test("are one line of one height, with the identifier in full at the right edge", async ({ page, editor }) => {
    await page.setViewportSize({ width: 1000, height: 1000 });
    await openEditor(page, editor);
    await select(page, "Powertrain bus", "Battery management system");
    const rows = tree(page).locator(".tree-row");
    expect(await rows.count()).toBeGreaterThan(5);
    expect(new Set(await rows.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height)))).toEqual(new Set([24]));
    const ids = tree(page).locator(".tree-row .tsub");
    expect(new Set(await ids.evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().right)))).size).toBe(1);
    expect(await ids.evaluateAll((all) => all.every((el) => el.scrollWidth <= el.clientWidth))).toBe(true);
    // What the row leaves out is in its tooltip
    await expect(rows.filter({ hasText: "Powertrain bus" })).toHaveAttribute("title", /kbit\/s\nDevices: \d/);
    await expect(rows.filter({ hasText: "Battery management system" }).first()).toHaveAttribute("title", /BMS \| Battery management system\nFrames: \d/);
  });
});

test.describe("a map with a long file name, and a newer version of mapcan", () => {
  const name = "traction-inverter-and-battery-interface-2026.yaml";
  test.use({ files: { [name]: "examples/minimal.yaml" }, open: name });

  for (const width of [1000, 1280]) {
    test(`the main actions have words in one row, and an edit does not move them: ${width}`, async ({ page, editor }) => {
      await page.route("**/api/update", (route) => route.fulfill({
        json: { newer: true, latest: "99.0.0", current: "0.0.0", url: "", kind: "manual", can_apply: false, state: "idle", progress: 0 } }));
      await page.setViewportSize({ width, height: 800 });
      await openEditor(page, editor);
      const bar = page.locator(".topbar");
      const actions = ["File", "Export", "Save"].map((label) => bar.getByRole("button", { name: label, exact: true }));
      for (const action of actions) await expect(action).toBeVisible();
      await expect(bar.getByRole("button", { name: /^Git/ })).toBeVisible();
      await expect(bar.locator(".pill.update")).toBeVisible();
      expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

      const places = () => bar.locator("button:not(.dropdown *):visible").evaluateAll((all) => all.map((b) => Math.round(b.getBoundingClientRect().x)));
      await expect(bar.getByText("offline")).toHaveCount(0);
      await expect(page).toHaveTitle(`${name} — mapcan`);
      const before = await places();
      // In one row: nothing overlaps
      expect(before).toEqual([...before].sort((a, b) => a - b));
      await expect(bar.getByText("Not saved")).toBeHidden();
      await select(page, "Pump");
      await field(page, "Abbreviation").fill("PU");
      await field(page, "Abbreviation").press("Enter");
      await expect(bar.getByText("Not saved")).toBeVisible();
      expect(await places()).toEqual(before);
    });
  }
});

test.describe("a long file name in a narrow window", () => {
  const name = "traction-inverter-and-battery-interface-2026.yaml";
  test.use({ files: { [name]: "examples/minimal.yaml" }, open: name });

  test("nothing in the bar overlaps", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Pump");
    await field(page, "Abbreviation").fill("PU");
    await field(page, "Abbreviation").press("Enter");
    const bar = page.locator(".topbar");
    await expect(bar.getByText("Not saved")).toBeVisible();
    for (const width of [999, 800, 681, 680, 601, 600, 420, 360]) {
      await page.setViewportSize({ width, height: 800 });
      const overlap = () => bar.locator("button:visible, .docfile .nm:visible, .state:visible").evaluateAll((all) => {
        const boxes = all.map((el) => el.getBoundingClientRect());
        return Math.max(...boxes.slice(1).map((box, i) => boxes[i].right - box.left));
      });
      await expect.poll(overlap, { message: `${width}px` }).toBeLessThanOrEqual(0);
    }
  });
});

test.describe("the keys of menus, tabs and dialogs", () => {
  test.use({ files: { "canopen-node.yaml": "examples/canopen-node.yaml" }, open: "canopen-node.yaml" });

  test("a menu opens at its first row, goes with the arrows, and Esc closes it alone", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Traction drive", "drive_status");
    const heading = page.locator(".node-editor h2");
    await view(page, "Objects");
    await page.locator(".node-editor tr.clickable").filter({ hasText: "Statusword" }).first().click();
    await expect(heading).toContainText("Statusword");
    const file = page.getByRole("button", { name: "File", exact: true });
    await file.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "New map…" })).toBeFocused();
    // Left and Right go through the menus of the bar
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("link", { name: "Documentation" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("button", { name: "New map…" })).toBeFocused();
    const open = page.locator(".dropdown").getByRole("button", { name: /^Open/ });
    for (let i = 0; i < 4 && !(await open.and(page.locator(":focus")).count()); i++) await page.keyboard.press("ArrowDown");
    await expect(open).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("button", { name: "New map…" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(".dropdown")).toHaveCount(0);
    await expect(file).toBeFocused();
    await expect(heading).toContainText("Statusword");                       // the page did not take the Esc
  });

  test("a dialog keeps Tab inside and gives the focus back to its button", async ({ page, editor }) => {
    await openEditor(page, editor);
    await page.locator(".avatar-btn").click();
    const dialog = page.getByRole("dialog", { name: "Author profile" });
    await expect(dialog.getByRole("textbox").first()).toBeFocused();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press(i < 4 ? "Tab" : "Shift+Tab");
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".avatar-btn")).toBeFocused();
  });

  test("the structures are a group of tabs, mirrored: it opens to the left, the first one beside its name", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Drive bus");
    const group = page.locator(".group-name");
    const tabs = page.locator(".tab-group [role=tab]");
    await expect(tabs).toHaveCount(0);
    await group.click();
    await expect(tabs).toHaveText(["EEC", "States", "Objects"]);
    // Every cross is before its name, the + is before the tabs, the name of the group is at the right edge
    const x = async (selector: string) => (await page.locator(selector).last().boundingBox())!.x;
    expect(await x(".tab-group .menu")).toBeLessThan(await x(".tab-group .tab-x"));
    expect(await x(".tab-group [role=tab]")).toBeLessThan(await x(".group-name"));
    expect(await tabs.last().evaluate((el) => el.firstElementChild!.className)).toContain("tab-x");
    // The arrows go through the tabs of the group; it stays open on another device
    await tabs.last().click();
    await expect(page.locator(".od-table").first()).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { name: "States" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tab", { name: "States" })).toBeFocused();
    await select(page, "Traction drive");
    await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    await expect(tabs).toHaveCount(3);
    // Closed with a structure open: back at the overview
    await page.getByRole("tab", { name: "States" }).click();
    await group.click();
    await expect(tabs).toHaveCount(0);
    await expect(page.locator("table.exchange")).toBeVisible();
  });

  test("a structure is added with the + of the group and removed with the cross of its tab or Delete", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Traction drive");
    await page.locator(".group-name").click();
    const tab = (name: string) => page.getByRole("tab", { name, exact: true });
    const plus = page.getByRole("button", { name: "Add a structure" });
    const form = page.locator(".structure-new");
    // Esc and a press outside close the form; it does not follow to another node
    await plus.click();
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
    await plus.click();
    await page.locator(".insp-title").click();
    await expect(form).toHaveCount(0);
    for (const remove of ["cross", "key"]) {
      await plus.click();
      await form.getByRole("combobox", { name: "Identifier" }).fill("modes");
      await form.getByRole("button", { name: "Add", exact: true }).click();
      await expect(tab("modes")).toHaveAttribute("aria-selected", "true");
      if (remove === "cross") await tab("modes").locator(".tab-x").click();
      else await tab("modes").press("Delete");
      await expect(tab("modes")).toHaveCount(0);
      await expect(tab("Overview")).toHaveAttribute("aria-selected", "true");
    }
    await expect(page.locator(".node-editor h2")).toContainText("Traction drive");
  });

  test("the menu of a node in the tree duplicates and deletes it, from the mouse and from the keyboard", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Traction drive");
    const row = (name: string) => tree(page).locator(".tree-row:not(.link)").filter({ hasText: name });
    const menu = page.locator(".dropdown.context");
    // The open page has no buttons for it
    await expect(page.locator(".ne-actions button")).toHaveCount(0);
    await row("drive_measurements").click({ button: "right" });
    await expect(page.locator(".node-editor h2")).toContainText("Traction drive");      // the page stays
    await menu.getByRole("menuitem", { name: "Duplicate" }).click();
    await expect(menu).toHaveCount(0);
    await expect(row("drive_measurements_copy")).toHaveCount(1);
    await row("drive_measurements_copy").locator(".node-link").focus();
    await page.keyboard.press("Shift+F10");
    await expect(menu.getByRole("menuitem", { name: "Duplicate" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(row("drive_measurements_copy").locator(".node-link")).toBeFocused();
    await page.keyboard.press("Shift+F10");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(row("drive_measurements_copy")).toHaveCount(0);
    // A frame of another device: only the link to it goes
    const link = tree(page).locator(".tree-row.link").filter({ hasText: "drive_status" });
    await select(page, "Vehicle controller");
    await link.click({ button: "right" });
    await expect(menu.getByRole("menuitem")).toHaveText(["Stop receiving"]);
    await menu.getByRole("menuitem").click();
    await expect(link).toHaveCount(0);
    await expect(row("drive_status")).toHaveCount(1);
    // The document has no menu
    await tree(page).locator(".tree-row").first().click({ button: "right" });
    await expect(menu).toHaveCount(0);
  });

  test("the frames of a device are in the tree without group rows, the sent ones first", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Traction drive");
    const dirs = await tree(page).locator(".tree-row .ticon.frame").evaluateAll((all) => all.map((x) => (x.classList.contains("rx") ? "rx" : "tx")));
    expect(dirs).toContain("tx");
    expect(dirs).toContain("rx");
    expect(dirs).toEqual([...dirs].sort().reverse());
    await expect(tree(page).getByText(/^(Transmits|Receives)$/)).toHaveCount(0);
  });
});

test.describe("a CANopen map with frames of other devices", () => {
  test.use({ files: { "canopen-node.yaml": "examples/canopen-node.yaml" }, open: "canopen-node.yaml" });

  test("a CAN ID finds the frame at its sender and the link at its receiver, which says what it is", async ({ page, editor }) => {
    await openEditor(page, editor);
    await page.getByRole("searchbox").fill("0x185");
    await expect(tree(page).getByRole("status")).toHaveText("2 found");
    await expect(tree(page).locator(".tree-row.match")).toHaveCount(2);
    const link = tree(page).locator(".tree-row.link.match");
    await expect(link.getByRole("img", { name: "receiver link" })).toBeVisible();
    await expect(link).toHaveAttribute("title", /Receives the frame from/);
  });

  /** Tab until the control with this name has the focus. */
  async function tabTo(page: Page, name: string): Promise<void> {
    const target = page.getByRole("button", { name, exact: true }).and(page.locator(":focus"));
    for (let i = 0; i < 40 && !(await target.count()); i++) await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
  }

  test("without a mouse: from the search to a frame, its object and back, through a receiver's link too", async ({ page, editor }) => {
    await openEditor(page, editor);
    const heading = page.locator(".node-editor h2");
    for (const [frame, selected] of [["drive_status", ":not(.link)"], ["Traction drive, drive_status", ".link"]]) {
      await page.getByRole("searchbox").fill("0x185");
      await tabTo(page, frame);
      await page.keyboard.press("Enter");
      await expect(heading).toContainText("drive_status");
      await expect(heading).toBeFocused();
      if (selected === ":not(.link)") await view(page, "Objects");      // the choice is remembered
      await tabTo(page, "Statusword");
      await page.keyboard.press("Space");
      await expect(heading).toContainText("Statusword");
      await expect(heading).toBeFocused();
      // Back at the object in the list, and at the same row of the tree
      await page.keyboard.press("Escape");
      await expect(heading).toContainText("drive_status");
      await expect(page.locator(".node-editor").getByRole("button", { name: "Statusword" })).toBeFocused();
      await expect(tree(page).locator(".tree-row.selected")).toHaveCount(1);
      await expect(tree(page).locator(`.tree-row.selected${selected}`)).toHaveCount(1);
    }
    await page.locator(".frame-route").getByRole("button", { name: "Traction drive" }).press("Enter");
    await expect(heading).toContainText("Traction drive");
    await expect(heading).toBeFocused();
  });

  test("Delete removes the selected node, not while the focus is on another one", async ({ page, editor }) => {
    await openEditor(page, editor);
    await page.getByRole("searchbox").fill("0x185");
    await tabTo(page, "drive_status");
    await page.keyboard.press("Enter");
    await view(page, "Objects");
    await tabTo(page, "Statusword");
    await page.keyboard.press("Delete");
    await expect(page.locator(".toast")).toContainText("press Enter to open this one first");
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await page.keyboard.press("Enter");
    await expect(page.locator(".node-editor h2")).toContainText("Statusword");
    await page.keyboard.press("Delete");
    await expect(page.locator(".node-editor h2")).toContainText("drive_status");
    await expect(page.locator(".node-editor").getByRole("button", { name: "Statusword" })).toHaveCount(0);
    // With the mouse the focus left on a name in the tree does not matter
    await view(page, "Grid");
    await tree(page).getByRole("button", { name: "drive_status", exact: true }).click();
    await page.locator('.bg-cell[data-bit="16"]').click();
    await expect(page.locator(".node-editor h2")).toContainText("Velocity actual value");
    await page.keyboard.press("Delete");
    await view(page, "Objects");
    await expect(page.locator(".node-editor").getByRole("button", { name: "Velocity actual value" })).toHaveCount(0);
  });
});

test.describe("a map with floats of implied length", () => {
  test.use({ files: { "vehicle-can.yaml": "examples/vehicle-can.yaml" }, open: "vehicle-can.yaml" });

  test("a switched signal is shown with the signals sent together with it, whatever selector value the frame shows (#165)", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "BMS", "bms_cells");
    await page.locator(".mux-bar").getByRole("button", { name: "CELLS_1_3" }).click();
    await view(page, "Signals");
    await page.locator(".node-editor tr.clickable").filter({ hasText: "cell_4" }).click();
    await expect(page.locator(".bitgrid .bg-label.mine").first()).toHaveText("cell_4");
    await expect(page.locator(".mux-bar")).toHaveCount(0);
    // The choice made in the frame is still there
    await page.getByRole("button", { name: "Back to frame" }).click();
    await view(page, "Grid");
    await expect(page.locator(".mux-bar").getByRole("button", { name: "CELLS_1_3" })).toHaveAttribute("aria-pressed", "true");
  });

  test("back from a signal of a long frame, its list is where it was", async ({ page, editor }) => {
    await page.setViewportSize({ width: 860, height: 300 });
    await openEditor(page, editor);
    await page.getByRole("searchbox").fill("log_record");
    await tree(page).getByRole("button", { name: "log_record" }).click();
    await view(page, "Signals");
    const payload = page.locator(".node-editor table.list").getByRole("button", { name: "payload" });
    const scroll = () => page.locator(".content").evaluate((e) => e.scrollTop);
    await payload.scrollIntoViewIfNeeded();
    const at = await scroll();
    expect(at).toBeGreaterThan(100);
    await payload.click();
    await expect(page.locator(".node-editor h2")).toContainText("payload");
    await page.locator(".content").evaluate((e) => { e.scrollTop = 420; });
    await page.locator(".layout-head").getByRole("button", { name: "Back to frame" }).click();
    await expect(page.locator(".node-editor h2")).toContainText("log_record");
    await expect.poll(scroll).toBe(at);
  });

  test("the way back shows in the heading of a scrolled layout, and a drag in a scrolled layout does not move it", async ({ page, editor }) => {
    await page.setViewportSize({ width: 1440, height: 800 });
    await openEditor(page, editor);
    await page.getByRole("searchbox").fill("payload");
    await tree(page).getByRole("button", { name: "payload" }).click();
    await expect(page.locator(".insp-title")).toBeInViewport();
    await expect(page.locator(".jumps button:visible")).toHaveCount(0);
    await page.setViewportSize({ width: 900, height: 800 });
    await page.locator(".content").evaluate((e) => { e.scrollTop = 420; });
    await expect(page.locator(".layout-head").getByRole("button", { name: "Back to frame" })).toBeVisible();
    const cell = (bit: number) => page.locator(`.bg-cell[data-bit="${bit}"]`);
    await cell(136).scrollIntoViewIfNeeded();
    const y = async () => (await cell(136).boundingBox())!.y;
    const before = await y();
    await cell(120).hover();
    await page.mouse.down();
    await cell(136).hover();
    expect(await y()).toBe(before);
    await page.mouse.up();
    await expect(cell(136)).toHaveClass(/\bselected\b/);
    expect(await y()).toBe(before);
    // The page itself never scrolls, only its content
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBe(0);
  });

  test("a float changed to an enum keeps its position and the layouts stay", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "BMS", "bms_status", "pack_voltage");
    await page.getByRole("combobox", { name: "Encoding" }).selectOption("enum");
    await expect(page.getByText("Map is valid")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Position in the frame" })).toBeVisible();
    await expect(page.getByLabel("Length, bits")).toHaveValue("32");
    await page.getByRole("combobox", { name: "Encoding" }).selectOption("number");
    await expect(page.getByLabel("Length, bits")).toHaveValue("32");
    await expect(page.getByText("Map is valid")).toBeVisible();
  });
});

test.describe("a map with a table of value_tables in an included file", () => {
  test.use({ files: { "tractor.yaml": "examples/tractor/tractor.yaml",
                      "powertrain.yaml": "examples/tractor/powertrain.yaml" }, open: "tractor.yaml" });

  test("a signal shows the values of its named table, which opens in the YAML tab (#143)", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Cab controller", "Cab controls", "PTO request");
    const card = page.locator("section.card", { hasText: "Values from table “switch_states”" });
    await expect(card).toBeVisible();
    // The values come from powertrain.yaml, read-only
    for (const name of ["OFF", "ON", "ERROR", "NOT_AVAILABLE"]) {
      await expect(card.locator(`input[value="${name}"]`)).toBeVisible();
    }
    await expect(card.locator("input").first()).toHaveAttribute("readonly", "");
    await expect(card.getByRole("button", { name: "+ Value" })).toHaveCount(0);
    await expect(card).toContainText("used by signals and flags: 3");
    await card.getByRole("button", { name: "Open in YAML" }).click();
    await expect(page.locator(".gutter .in-node, textarea").first()).toBeVisible();
    // The YAML tab opens on the included file: it is the selected one in the file picker
    await expect(page.getByRole("combobox").filter({ has: page.locator('option[value="powertrain.yaml"]') })).toHaveValue("powertrain.yaml");
  });
});

test.describe("the start screen", () => {
  test("an example is copied to the working folder and opens", async ({ page, editor }) => {
    await page.goto(editor.url);
    await page.getByRole("button", { name: "Minimal" }).click();
    await expect(page.getByRole("heading", { name: "Save a copy of the example" })).toBeVisible();
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByText("Validation").first()).toBeVisible();
    await expect(tree(page).getByText("Demo bus")).toBeVisible();
    expect(readFileSync(join(editor.dir, "minimal.yaml"), "utf8")).toContain("name: pump_state");
  });

  test("a map is opened in the file dialog, and a validation message selects its node", async ({ page, editor }) => {
    const broken = readFileSync(join(repo, "examples", "minimal.yaml"), "utf8").replace("factor: 0.01\n", "factor: 0,01\n");
    writeFileSync(join(editor.dir, "broken.yaml"), broken);
    await page.goto(editor.url);
    await page.getByRole("button", { name: /^Open/ }).click();
    await page.getByText("broken.yaml").dblclick();
    const message = page.locator(".diag-panel li.error").filter({ hasText: "number-comma" });
    await expect(message).toBeVisible();
    await message.click();
    await expect(page.getByRole("heading", { name: "pressure Object" })).toBeVisible();
  });

  test("a message of a frame is on its closed device, and on the frame when the device is open", async ({ page, editor }) => {
    const broken = readFileSync(join(repo, "examples", "minimal.yaml"), "utf8").replace("factor: 0.01\n", "factor: 0,01\n");
    writeFileSync(join(editor.dir, "broken.yaml"), broken);
    await page.goto(editor.url);
    await page.getByRole("button", { name: /^Open/ }).click();
    await page.getByText("broken.yaml").dblclick();
    await expect(page.locator(".diag-panel li.error").first()).toBeVisible();
    const device = tree(page).locator(".tree-row", { hasText: "Pump" }).first();
    await expect(device.locator(".tbadge.error.nested")).toBeVisible();       // the device is closed: the frame's message is on it
    await device.click();
    await expect(tree(page).locator(".tree-row:has(.ticon.frame) .tbadge.error")).toBeVisible();
    await expect(device.locator(".tbadge")).toHaveCount(0);
  });

  test("a DBC file is imported as a map next to it (#128)", async ({ page, editor }) => {
    execFileSync(mapcan, ["export", "dbc", join(repo, "examples", "minimal.yaml"), "-o", join(editor.dir, "demo.dbc")]);
    await page.goto(editor.url);
    await page.getByRole("button", { name: /^Import DBC/ }).click();
    await expect(page.getByRole("heading", { name: "Import DBC" })).toBeVisible();
    await page.getByText("demo.dbc").click();
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const warnings = page.getByRole("heading", { name: "Imported with warnings" });
    await expect(warnings.or(page.getByText("Validation").first())).toBeVisible();
    if (await warnings.isVisible()) await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(tree(page).getByText("Pump", { exact: true })).toBeVisible();
    expect(existsSync(join(editor.dir, "demo.yaml"))).toBe(true);
  });
});

test.describe("the object dictionary of a CANopen bus and its devices (#151)", () => {
  test.use({ files: { "od.yaml": "tests/data/canopen-od.yaml" }, open: "od.yaml" });

  const indices = async (page: Page) => (await page.locator(".od-table tr.od-obj td:nth-child(2)").allTextContents()).map((s) => s.split(":")[0]);

  test("SDO uses the shared bit grid and offers descriptions without editable properties", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Drive", "drive_sdo_rx");
    await expect(page.locator(".sdo-structure .bitgrid")).toBeVisible();
    await expect(page.locator(".sdo-structure .bg-lock")).toHaveCount(4);
    await expect(page.locator(".node-editor .form-rows")).toHaveCount(0);
    await expect(page.locator(".sdo-structure")).toContainText("SDO transfers the objects described");
    await page.locator(".sdo-structure .bg-cell").first().click();
    await expect(page.locator(".sdo-details")).toContainText("WRITE_4_BYTES");
    await page.locator(".sdo-structure .bg-cell").nth(8).click();
    await expect(page.locator(".sdo-details")).toContainText("16-bit index");
    await expect(page.locator(".sdo-details input, .sdo-details select")).toHaveCount(0);
  });

  test("the SDO frames of a device go with Disable SDO and come back with Enable SDO", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Drive");
    const yaml = async () => {
      await page.getByRole("button", { name: "YAML", exact: true }).click();
      const text = await page.locator(".yaml-editor textarea").inputValue();
      await page.getByRole("button", { name: "Editor", exact: true }).click();
      return text;
    };
    await page.getByRole("button", { name: "Disable SDO", exact: true }).click();
    await expect.poll(yaml).toMatch(/sdo_enabled: false/);
    expect(await yaml()).not.toMatch(/canopen: sdo_/);
    await page.getByRole("button", { name: "Enable SDO", exact: true }).click();
    await expect.poll(yaml).toMatch(/canopen: sdo_rx[\s\S]*canopen: sdo_tx/);
    expect(await yaml()).not.toMatch(/sdo_enabled/);
  });

  test("object kind is changed in the dictionary independently of data type", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Drive");
    await openStructure(page, "Objects");
    const row = page.locator("tr.od-obj").filter({ has: page.locator(".od-name", { hasText: /^map_version$/ }) });
    await expect(row.locator("td").nth(1)).toHaveText("0x2000:00");
    await row.getByRole("combobox", { name: "Object type" }).selectOption("record");
    await expect(row.getByRole("combobox", { name: "Object type" })).toHaveValue("record");
    await expect(page.locator("tr.od-entry").first().locator("td").nth(1)).toHaveText("0x2000:01");
    await row.getByRole("combobox", { name: "Object type" }).selectOption("var");
    await row.locator(".od-name").click();
    const type = page.getByRole("combobox", { name: /Data type/ });
    await expect(type).toHaveValue("unsigned8");
    await expect(type.locator('option[value="array"], option[value="record"]')).toHaveCount(0);
  });
  const area = (page: Page, title: string) => page.locator("tbody").filter({ has: page.locator("tr.od-area", { hasText: title }) });

  test("an object of the dictionary opens from the keyboard, and Esc returns to its name", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Drive");
    await openStructure(page, "Objects");
    const name = page.locator(".od-table button.od-name").first();
    const label = (await name.textContent())!;
    await name.press("Enter");
    await expect(page.locator(".node-editor h2")).toContainText(label);
    await page.keyboard.press("Escape");
    await expect(page.locator(".od-table button.od-name").first()).toBeFocused();
  });

  test("the bus lists its objects under the headings of the index areas, the standard ones with a tick", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Bus");
    await openStructure(page, "Objects");
    await expect(page.getByRole("heading", { name: /^Bus/ })).toBeVisible();
    await expect.poll(() => indices(page)).toEqual(["0x100A", "0x1018", "0x2000"]);
    await expect(page.locator("tr.od-area").filter({ hasText: "Manufacturer area" })).toBeVisible();
    // A standard object not in the map: its tick puts it there
    await page.getByRole("checkbox", { name: "Include device_type in the map" }).check();
    await expect.poll(() => indices(page)).toEqual(["0x1000", "0x100A", "0x1018", "0x2000"]);
    // An area folds under its heading
    await page.locator("tr.od-area").filter({ hasText: "Communication profile" }).click();
    await expect.poll(() => indices(page)).toEqual(["0x2000"]);
    // The + of an area adds an object at its first free index; a click on it opens its form
    await area(page, "Standardized device profiles").getByRole("button", { name: "New object" }).click();
    await expect.poll(() => indices(page)).toEqual(["0x2000", "0x6000"]);
    await page.locator(".od-table .od-name", { hasText: /^object$/ }).click();
    await expect(page.getByRole("heading", { name: /^object/ })).toBeVisible();
    await expect(page.getByRole("combobox", { name: /Data type/ })).toHaveValue("unsigned8");
  });

  test("new indices avoid inherited and device objects in either order (#155)", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Drive");
    await openStructure(page, "Objects");
    await area(page, "Manufacturer area").getByRole("button", { name: "New object" }).click();
    await expect.poll(() => indices(page)).toEqual(["0x100A", "0x1018", "0x2000", "0x2001", "0x2100"]);
    await select(page, "Bus");
    await openStructure(page, "Objects");
    await area(page, "Manufacturer area").getByRole("button", { name: "New object" }).click();
    await expect.poll(() => indices(page)).toEqual(["0x100A", "0x1018", "0x2000", "0x2002"]);
    await select(page, "Drive");
    await openStructure(page, "Objects");
    await area(page, "Manufacturer area").getByRole("button", { name: "New object" }).click();
    await expect.poll(() => indices(page)).toEqual(["0x100A", "0x1018", "0x2000", "0x2001", "0x2002", "0x2003", "0x2100"]);
  });

  test("a device has its manufacturer area with the bus's objects there, locked", async ({ page, editor }) => {
    await openEditor(page, editor);
    await select(page, "Drive");
    await openStructure(page, "Objects");
    await expect(page.getByRole("heading", { name: /^Drive/ })).toBeVisible();
    await expect(page.locator("tr.od-area")).toHaveCount(5);
    await expect.poll(() => indices(page)).toEqual(["0x100A", "0x1018", "0x2000", "0x2100"]);
    const own = page.locator("tr.od-obj").filter({ hasText: "instead of the bus's" });
    await expect(own).toContainText("map_version");
    // An array opened to its entries; a double click renames an entry in place
    await page.locator("tr.od-group").filter({ hasText: "limits" }).locator(".od-twisty").click();
    await page.locator("tr.od-entry .od-name", { hasText: "max_speed" }).dblclick();
    const rename = page.locator("tr.od-entry").getByRole("textbox", { name: "Identifier" });
    await rename.fill("speed_limit");
    await rename.press("Enter");
    await expect(page.locator("tr.od-entry .od-name", { hasText: "speed_limit" })).toBeVisible();
  });
});
