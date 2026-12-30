import { expect, test } from "@playwright/test";

// What is typed is completed: Bible books in every language here, and songs (30 Dec 2026).

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("wp-getting-started", "closed"));
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
});

test("scripture: a letter or two fill in the book, Tab or a figure keeps it, and Backspace takes it away", async ({ page }) => {
  await page.locator(".lib-tabs").getByText("Scriptures").click();
  const ref = page.getByLabel("Scripture reference");
  await ref.click();
  await page.keyboard.type("jo");
  await expect(ref).toHaveValue("john ");
  // typing on replaces what was filled in
  await page.keyboard.type("s");
  await expect(ref).toHaveValue("joshua ");
  await page.keyboard.press("Backspace");
  await expect(ref).toHaveValue("jos");
  await page.keyboard.press("Backspace");
  await expect(ref).toHaveValue("jo");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("yo");
  await expect(ref).toHaveValue("yohane ");
  await page.keyboard.press("Tab");
  await expect(ref).toHaveValue("Yohane ");
  await expect(ref).toBeFocused();
  await page.keyboard.type("3:16");
  await expect(ref).toHaveValue("Yohane 3:16");
  await expect(page.locator(".lib-pane:not([hidden])")).toContainText("John 3:16");
  // straight on with the chapter
  await page.keyboard.press("Control+a");
  await page.keyboard.type("jn3:16");
  await expect(ref).toHaveValue("John 3:16");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-region='preview']")).toContainText("God so loved");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("1cor13");
  await expect(ref).toHaveValue("1 Corinthians 13");
  // words are left as they are
  await page.keyboard.press("Control+a");
  await page.keyboard.type("living water");
  await expect(ref).toHaveValue("living water");
  await expect(page.locator(".lib-pane:not([hidden])")).toContainText("John 4:10");
});

test("songs: the title is filled in and Enter previews that song; leaving the box leaves what was typed", async ({ page }) => {
  const box = page.getByLabel("Search songs");
  await box.click();
  await page.keyboard.type("bless");
  await expect(box).toHaveValue(/^blessed assurance/i);
  await page.locator(".lib-dock h2, .lib-tabs").first().click({ position: { x: 2, y: 2 } });
  await expect(box).toHaveValue("bless");
  await box.click();
  await page.keyboard.press("End");
  await page.keyboard.type("e");
  await expect(box).toHaveValue(/^blessed assurance/i);
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-region='preview']")).toContainText("Blessed Assurance");
});

test("the box at the top offers books and songs by their letters, and a reference is never taken for a song", async ({ page }) => {
  const box = page.getByLabel(/Hymn number, song or scripture/);
  const list = page.getByRole("listbox", { name: "What this may be" });
  await box.click();
  await page.keyboard.type("jo");
  await expect(list.getByRole("option").first()).toContainText("John");
  await expect(list.getByRole("option").first()).toContainText("21 chapters");
  await expect(box).toHaveValue("john ");
  // another book with the arrow, filled in by Enter, ready for its chapter
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("Joshua ");
  await expect(box).toBeFocused();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("john 3:16");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-region='preview']")).toContainText("God so loved");
  await box.click();
  await page.keyboard.type("assurance");
  await expect(list.getByRole("option").first()).toContainText("Blessed Assurance");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-region='preview'] h2 + .wp-pane__sub")).toHaveText("Blessed Assurance");
  // a number that no hymn has finds no other song
  await box.click();
  await page.keyboard.type("MHB 9999");
  await page.waitForTimeout(300);
  await expect(list).toHaveCount(0);
});

test("titles are only in their card: the library has no tab for them, and the palette opens the card", async ({ page }) => {
  await expect(page.locator(".lib-tabs").getByText("Titles", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Hide the titles card" }).click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("titles: names");
  await page.keyboard.press("Enter");
  await expect(page.locator(".tcard")).toBeVisible();
});
