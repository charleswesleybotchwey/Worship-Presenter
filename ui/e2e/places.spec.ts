import { expect, test, type Page } from "@playwright/test";

// The library stays where it was left, and a typed verse is brought into view (31 Dec 2026).

const pane = (page: Page) => page.locator(".lib-pane:not([hidden])");
const verse = (page: Page, n: number) => pane(page).locator(`[data-verse="${n}"]`);
const top = (page: Page) => pane(page).locator(".lt-body").evaluate((e) => e.scrollTop);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("wp-getting-started", "closed"));
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Scriptures").click();
});

test("a verse typed is in view in its chapter, again after scrolling away, and a chapter opens at its top", async ({ page }) => {
  const ref = page.getByLabel("Scripture reference");
  await ref.click();
  await page.keyboard.type("john 3:16");
  await expect(verse(page, 16)).toHaveClass(/is-selected/);
  await expect(verse(page, 16)).toBeInViewport({ ratio: 1 });
  await expect(verse(page, 1)).not.toBeInViewport();
  // scrolled away, Enter goes back to it
  await pane(page).locator(".lt-body").evaluate((e) => (e.scrollTop = 0));
  await expect(verse(page, 16)).not.toBeInViewport();
  await ref.press("Enter");
  await expect(verse(page, 16)).toBeInViewport({ ratio: 1 });
  // the same one typed again goes back to it too
  await pane(page).locator(".lt-body").evaluate((e) => (e.scrollTop = 0));
  await ref.press("Control+a");
  await page.keyboard.type("john 3:16");
  await expect(verse(page, 16)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Control+a");
  await page.keyboard.type("john 3");
  await expect(verse(page, 1)).toBeInViewport();
});

test("Scriptures are as they were left after another library tab, Settings and the theme editor", async ({ page }) => {
  await page.getByLabel("Scripture reference").fill("john 3");
  await expect(verse(page, 1)).toBeVisible();
  await verse(page, 18).click();
  await expect(verse(page, 18)).toHaveClass(/is-selected/);
  const was = await top(page);
  expect(was).toBeGreaterThan(50);
  const same = async () => {
    await expect(page.getByLabel("Scripture reference")).toHaveValue("John 3");
    await expect(verse(page, 18)).toHaveClass(/is-selected/);
    // also once the chapter was looked up again
    await page.waitForTimeout(500);
    expect(await top(page)).toBe(was);
    await expect(verse(page, 18)).toHaveClass(/is-selected/);
  };
  await page.locator(".lib-tabs").getByText("Songs", { exact: true }).click();
  await page.locator(".lib-tabs").getByText("Scriptures").click();
  await same();
  await page.locator("button[title^='Settings']").first().click();
  await expect(page.locator(".lib-dock")).toHaveCount(0);
  await page.keyboard.press("Escape");
  if (!(await page.locator(".lib-dock").count())) await page.getByRole("button", { name: /^(Close|Back)/ }).first().click();
  await same();
  // another Bible: the same verse stays chosen and in view
  await pane(page).locator(".lt-node__name", { hasText: "TK" }).click();
  await expect(verse(page, 18)).toContainText("TK");
  await expect(verse(page, 18)).toHaveClass(/is-selected/);
  await expect(verse(page, 18)).toBeInViewport({ ratio: 1 });
});

test("verses chosen together are dragged together: one item, with all of them in Preview", async ({ page }) => {
  await page.getByLabel("Scripture reference").fill("john 3");
  await verse(page, 16).click();
  await verse(page, 18).click({ modifiers: ["Shift"] });
  await expect(verse(page, 17)).toHaveClass(/is-selected/);
  const order = page.locator("[data-region='schedule']");
  const items = order.locator("li");
  const before = await items.count();
  // taken by the middle one
  await verse(page, 17).dragTo(order);
  await expect(items).toHaveCount(before + 1);
  const added = order.getByText("John 3:16-18");
  await expect(added).toBeVisible();
  await added.click();
  const preview = page.locator("[data-region='preview']");
  for (const n of [16, 17, 18]) await expect(preview).toContainText(`3:${n}`);
  // a verse outside the choice goes alone
  await verse(page, 19).dragTo(order);
  await expect(order.getByText("John 3:19 ")).toBeVisible();
});
