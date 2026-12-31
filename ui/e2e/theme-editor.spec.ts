import { expect, test, type Page } from "@playwright/test";

// The theme editor gone through control by control (31 Dec 2026): each fault found, kept away.

const te = (page: Page) => page.locator(".te");
const group = (page: Page, t: string) => page.locator(`.prop-group[data-title="${t}"]`);
const undo = (page: Page) => te(page).getByRole("button", { name: "Undo", exact: true });
const layer = (page: Page, n: string) => page.locator(".te__layer", { hasText: n });
const open = async (page: Page, title: string) => {
  const g = group(page, title);
  if (!(await g.evaluate((d) => (d as HTMLDetailsElement).open))) await g.locator("summary").click();
  return g;
};
async function editor(page: Page, kind = "Full screen") {
  await page.addInitScript(() => localStorage.setItem("wp-getting-started", "closed"));
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Themes", { exact: true }).click();
  await page.locator(".lib-pane:not([hidden]) .lt-node", { hasText: kind }).click();
  await page.locator(".lt-themes > *").first().dblclick();
  await expect(page.locator(".te__canvas .tl").first()).toBeVisible();
}

test("songs have no reference: not in the gallery, not in the editor; readings keep theirs", async ({ page }) => {
  await editor(page, "Lower third");
  await expect(page.locator(".te__canvas")).not.toContainText("Reference");
  await expect(layer(page, "Reference")).toHaveCount(0);
  await page.getByRole("tab", { name: "Scripture" }).click();
  await expect(layer(page, "Reference")).toHaveCount(1);
  await expect(page.locator(".te__canvas")).toContainText("Yohane 3:16");
  // copied from there, it does not come to the songs
  await page.getByRole("button", { name: "Copy all layers" }).click();
  await page.getByRole("tab", { name: "Songs" }).click();
  await page.getByRole("button", { name: /^Paste/ }).click();
  await expect(layer(page, "Reference")).toHaveCount(0);
  await undo(page).click();
  await te(page).getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: /Gallery/ }).first().click();
  const g = page.getByRole("dialog", { name: "Theme gallery" });
  for (const n of ["Hymns", "Lower thirds"]) {
    await g.locator(".dgal__groups button", { hasText: n }).click();
    await expect(g.locator(".dgal__grid")).toContainText("thousand tongues");
    await expect(g.locator(".dgal__grid")).not.toContainText("MHB");
  }
});

test("the song's number and title show only when the church ticks them", async ({ page }) => {
  await editor(page);
  await page.locator(".te__wholerow").click();
  const tick = page.getByLabel("Show the song's number or title on every slide");
  await expect(tick).not.toBeChecked();
  await tick.check();
  await expect(page.locator(".te__canvas")).toContainText("MHB 1");
  await tick.uncheck();
  await expect(page.locator(".te__canvas")).not.toContainText("MHB 1");
});

test("Undo: a click on a layer is no step, a pull is one, a typed name is one; it works from a tick box", async ({ page }) => {
  await editor(page);
  await layer(page, "Lyrics").click();
  const box = (await page.locator(".te__canvas .tl.is-selected").boundingBox())!;
  const mid = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.click(mid[0], mid[1]);
  await page.mouse.click(mid[0] + 2, mid[1]);
  await expect(undo(page)).toBeDisabled();
  await page.mouse.move(mid[0], mid[1]);
  await page.mouse.down();
  await page.mouse.move(mid[0] + 40, mid[1] + 30, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".te__dirty")).toBeVisible();
  await undo(page).click();
  await expect(page.locator(".te__dirty")).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
  await group(page, "Layer").getByLabel("Name").fill("");
  await group(page, "Layer").getByLabel("Name").pressSequentially("Words");
  await undo(page).click();
  await expect(page.locator(".te__dirty")).toHaveCount(0);
  await (await open(page, "Text")).getByLabel("Italic").click();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".te__dirty")).toHaveCount(0);
});

test("the songs page and the readings page can both be worked on; Save saves both", async ({ page }) => {
  await editor(page);
  await page.getByRole("tab", { name: "Scripture" }).click();
  await layer(page, "Verse text").click();
  await (await open(page, "Text")).getByLabel("Italic").check();
  await page.getByRole("tab", { name: "Songs" }).click();
  await expect(page.locator(".te__dirty")).toBeVisible();
  await layer(page, "Lyrics").click();
  await (await open(page, "Text")).getByLabel("Capitals").check();
  await page.getByRole("tab", { name: "Scripture" }).click();
  await layer(page, "Verse text").click();
  await expect(group(page, "Text").getByLabel("Italic")).toBeChecked();
  await page.keyboard.press("Control+s");
  await expect(te(page).getByText("Saved.")).toBeVisible();
  await expect(page.locator(".te__dirty")).toHaveCount(0);
  await page.getByRole("tab", { name: "Songs" }).click();
  await layer(page, "Lyrics").click();
  await expect(group(page, "Text").getByLabel("Capitals")).toBeChecked();
  await expect(page.locator(".te__dirty")).toHaveCount(0);
});

test("after Play in and Play out the layers can be taken hold of again", async ({ page }) => {
  await editor(page);
  for (const b of ["Play in", "Play out"]) {
    await layer(page, "Lyrics").click();
    await page.getByRole("button", { name: b }).click();
    await expect(page.locator(".te__canvas .handle").first()).toBeVisible({ timeout: 4000 });
  }
});

test("putting the colours back moves nothing; a size below the least is the least", async ({ page }) => {
  await editor(page);
  await layer(page, "Lyrics").click();
  const left = group(page, "Layer").getByLabel("Left");
  await left.fill("12");
  const size = (await open(page, "Text")).locator(".prop", { hasText: /^Size/ }).locator("input[type=number]");
  await size.fill("0");
  await size.blur();
  await expect(size).toHaveValue("0.5");
  await undo(page).click();
  await (await open(page, "Text")).locator("input[type=color]").first().fill("#ff0000");
  await page.locator(".te__wholerow").click();
  await (await open(page, "Colours")).getByRole("button", { name: "Put back" }).click();
  await layer(page, "Lyrics").click();
  await expect(left).toHaveValue("12");
  await expect(group(page, "Text").locator("input[type=color]").first()).not.toHaveValue("#ff0000");
});

test("keys pressed in a window over the editor do nothing to the theme", async ({ page }) => {
  await editor(page);
  await page.locator(".te__wholerow").click();
  await (await open(page, "Where it is used")).getByRole("button", { name: "Theme rules" }).click();
  const n = await page.locator(".te__layer").count();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Control+v");
  await page.keyboard.press("Delete");
  await page.getByRole("dialog", { name: "Theme rules" }).getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".te__layer")).toHaveCount(n);
});

test("a style put on with everything leaves nothing of the one before; the pictures come as one scrolls", async ({ page }) => {
  await editor(page);
  await page.getByRole("tab", { name: "Styles" }).click();
  await page.locator(".te__style", { hasText: "Line by line" }).click();
  await expect(page.locator(".te__canvas p[data-paired]").first()).toBeVisible();
  await page.locator(".te__style", { hasText: "Plain black" }).click();
  await expect(page.locator(".te__canvas p[data-paired]")).toHaveCount(0);
  const last = page.locator(".te__stylegrid .te__style").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last.locator(".tv")).toBeVisible();
});
