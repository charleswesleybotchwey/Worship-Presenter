import { expect, test } from "@playwright/test";

// The first-run list stays out of the way of the other tests (the stand-in has no screen
// chosen, so it would show); its own test opts back in with "?fresh" or "gs-test".
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    if (!location.hash.includes("fresh") && !sessionStorage.getItem("gs-test")) localStorage.setItem("wp-getting-started", "closed");
  });
});

// The operator's essentials, in the browser preview (the app's own stand-in data).

/** Answers the app's question boxes as they come up (typing `text` when one asks for words). */
async function answerDialogs(page: import("@playwright/test").Page, text: () => string | undefined = () => undefined) {
  await page.addLocatorHandler(page.locator(".ask"), async (box) => {
    const t = text();
    if (t !== undefined && (await box.locator("input").count())) await box.locator("input").fill(t);
    await box.locator(".ask__foot .wp-btn").last().click();
  });
}

test("a song goes live and the switches bring the words back", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lt-row--songs").first().click();
  await page.locator(".send-live").click();
  await expect(out.locator(".tl-box").first()).toBeVisible();
  // the Clear switch, not "Clear all" (its label gains an ON tag while on)
  const clear = page.locator(".wp-service-actions button", { hasText: "Clear" }).filter({ hasNotText: "all" });
  await clear.click();
  await expect(clear).toHaveAttribute("aria-pressed", "true");
  await expect(out.locator(".tl-box")).toHaveCount(0);
  await clear.click();
  await expect(out.locator(".tl-box").first()).toBeVisible();
});

test("the Transcript panel opens and listening starts without a crash", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/#/control");
  await page.locator("button", { hasText: "Tools" }).click();
  await page.locator(".tools-menu__pop button[title^='The live transcript']").click();
  await page.locator(".trp button", { hasText: "Start transcribing" }).click();
  await expect(page.locator(".trp__line").first()).toBeVisible();
  expect(errors).toEqual([]);
});

for (const [w, h] of [
  [910, 512],
  [1024, 600],
  [1280, 720],
]) {
  test(`live buttons stay on screen at ${w}×${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/#/control");
    for (const name of ["Go live", "Blank", "Logo", "Clear"]) {
      const b = name === "Go live" ? page.locator(".golive") : page.locator("button", { hasText: name }).first();
      await expect(b).toBeInViewport({ ratio: 1 });
    }
  });
}

test("a verse sends its whole chapter to Preview, on that verse", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs", { hasText: "Scriptures" }).getByText("Scriptures").click();
  await page.locator(".lt-row--verses", { hasText: "3:16" }).click();
  await expect(page.locator(".ew-pane[aria-label=Preview] .sl-slide")).toHaveCount(21);
  await expect(page.locator(".ew-pane[aria-label=Preview] .sl-slide.is-current")).toContainText("For God so loved");
});

test("several songs selected go to the schedule together", async ({ page }) => {
  await page.goto("/#/control");
  const rows = page.locator(".lt-row--songs");
  await rows.nth(0).click();
  await rows.nth(1).click({ modifiers: ["Control"] });
  await rows.nth(1).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Add 2 songs" }).click();
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(2);
});

test("several themes can be moved and deleted together (the default is kept)", async ({ page }) => {
  await answerDialogs(page);
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Themes").click();
  const cards = page.locator(".lt-theme");
  for (let i = 0; i < 2; i++) {
    await cards.first().click({ button: "right" });
    await page.locator("[data-menu-depth='0'] button", { hasText: "Duplicate" }).first().click();
    // the copy opens in the theme editor: back to the service window
    await page.locator(".wp-wstab", { hasText: "Service" }).click();
    await page.locator(".lib-tabs").getByText("Themes").click();
  }
  await expect(cards).toHaveCount(4);
  // scripture layouts belong to their theme: no list of their own
  await expect(page.locator(".lt-node", { hasText: "Scripture" })).toHaveCount(0);
  // drag two onto Lower third
  await cards.nth(2).click();
  await cards.nth(3).click({ modifiers: ["Control"] });
  await cards.nth(3).dragTo(page.locator(".lt-node", { hasText: "Lower third" }));
  await expect(cards).toHaveCount(2);
  await expect(page.locator(".lt-node", { hasText: "Lower third" })).toContainText("3");
});

test("each screen shows its one theme: its scripture layout for readings, item themes on the main screen only", async ({ page, context }) => {
  await page.goto("/#/control");
  // the lower-third screen gets the "Live stream" theme
  await page.getByRole("button", { name: "Set up a screen" }).click();
  const dlg = page.getByRole("dialog", { name: "Options: outputs" });
  await dlg.locator(".oo-item", { hasText: "Lower third" }).click();
  await expect(dlg.getByLabel("Screen name")).toHaveValue("Lower third");
  await dlg.getByRole("tab", { name: "Themes" }).click();
  await dlg.getByLabel("Theme on this output").selectOption({ label: "Live stream" });
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await dlg.getByRole("button", { name: "Done" }).click();
  const main = await context.newPage();
  await main.goto("/#/output/main");
  const stream = await context.newPage();
  await stream.goto("/#/output/alternate");
  await page.bringToFront();
  const bg = (p: typeof page) => p.locator(".tv").first().evaluate((el) => getComputedStyle(el).backgroundColor);
  // a song: the theme's songs layout (green)
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click({ clickCount: 3 });
  await expect.poll(() => bg(stream)).toBe("rgb(10, 92, 54)");
  // a reading: the same theme's scripture layout (its own colour)
  await page.locator(".lib-tabs").getByText("Scriptures").click();
  await page.getByLabel("Scripture reference").fill("John 3");
  await page.locator(".lib-pane:not([hidden]) .lt-row--verses", { hasText: "for John 3:5 in" }).click({ clickCount: 3 });
  await expect.poll(() => bg(stream)).toBe("rgb(92, 10, 54)");
  // the main screen keeps the service's theme
  await expect.poll(() => bg(main)).not.toBe("rgb(92, 10, 54)");
});

test("a background from the panel beside the library changes only the background, on the screens that take it", async ({ page, context }) => {
  const main = await context.newPage();
  await main.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click({ clickCount: 3 });
  await expect(main.locator("body")).toContainText("Blessed assurance");
  const dock = page.getByRole("complementary", { name: "Backgrounds" });
  await dock.getByRole("option").first().locator("button").click();
  await expect(dock.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  // the words stay; the picture is behind them
  await expect(main.locator("body")).toContainText("Blessed assurance");
  await expect.poll(() => main.locator(".tv img, .tv video").count()).toBeGreaterThan(0);
  // back to the theme's own
  await dock.getByRole("button", { name: "Theme's own background" }).click();
  await expect(dock.getByRole("button", { name: "Theme's own background" })).toHaveClass(/is-on/);
});

test("several media items and search results go to the schedule together", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Media").click();
  const media = page.locator(".wp-row--lib");
  await media.nth(0).click();
  await media.nth(2).click({ modifiers: ["Control"] });
  await media.nth(2).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Add 2 items" }).click();
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(2);
  await page.locator(".lib-tabs").getByText("Scriptures").click();
  await page.locator(".lib-pane:not([hidden]) .lt-tree input[aria-label='Scripture reference']").fill("God");
  const hits = page.locator(".lt-body .lt-row--verses");
  await expect(hits).toHaveCount(2);
  await hits.nth(0).click();
  await hits.nth(1).click({ modifiers: ["Control"] });
  await hits.nth(1).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Add 2 readings" }).click();
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(4);
});

test("free pictures online: key, search, download with the credit", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Media").click();
  await page.locator(".media__where button", { hasText: "Online" }).click();
  await page.locator(".onl--key input[aria-label='Key']").fill("test-key");
  await page.locator(".onl--key button", { hasText: "Save key" }).click();
  await page.locator("input[aria-label='Search online']").fill("sunrise");
  await page.keyboard.press("Enter");
  await expect(page.locator(".onl__item")).toHaveCount(3);
  await page.locator(".onl__item button", { hasText: "Download" }).first().click();
  await page.locator(".media__where button", { hasText: "Library" }).click();
  await expect(page.locator(".wp-row--lib", { hasText: "by Kwame on Pixabay" })).toHaveCount(1);
});

test("headings group the service order and are stepped over", async ({ page }) => {
  await answerDialogs(page, () => "Sermon");
  await page.goto("/#/control");
  const rows = page.locator(".lt-row--songs");
  await rows.nth(0).click();
  await rows.nth(1).click({ modifiers: ["Control"] });
  await rows.nth(1).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Add 2 songs" }).click();
  const sched = page.locator(".wp-pane--schedule li");
  await sched.nth(0).click();
  await page.locator("button[aria-label='Add a heading']").click();
  await expect(page.locator(".wp-row--header")).toContainText("Sermon");
  await expect(sched.nth(2)).toContainText("02");
  await sched.nth(0).click();
  await page.locator(".wp-live-surface").focus();
  await page.keyboard.press("PageDown");
  await expect(page.locator(".ew-pane[aria-label=Preview] .wp-pane__sub")).toContainText("MHB 50");
});

test("find and replace previews the change", async ({ page }) => {
  await page.goto("/#/control");
  // from the Songs menu (waits for the list, unlike a key pressed at once)
  await page.locator(".lt-row--songs").first().click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Find and replace in songs" }).click();
  await page.locator("input[aria-label='Find']").fill("cheerful");
  await page.locator("input[aria-label='Replace with']").fill("joyful");
  await page.locator("button", { hasText: "Preview the changes" }).click();
  await expect(page.locator(".frp__list")).toContainText("joyful songs");
});

test("an EasyWorship schedule opens as a new service", async ({ page }) => {
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("EasyWorship schedule");
  await page.keyboard.press("Enter");
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(6);
  await expect(page.locator(".wp-row--header")).toContainText("from EasyWorship");
  // a song not in the library stays in the service: not added to the library
  const row = page.locator(".wp-pane--schedule li", { hasText: "Jesus Reigns" });
  await expect(row).toContainText("Not in library");
  await expect(page.locator(".lt-row--songs", { hasText: "Jesus Reigns" })).toHaveCount(0);
  // a short notice, the list under Details, and it goes with Esc
  const notice = page.locator(".wp-banner--notice");
  await expect(notice).toContainText("3 songs are not in your library");
  await notice.getByRole("button", { name: /Details/ }).click();
  await expect(notice.locator(".wp-banner__details")).toContainText("Jesus Reigns");
  await page.keyboard.press("Escape");
  await expect(notice).toHaveCount(0);
  // added only when asked (right-click, as EasyWorship's schedule menu)
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to the library" }).click();
  await expect(row).not.toContainText("Not in library");
  await expect(page.locator(".lt-row--songs", { hasText: "Jesus Reigns" })).toHaveCount(1);
});

test("popovers close with Esc or a click outside", async ({ page }) => {
  await page.goto("/#/control");
  const pop = page.getByRole("dialog", { name: "Service orders" });
  await page.getByRole("button", { name: "Service orders" }).click();
  await expect(pop).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pop).toHaveCount(0);
  await page.getByRole("button", { name: "Service orders" }).click();
  await expect(pop).toBeVisible();
  await page.locator("[data-region='preview']").click({ position: { x: 40, y: 120 } });
  await expect(pop).toHaveCount(0);
  // its button opens and closes it
  await page.getByRole("button", { name: "Service orders" }).click();
  await expect(pop).toBeVisible();
  await pop.getByRole("button", { name: "Close" }).click();
  await expect(pop).toHaveCount(0);
});

test("a custom stage layout is made from boxes", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator("button", { hasText: "Settings" }).first().click();
  await page.locator(".wp-settings__cat", { hasText: "Stage display" }).click();
  await page.locator(".sle__mode label", { hasText: "Custom" }).locator("input").check();
  await page.locator(".sle__mode select").selectOption("band");
  await expect(page.locator(".sle__box")).toHaveCount(5);
  await expect(page.locator(".sle__screen .stg-box--clock")).toBeVisible();
  await page.locator(".sle__side select").first().selectOption("timer");
  await expect(page.locator(".sle__box")).toHaveCount(6);
  await page.locator(".sle .wp-btn--primary").click();
  await expect(page.locator(".sle .wp-btn--primary")).toHaveText("Saved");
});

test("the outputs dashboard and the check before the service point to the fix", async ({ page }) => {
  await page.goto("/#/control");
  await expect(page.locator(".odots .odot")).toHaveCount(3);
  await page.locator(".odots").click();
  await expect(page.locator(".opn__tile--silent")).toContainText("Not answering");
  await page.locator(".opn button", { hasText: "Check before the service" }).click();
  await expect(page.locator(".opn__sum")).toContainText("1 problem");
  await page.locator(".opn__item", { hasText: "Backup" }).locator("button", { hasText: "Fix" }).click();
  await expect(page.getByRole("heading", { name: "Backups", exact: true })).toBeVisible();
});

test("props show on their screens and Clear all takes everything off", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lt-row--songs").first().click();
  await page.locator(".send-live").click();
  await expect(out.locator(".tl-box").first()).toBeVisible();
  await page.locator(".wp-service-actions button", { hasText: "Props" }).click();
  await page.locator(".prp__row button.wp-mode", { hasText: "Sermon title" }).click();
  await page.locator(".prp__row button.wp-mode", { hasText: "LIVE badge" }).click();
  await expect(out.locator(".prop")).toHaveText(["Grace upon grace — John 1:16"]); // the LIVE badge is for the stream only
  await page.locator(".opn button", { hasText: "Close" }).click();
  await page.locator(".wp-service-actions button", { hasText: "Clear all" }).click();
  await expect(out.locator(".prop")).toHaveCount(0);
  await expect(out.locator(".tl-box")).toHaveCount(0);
});

test("group buttons jump to a section; the arrangement is built from blocks", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click();
  await page.locator(".send-live").click();
  await expect(page.locator(".grp-buttons .grp-btn")).toHaveText(["V1", "C", "V2", "B"]);
  await page.locator(".grp-buttons .grp-btn", { hasText: "B" }).click();
  await expect(page.locator(".ew-pane[aria-label=Live] .sl-group.is-current .sl-head")).toHaveText("Bridge");
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Edit" }).first().click();
  await page.locator(".arr button", { hasText: "Chorus after each verse" }).click();
  await expect(page.locator("input[placeholder^='As written']")).toHaveValue("V1 C V2 C B C");
});

test("a macro runs its steps; a slide action runs a macro when its slide goes live", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click();
  await page.locator(".ew-pane[aria-label=Preview] .sl-group", { hasText: "Bridge" }).locator(".sl-slide").first().click({ button: "right" });
  await page.locator("[role=menuitem]", { hasText: "Walk-in" }).click();
  await expect(page.locator(".ew-pane[aria-label=Preview] .sl-group", { hasText: "Bridge" }).locator(".sl-action")).toHaveCount(1);
  await page.locator(".send-live").click();
  await page.locator(".wp-service-actions button", { hasText: "Macros" }).click();
  await page.locator(".mac__run", { hasText: "Sermon" }).click();
  await expect(out.locator(".prop")).toHaveText(["Grace upon grace — John 1:16"]);
  await page.locator(".opn button", { hasText: "Close" }).click();
  await page.locator(".grp-buttons .grp-btn", { hasText: "B" }).click();
  await expect(page.locator(".wp-service-actions button", { hasText: "Logo" })).toHaveAttribute("aria-pressed", "true");
  await expect(out.locator(".prop")).toHaveCount(2);
});

test("a timeline records slide changes against a track and plays them back", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click();
  await page.locator(".send-live").click();
  await page.getByRole("button", { name: "Tune", exact: true }).click(); // the timeline lives in the Tune box now
  await page.locator(".tlb__track").selectOption({ label: "Video · Motion loop blue" });
  await expect(page.locator(".tlb__time")).toContainText("0:04");
  await page.locator(".tlb button", { hasText: "Record" }).click();
  const slides = page.locator(".ew-pane[aria-label=Live] .sl-slide");
  for (const i of [1, 2]) {
    await page.waitForTimeout(900);
    await slides.nth(i).click();
  }
  await page.getByRole("button", { name: "Tune", exact: true }).click(); // clicking the slides shut the box; the track kept recording
  await page.locator(".tlb button", { hasText: "Stop" }).click();
  await expect(page.locator(".tlb__bar")).toHaveAttribute("title", "3 slide changes recorded");
  await slides.nth(0).click();
  await page.getByRole("button", { name: "Tune", exact: true }).click();
  await page.locator(".tlb button", { hasText: "Play" }).click();
  await expect(page.locator(".ew-pane[aria-label=Live] .sl-slide.is-current .sl-num")).toContainText("3", { timeout: 6000 });
});

test("a live video crossfades into the next item, still playing as it fades", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Media").click();
  await page.locator(".wp-row--lib", { hasText: "Motion" }).click();
  await page.locator(".send-live").click();
  await expect(out.locator("video")).toHaveCount(1);
  await page.locator(".lib-tabs").getByText("Songs").click();
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click();
  await page.locator(".send-live").click();
  await expect(out.locator(".xf__out video")).toHaveCount(1); // the outgoing video, fading
  await expect(out.locator(".xf__out")).toHaveCount(0, { timeout: 3000 }); // then gone
  await expect(out.locator(".tl-text").first()).toBeVisible();
});

test("the theme editor's property rows stay in place (no stray styles)", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Themes").click();
  await page.locator(".lt-theme").first().dblclick();
  const rows = page.locator(".te .prop, .prop-group .prop");
  await expect(rows.first()).toBeVisible();
  const positions = await rows.evaluateAll((els) => els.slice(0, 8).map((e) => getComputedStyle(e).position));
  expect(positions.every((p) => p !== "absolute")).toBe(true);
});

test("the library keeps its place, marks what is live, and the window never scrolls", async ({ page }) => {
  await page.goto("/#/control");
  const vis = ".lib-pane:not([hidden]) ";
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click();
  await page.locator(".send-live").click();
  await page.locator(".lt-row--songs", { hasText: "MHB 50" }).click();
  await expect(page.locator(".lt-row--songs.is-on-air")).toContainText("Blessed Assurance");
  await expect(page.locator(".lt-row--songs.is-in-preview")).toContainText("MHB 50");
  await page.locator(".lib-tabs").getByText("Scriptures").click();
  await page.locator(vis + ".lt-node__name", { hasText: "TK" }).click();
  await page.locator(".lib-tabs").getByText("Songs").click();
  await expect(page.locator(vis + ".lt-row--songs.is-selected")).toContainText("MHB 50"); // still where it was
  await page.locator(".lib-tabs").getByText("Scriptures").click();
  await expect(page.locator(vis + ".lt-node.is-selected").first()).toContainText("TK"); // the same Bible
  await page.mouse.wheel(0, 3000);
  expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0);
});

test("the song editor opens and takes a language typed in", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "MHB 50" }).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Edit" }).first().click();
  await page.locator("select[aria-label='Add a second language']").selectOption("__other");
  await page.locator(".ask input").fill("Kasem");
  await page.locator(".ask input").press("Enter");
  await expect(page.locator("select[aria-label=\"This tab's language\"] option:checked")).toHaveText("Language: Kasem");
});

test("a Worship Presenter package is exported, reviewed and imported", async ({ page }) => {
  await page.goto("/#/control");
  // the window is ready (its keys work) once the library has drawn
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  const command = async (text: string) => {
    await page.keyboard.press("Control+k");
    const box = page.locator(".palette__input");
    await expect(box).toBeVisible();
    await box.fill(text);
    await page.keyboard.press("Enter");
  };
  await command("Export a Worship Presenter package");
  await page.locator(".pkg button", { hasText: "Export…" }).click();
  await expect(page.locator(".pkg")).toContainText("Saved");
  await page.locator(".pkg button", { hasText: "Close" }).click();
  await command("Import a Worship Presenter package");
  await page.locator(".pkg button", { hasText: "Choose a package" }).click();
  await expect(page.locator(".pkg__list")).toContainText("in more than one language");
  await page.locator(".pkg button", { hasText: "Import" }).click();
  await expect(page.locator(".pkg__done")).toContainText("songs added");
});

test("songs export one at a time or several, as OpenLyrics one file each", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "MHB 50" }).click();
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click({ modifiers: ["Control"] });
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Export 2 songs" }).click();
  await page.locator("input[name=song-format]").nth(1).check();
  await expect(page.locator(".pkg input[type=checkbox]")).toBeChecked(); // OpenLyrics: a file each
  await page.locator(".pkg button", { hasText: "Export…" }).click();
  await expect(page.locator(".pkg__done")).toHaveText("2 files saved in the folder.");
});

test("spelling in Fante is checked against the library, and fixed", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "MHB 1," }).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Edit" }).first().click();
  // side by side: the Fante column, verse 1
  const ta = page.locator("textarea[aria-label='Fante, Verse 1']");
  await ta.click();
  await ta.fill((await ta.inputValue()) + "\nO Nyankopon, yɛ da wo ase");
  await page.locator("button", { hasText: "Check spelling" }).click();
  await expect(page.locator(".spell__row")).toContainText("nyankopɔn");
  await page.locator(".spell__row button", { hasText: "Fix" }).click();
  await expect(ta).toHaveValue(/O Nyankopɔn, yɛ da wo ase/);
});

test("a hymn board screen lists the service's hymn numbers", async ({ page }) => {
  await page.goto("/#/output/screen-hymns");
  await expect(page.locator(".hymn-board__num").first()).toHaveText("MHB 1");
});

test("the lectionary shows the day and adds its readings to the service", async ({ page }) => {
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.locator(".palette__input")).toBeVisible();
  await page.locator(".palette__input").fill("Lectionary readings");
  await page.keyboard.press("Enter");
  await expect(page.locator(".lect__day")).toContainText("Year B");
  await expect(page.locator(".lect__list li").last()).toBeInViewport(); // not pushed out of sight
  await page.locator(".lect button", { hasText: "Add all" }).click();
  await page.locator(".lect button", { hasText: "Close" }).click();
  await expect(page.locator(".wp-pane--schedule .wp-row")).toHaveCount(5); // the psalm's two ranges as two items
});

test("a hymn's tune plays once per verse, the slides moving with it", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click();
  await page.locator(".send-live").click();
  await page.getByRole("button", { name: "Tune", exact: true }).click();
  await page.locator("select[aria-label=\"The song's tune\"]").selectOption({ label: "Video · Motion loop blue" });
  await page.locator(".tune button", { hasText: "Play verse by verse" }).click();
  await expect(page.locator(".tune .tune__time")).toHaveText("verse 1 of 2");
  await expect(page.locator(".tune .tune__time")).toHaveText("verse 2 of 2", { timeout: 12_000 });
  await expect(page.locator(".ew-pane[aria-label=Live] .sl-slide.is-current .sl-num")).toContainText("4", { timeout: 8000 });
});

test("a large-print screen shows bigger, bold words", async ({ page, context }) => {
  const normal = await context.newPage();
  const large = await context.newPage();
  await normal.goto("/#/output/main");
  await large.goto("/#/output/screen-large");
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "MHB 1," }).click();
  await page.locator(".send-live").click();
  const size = (p: typeof page) =>
    p.locator('.tl-text[data-field="lyrics"]').first().evaluate((el) => {
      const leaf = [...el.querySelectorAll("*")].find((e) => e.childElementCount === 0 && e.textContent?.trim()) ?? el;
      return [parseFloat(getComputedStyle(leaf).fontSize), getComputedStyle(leaf).fontWeight];
    });
  await expect(large.locator(".output--large")).toBeVisible();
  const [n, l] = [await size(normal), await size(large)];
  expect(l[0]).toBeGreaterThan(n[0] * 1.2);
  expect(l[1]).toBe("700");
});

test("theme editor: the size arrow keeps going down, and the title slide takes its details", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Themes").click();
  await page.locator(".lt-theme").first().dblclick();
  await page.locator(".prop-group > summary", { hasText: "Title slide" }).click(); // folded until opened
  await page.locator("textarea[aria-label='Title slide pattern']").fill("Hymn ");
  await page.locator(".te__token", { hasText: "No. (422)" }).click();
  await expect(page.locator("textarea[aria-label='Title slide pattern']")).toHaveValue("Hymn {no}");
  await page.locator(".te-layers button, .te__layers button", { hasText: "Lyrics" }).first().click();
  const size = page.locator("label.prop:has(> span:text-is('Size')) input[type=number]");
  const start = Number(await size.inputValue());
  for (let i = 0; i < 5; i++) {
    await size.focus();
    await page.keyboard.press("ArrowDown");
  }
  await expect(size).toHaveValue(String(start - 1.25)); // five quarter steps, none stuck
});

test("lists take the keyboard: Ctrl+A, arrows (not the live slide), Delete", async ({ page }) => {
  await page.goto("/#/control");
  const vis = ".lib-pane:not([hidden]) ";
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click();
  await page.locator(".send-live").click();
  const liveSlide = page.locator(".ew-pane[aria-label=Live] .sl-slide.is-current .sl-num");
  await expect(liveSlide).toContainText("1");
  await page.locator(".lt-row--songs", { hasText: "MHB 1," }).click();
  await page.keyboard.press("Control+a");
  await expect(page.locator(vis + ".lt-row--songs.is-selected")).toHaveCount(4);
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(vis + ".lt-row--songs.is-selected")).toHaveCount(1);
  await expect(liveSlide).toContainText("1"); // the arrow stayed in the list
  await page.keyboard.press("Delete");
  await page.locator(".ask").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(vis + ".lt-row--songs")).toHaveCount(3);
});

test("languages are chosen in Preview and go live as chosen, three at once", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "MHB 1" }).first().click();
  const chooser = page.locator("[aria-label='Languages this song goes live in']");
  await expect(chooser.locator("button")).toHaveCount(3);
  await chooser.getByRole("button", { name: /Twi/ }).click();
  await expect(page.locator("[data-region='preview'] .sl-text").first()).toContainText("tɛkrɛma");
  await page.locator(".send-live").click();
  const live = page.locator("[aria-label='Languages on the screens']");
  await expect(live.getByRole("button", { name: /Twi/ })).toHaveAttribute("aria-pressed", "true");
  await expect(out.locator("body")).toContainText("tɛkrɛma");
  // the Live chooser takes English off: Fante leads
  await live.getByRole("button", { name: /English/ }).click();
  await expect(out.locator("body")).not.toContainText("thousand tongues");
});

test("a live video has its own controls, a tile in the lists, and the screens follow", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Media").click();
  await page.locator(".wp-row--lib", { hasText: "Motion" }).click();
  await expect(page.locator("[data-region='preview'] .mtile")).toContainText("Motion");
  await page.locator(".send-live").click();
  await expect(page.locator("[data-region='live'] .mtile")).toContainText("Motion");
  const bar = page.locator(".pmx--live");
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: "Pause" }).click();
  await expect(bar.getByRole("button", { name: "Play" })).toBeVisible();
  await expect.poll(() => out.locator("video").evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await bar.getByRole("button", { name: "Loop" }).click();
  await expect(bar.getByRole("button", { name: "Loop" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => out.locator("video").evaluate((v: HTMLVideoElement) => v.loop)).toBe(true);
});

test("the song editor shows the languages side by side and colours words from a full picker", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "MHB 1" }).first().click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Edit" }).first().click();
  const sbs = page.locator(".sbs");
  await expect(sbs).toBeVisible();
  const en = sbs.locator("textarea[aria-label='English, Verse 1']");
  await expect(en).toHaveValue(/thousand tongues/);
  await expect(sbs.locator("textarea[aria-label^='Fante']").first()).toBeVisible();
  await en.evaluate((el: HTMLTextAreaElement) => (el.focus(), el.setSelectionRange(0, 5)));
  await page.locator(".cpick__btn").click();
  await page.locator(".cpick__sw").first().click();
  await expect(en).toHaveValue(/^\{#ffffff\}O For\{\/\}/);
});

test("scripture flows from chapter to chapter, in Preview and Live (as EasyWorship)", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs", { hasText: "Scriptures" }).getByText("Scriptures").click();
  await page.locator(".lt-row--verses", { hasText: "3:16" }).click();
  const prev = page.locator(".ew-pane[aria-label=Preview] .sl-slide");
  await prev.last().click();
  await page.getByRole("button", { name: "Next preview slide" }).click();
  await expect(prev.first()).toContainText("John chapter 4");
  await page.getByRole("button", { name: "Previous preview slide" }).click();
  await expect(page.locator(".ew-pane[aria-label=Preview] .sl-slide.is-current")).toContainText("Verse 21 of John chapter 3");
  await page.locator(".send-live").click();
  const live = page.locator("[data-region='live'] .sl-slide");
  await expect(page.locator("[data-region='live'] .sl-slide.is-current")).toContainText("Verse 21 of John chapter 3");
  await page.getByRole("button", { name: "Next slide", exact: true }).click();
  await expect(page.locator("[data-region='live'] .sl-slide.is-current")).toContainText("Verse 1 of John chapter 4");
  await expect(live).toHaveCount(5);
  await page.getByRole("button", { name: "Previous slide", exact: true }).click();
  await expect(page.locator("[data-region='live'] .sl-slide.is-current")).toContainText("Verse 21 of John chapter 3");
});

test("screens have layers, and looks switch every screen at once (as ProPresenter)", async ({ page, context }) => {
  const lower = await context.newPage();
  await lower.goto("/#/output/alternate");
  await page.goto("/#/control");
  await page.bringToFront();
  // each tab is checked in front (a background tab draws no frames, so fades never end)
  const videos = async (n: number) => {
    await lower.bringToFront();
    await expect(lower.locator("video")).toHaveCount(n, { timeout: 10_000 });
    await page.bringToFront();
  };
  await page.locator(".lib-tabs").getByText("Media").click();
  await page.locator(".wp-row--lib", { hasText: "Motion" }).click();
  await page.locator(".send-live").click();
  // the stream carries the video full frame (its media layer is on)
  await videos(1);
  // media layer off: words only on the stream
  await page.getByRole("button", { name: "Set up a screen" }).click();
  const dlg = page.getByRole("dialog", { name: "Options: outputs" });
  await dlg.locator(".oo-item", { hasText: "Lower third" }).click();
  await expect(dlg.getByLabel("Screen name")).toHaveValue("Lower third");
  await dlg.getByLabel("Layer: Media").uncheck();
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await videos(0);
  // save that as a look, put the layer back, save as another, then switch looks from Live
  let answer = "Words only";
  await answerDialogs(page, () => answer);
  await dlg.getByRole("button", { name: "Done" }).click();
  await page.locator(".looks__btn").click();
  await page.getByRole("menuitem", { name: "Save the screens as they are now…" }).click();
  await page.bringToFront();
  await expect(page.locator(".looks__btn")).toHaveText(/Words only/);
  await page.getByRole("button", { name: "Set up a screen" }).click();
  await dlg.locator(".oo-item", { hasText: "Lower third" }).click();
  await expect(dlg.getByLabel("Screen name")).toHaveValue("Lower third");
  await dlg.getByLabel("Layer: Media").check();
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await dlg.getByRole("button", { name: "Done" }).click();
  await videos(1);
  answer = "Normal";
  await page.locator(".looks__btn").click();
  await page.getByRole("menuitem", { name: "Save the screens as they are now…" }).click();
  await page.bringToFront();
  // saved (as it is now) before another look is put on
  await expect(page.locator(".looks__btn")).toHaveText(/Normal/);
  await page.locator(".looks__btn").click();
  await page.getByRole("menuitemradio", { name: /Words only/ }).click();
  await expect(page.locator(".looks__btn")).toHaveText(/Words only/);
  await videos(0);
  await page.locator(".looks__btn").click();
  await page.getByRole("menuitemradio", { name: /Normal/ }).click();
  await videos(1);
});

test("clear one layer or a clear group, one transition for every screen, and slides that advance by themselves", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "MHB 1" }).first().click();
  await page.locator(".send-live").click();
  const liveCur = page.locator("[data-region='live'] .sl-slide.is-current");
  await expect(liveCur).toBeVisible();
  // a clear group: the words and the music
  await page.getByRole("button", { name: "Clear one layer, or a clear group" }).click();
  await page.getByRole("menuitem", { name: "New clear group…" }).click();
  await page.getByLabel("Clear group name").fill("End of worship");
  await page.getByRole("button", { name: "Save group" }).click();
  await page.getByRole("menuitem", { name: "End of worship" }).click();
  await expect(page.locator(".sw-btn.is-on--clear")).toBeVisible();
  // the words back, then just the media layer
  await page.locator(".sw-btn.is-on--clear").click();
  await page.getByRole("button", { name: "Clear one layer, or a clear group" }).click();
  await page.getByRole("menuitem", { name: "Clear media" }).click();
  await expect(page.getByRole("button", { name: /Media off/ })).toBeVisible();
  // one transition for every screen
  await page.getByRole("button", { name: "Transition", exact: true }).click();
  await page.getByRole("dialog", { name: "Transition" }).getByRole("button", { name: "Push" }).click();
  // the button in the row says it (the box stays open, for the speed: it has a "Push" too)
  await expect(page.getByTitle("The transition between slides on every screen")).toHaveText("Push");
  // the next slide every 4 seconds
  const first = await liveCur.textContent();
  await page.getByRole("button", { name: "Auto", exact: true }).click();
  await page.getByRole("dialog", { name: "Advance by itself" }).getByRole("button", { name: "4 s" }).click();
  await expect(page.getByRole("button", { name: /^Auto 4 s/ })).toBeVisible();
  await expect.poll(() => liveCur.textContent(), { timeout: 9000 }).not.toBe(first);
});

test("a video's cue (trim and look) and a screen's mask reach the screens", async ({ page, context }) => {
  await page.goto("/#/control");
  // a mask on the main screen: an oval
  await page.getByRole("button", { name: "Set up a screen" }).click();
  const dlg = page.getByRole("dialog", { name: "Options: outputs" });
  await dlg.getByRole("tab", { name: "Corners and walls" }).click();
  await dlg.getByLabel("Mask shape").selectOption("ellipse");
  await dlg.getByLabel("Mask top edge").fill("10");
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await dlg.getByRole("button", { name: "Done" }).click();
  // the cue: from 1 s in, at half brightness
  await page.locator(".lib-tabs").getByText("Media").click();
  await page.locator(".wp-row--lib", { hasText: "Motion" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Cue: Trim and Look/ }).click();
  const cue = page.getByRole("dialog", { name: "Cue: Motion loop blue" });
  await cue.getByLabel("Brightness").fill("50");
  await cue.getByLabel("Starts at").fill("0:01");
  await cue.getByLabel("Starts at").blur();
  await expect(cue).toContainText("Plays 0:01.0 to the end");
  await cue.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("“Motion loop blue”: cue saved.")).toBeVisible();
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.bringToFront();
  await page.locator(".wp-row--lib", { hasText: "Motion" }).click();
  await page.locator(".send-live").click();
  await out.bringToFront();
  await expect(out.locator("video")).toHaveAttribute("style", /brightness\(50%\)/);
  await expect(out.locator(".output__frame")).toHaveAttribute("style", /clip-path: ellipse/);
});

test("a designed slide: text and shapes placed freely, on the screens as placed", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Presentations").click();
  await page.locator(".wp-row--lib", { hasText: "Welcome before service" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("button", { name: "+ Designed" }).click();
  await page.getByRole("button", { name: "Background" }).click();
  await page.getByRole("button", { name: "Text box" }).click();
  await page.getByLabel("Object text").fill("Harvest Sunday");
  await page.getByLabel("Size (% of height)").fill("14");
  const canvas = page.getByRole("application", { name: /Slide design/ });
  await expect(canvas.locator("[data-object=text]")).toContainText("Harvest Sunday");
  // drag it up a little, and nudge with the keys
  const box = await canvas.locator("[data-object=text]").boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2 - 40, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByLabel("Top %")).not.toHaveValue("38");
  await page.getByRole("button", { name: /Save to library/ }).click();
  // in Preview it is drawn as designed
  await page.locator(".wp-row--lib", { hasText: "Welcome before service" }).click();
  await page.locator("[data-region='preview'] .sl-slide").nth(1).click();
  await expect(page.locator("[data-region='preview'] .cv-text").first()).toContainText("Harvest Sunday");
});

test("a Planning Center plan comes into the service order, songs matched to the library", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator("button", { hasText: "Settings" }).first().click();
  await page.getByRole("button", { name: /Planning and reports/ }).click();
  await page.getByLabel("Planning Center Application ID").fill("app-id-from-the-church");
  await page.getByLabel("Planning Center Secret").fill("secret-from-the-church");
  await page.getByLabel("Planning Center Secret").blur();
  await page.getByRole("button", { name: "Service", exact: true }).first().click();
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Planning Center");
  await page.keyboard.press("Enter");
  const pco = page.getByRole("dialog", { name: "Planning Center" });
  await expect(pco.getByLabel("Plan")).toContainText("Advent 2");
  await pco.getByRole("button", { name: "Replace this service" }).click();
  await expect(pco).toContainText("Not in the library yet: Goodness of God");
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(5);
  await expect(page.locator(".wp-pane--schedule")).toContainText("MHB 1");
});


test("a song in two languages shows both in its order; the Live switch shows one", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "Morning Light" }).click();
  // Preview has the same switch, on Both
  await expect(page.getByRole("radiogroup", { name: "Languages this song goes live in" }).getByRole("radio", { name: "Both" })).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("[data-region='preview'] .sl-text").first()).toContainText("Morning light");
  await page.locator(".send-live").click();
  await expect(out.locator("body")).toContainText("Morning light is breaking");
  await expect(out.locator("body")).toContainText("Anɔpa hann rebɔ");
  const sw = page.getByRole("radiogroup", { name: "Languages on the screens" });
  await sw.getByRole("radio", { name: "Twi" }).click();
  await expect(out.locator("body")).not.toContainText("Morning light is breaking");
  await sw.getByRole("radio", { name: "Both" }).click();
  await expect(out.locator("body")).toContainText("Morning light is breaking");
});

test("languages chosen for a song in three carry on to the next song with them", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "MHB 1" }).first().click();
  const chooser = page.locator("[aria-label='Languages this song goes live in']");
  await chooser.getByRole("button", { name: /English/ }).click(); // English off: Fante leads
  await chooser.getByRole("button", { name: /Twi/ }).click(); // Twi second
  await expect(page.locator("[data-region='preview'] .sl-text").first()).toContainText("Meenya");
  // another song, then this one again as a new item: the same languages
  await page.locator(".lt-row--songs", { hasText: "MHB 50" }).click();
  await page.locator(".lt-row--songs", { hasText: "MHB 1" }).first().click();
  await expect(page.locator("[data-region='preview'] .sl-text").first()).toContainText("Meenya");
  await expect(chooser.getByRole("button", { name: /Fante/ })).toContainText("1");
  await expect(chooser.getByRole("button", { name: /Twi/ })).toContainText("2");
  await expect(chooser.getByRole("button", { name: /English/ })).toHaveAttribute("aria-pressed", "false");
});

test("a triple-click sends a song, a verse or a video straight to the screens", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "Blessed Assurance" }).click({ clickCount: 3 });
  await expect(out.locator("body")).toContainText("Blessed assurance");
  await page.locator(".lib-tabs").getByText("Media").click();
  await page.locator(".wp-row--lib", { hasText: "Motion" }).click({ clickCount: 3 });
  await expect(page.locator("[data-region='live'] .mtile")).toContainText("Motion");
  await page.locator(".lib-tabs").getByText("Scriptures").click();
  await page.getByLabel("Scripture reference").fill("John 3");
  await page.locator(".lib-pane:not([hidden]) .lt-row--verses", { hasText: "for John 3:5 in" }).click({ clickCount: 3 });
  await expect(out.locator("body")).toContainText("Verse 5 of John chapter 3");
});

test("Bibles are ticked to show together, in the order ticked", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Scriptures").click();
  const vis = ".lib-pane:not([hidden]) ";
  await page.locator(vis + ".lt-node__name", { hasText: "TK" }).click();
  await page.locator(vis).getByLabel("Show NKJV").check();
  await page.locator(vis).getByLabel("Show GA").check();
  const ref = page.getByLabel("Scripture reference");
  await ref.fill("jn 3:16");
  await ref.press("Enter");
  const pv = page.locator("[data-region='preview']");
  await expect(pv).toContainText("Na sɛdeɛ Onyankopɔn");
  await expect(pv).toContainText("For God so loved");
  await expect(pv).toContainText("Ejaakɛ");
  await page.locator(".send-live").click();
  await expect(out.locator("body")).toContainText("For God so loved");
  await expect(out.locator("body")).toContainText("Ejaakɛ");
  // one taken off
  await page.locator(vis).getByLabel("Show NKJV").uncheck();
  await ref.press("Enter");
  await expect(pv).not.toContainText("For God so loved");
  await expect(pv).toContainText("Ejaakɛ");  // a click on a Bible's row changes the translation; it does not add one
  await page.locator(vis + ".lt-node--bible", { hasText: "NKJV" }).click();
  await expect(page.locator(vis).getByLabel("Show TK")).not.toBeChecked();
  await expect(page.locator(vis + ".lt-node--bible.is-selected")).toContainText("NKJV");
  await expect(page.locator(vis + ".lt-node--bible input:checked")).toHaveCount(2);
});

test("the song editor saves every change, and they are there when it opens again", async ({ page }) => {
  await page.goto("/#/control");
  const open = async (row: string) => {
    await page.locator(".lt-row--songs", { hasText: row }).first().click({ button: "right" });
    await page.locator("[data-menu-depth='0'] button", { hasText: "Edit" }).first().click();
    await expect(page.locator(".editor")).toBeVisible();
  };
  await open("MHB 1");
  const ed = page.locator(".editor");
  await ed.locator(".field--title input").fill("O For A Thousand Tongues (edited)");
  await ed.getByLabel("Hymn numbers").fill("MHB1, PAN 12");
  await ed.getByLabel("Author").fill("C. Wesley");
  // the words, side by side: English verse 1 and the Twi beside it
  const en = ed.getByLabel("English, Verse 1");
  await en.click();
  await en.press("End");
  await en.pressSequentially(" amen");
  // a tool right after typing keeps the typing
  await en.press("Control+End");
  await ed.locator(".char-btn", { hasText: "ɛ" }).first().click();
  await ed.getByLabel("Twi, Verse 1").fill("Twi line one\nTwi line two");
  // a song in three languages can take a fourth
  await expect(ed.locator("select[aria-label='Add another language']")).toBeVisible();
  await expect(ed.locator(".se-save")).toBeEnabled();
  await page.keyboard.press("Control+s");
  await expect(page.locator(".editor")).toHaveCount(0);
  await expect(page.locator(".lt-row--songs", { hasText: "(edited)" })).toBeVisible();
  // open again: all kept
  await open("(edited)");
  await expect(ed.locator(".field--title input")).toHaveValue("O For A Thousand Tongues (edited)");
  await expect(ed.getByLabel("Hymn numbers")).toHaveValue(/MHB 1, PAN 12|PAN 12, MHB 1/);
  await expect(ed.getByLabel("Author")).toHaveValue("C. Wesley");
  await expect(ed.getByLabel("English, Verse 1")).toHaveValue(/amen\n[\s\S]*ɛ$/);
  await expect(ed.getByLabel("Twi, Verse 1")).toHaveValue("Twi line one\nTwi line two");
  await expect(ed.getByLabel("Fante, Verse 1")).not.toHaveValue("");
  // the words in tabs: an edit there is kept too
  await ed.getByRole("checkbox", { name: "Side by side" }).uncheck();
  await ed.getByRole("tab", { name: /Fante/ }).click();
  await ed.getByLabel("Fante lyrics").fill("[V1]\nFante one\nFante two\n");
  await ed.locator(".se-save").click();
  await open("(edited)");
  await ed.getByRole("tab", { name: /Fante/ }).click();
  await expect(ed.getByLabel("Fante lyrics")).toHaveValue(/Fante one\nFante two/);
  // nothing saved without a title, and the reason is shown
  await ed.locator(".field--title input").fill("");
  await expect(ed.locator(".dialog__foot [role=alert]")).toContainText("title");
  await expect(ed.locator(".se-save")).toBeDisabled();
});

test("service items are chosen together and removed, duplicated or moved at once", async ({ page }) => {
  await page.goto("/#/control");
  const rows = page.locator(".lt-row--songs");
  await rows.nth(0).click();
  await rows.nth(2).click({ modifiers: ["Shift"] });
  await rows.nth(2).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: /Add 3 songs/ }).click();
  const sched = page.locator(".wp-pane--schedule li");
  await expect(sched).toHaveCount(3);
  // Ctrl+A chooses every item; the menu acts on all of them
  await sched.nth(0).click();
  await page.keyboard.press("Control+a");
  await expect(page.locator(".wp-pane--schedule li.is-picked")).toHaveCount(3);
  await sched.nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Duplicate 3 items" }).click();
  await expect(sched).toHaveCount(6);
  // Ctrl-click two, move them to the top
  const last = await sched.nth(5).locator(".wp-row__title").innerText();
  await sched.nth(0).click();
  await sched.nth(4).click({ modifiers: ["Control"] });
  await sched.nth(5).click({ modifiers: ["Control"] });
  await expect(page.locator(".wp-pane--schedule li.is-picked")).toHaveCount(3);
  await sched.nth(0).click({ modifiers: ["Control"] }); // and one taken off again
  await sched.nth(5).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move 2 items to the top" }).click();
  await expect(sched.nth(1).locator(".wp-row__title")).toHaveText(last);
  // Delete removes the chosen ones together
  await sched.nth(0).click();
  await sched.nth(1).click({ modifiers: ["Shift"] });
  await page.keyboard.press("Delete");
  await expect(sched).toHaveCount(4);
});

test("questions come up in the app's own box: Esc cancels, the button answers", async ({ page }) => {
  await page.goto("/#/control");
  const row = page.locator(".lt-row--songs", { hasText: "MHB 50" });
  await row.click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Delete" }).first().click();
  const box = page.locator(".ask");
  await expect(box).toContainText("Delete “MHB 50");
  await expect(box.getByRole("button", { name: "Delete" })).toHaveClass(/wp-btn--danger/);
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(row).toHaveCount(1);
  await row.click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Delete" }).first().click();
  await box.getByRole("button", { name: "Delete" }).click();
  await expect(row).toHaveCount(0);
});

test("Go live is the switch for the screens; sending an item is another button", async ({ page }) => {
  await page.goto("/");
  const live = page.locator("[data-region='live']");
  const go = live.locator(".golive");
  await expect(go).toHaveText("Live");
  await go.click();
  await expect(go).toHaveText("Go live");
  await expect(go).toHaveAttribute("aria-pressed", "false");
  await expect(live.getByText("You are not live")).toBeVisible();
  // an item sent now is got ready in Live, and the screens stay off
  await page.locator(".lt-row--songs", { hasText: "MHB 50" }).first().click();
  await page.locator(".ew-pane[aria-label=Preview]").getByRole("button", { name: "Send to Live", exact: true }).click();
  await expect(live).toContainText("Come, let us join");
  await expect(go).toHaveText("Go live");
  await live.locator(".live-notice").getByRole("button", { name: "Go live" }).click();
  await expect(go).toHaveText("Live");
  await expect(live.getByText("You are not live")).toHaveCount(0);
});

test("Backgrounds holds every picture and video in Media (no audio) and follows changes made there", async ({ page }) => {
  await page.goto("/");
  const bg = page.getByRole("listbox", { name: "Pictures and videos" });
  await expect(bg.getByRole("option")).toHaveCount(2); // the video and the picture; the missing file and the audio are left out
  await expect(bg).not.toContainText("Instrumental");
  await page.locator(".lib-tabs").getByText("Media").click();
  await answerDialogs(page, () => "Sunrise over the sea");
  await page.locator(".wp-row--lib", { hasText: "Sunrise" }).first().click({ button: "right" });
  await page.getByText(/Details of this/).first().click();
  await expect(bg.getByRole("option", { name: /Sunrise over the sea/ })).toBeVisible();
});

test("Preview's language switch sets this song's languages without touching the screens", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  // something on the screens first, in both languages
  await page.locator(".lt-row--songs", { hasText: "Morning Light" }).click();
  await page.locator(".send-live").click();
  await expect(out.locator("body")).toContainText("Morning light is breaking");
  // Preview: only Twi for this song; the screens stay as they are
  const pv = page.getByRole("radiogroup", { name: "Languages this song goes live in" });
  await pv.getByRole("radio", { name: "Twi" }).click();
  await expect(page.locator("[data-region='preview'] .sl-text").first()).not.toContainText("Morning light");
  await expect(out.locator("body")).toContainText("Morning light is breaking");
  // it goes live in Twi, and the Live switch says so
  await page.locator(".send-live").click();
  await expect(out.locator("body")).not.toContainText("Morning light is breaking");
  const sw = page.getByRole("radiogroup", { name: "Languages on the screens" });
  await expect(sw.getByRole("radio", { name: "Twi" })).toHaveAttribute("aria-checked", "true");
  // the Live switch still works: Both brings English back
  await sw.getByRole("radio", { name: "Both" }).click();
  await expect(out.locator("body")).toContainText("Morning light is breaking");
});

test("a screen splits into views: the words in one, a picture in another, text in a bar; Blank hides them", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lt-row--songs", { hasText: "MHB 1" }).first().click();
  await page.locator(".send-live").click();
  await openCanvas(page);
  // a screen with no views starts at the layouts
  await page.getByRole("dialog", { name: "Choose a layout" }).getByRole("button", { name: /Squeeze bar/ }).click();
  await page.getByRole("button", { name: "View: Information" }).click();
  await page.getByLabel("What this view shows").selectOption("media");
  await page.getByLabel("Picture or video").selectOption({ label: "Sunrise (picture)" });
  await page.getByRole("button", { name: "Save and use on this screen" }).click();
  await expect(page.getByRole("status").filter({ hasText: "now shows this canvas" })).toBeVisible();
  // the output: three views, each with its own thing
  await expect(out.locator(".cv__view")).toHaveCount(3);
  await expect(out.locator(".cv__view[data-view='Information'] img")).toHaveCount(1);
  await expect(out.locator(".cv__view[data-view='Lower bar']")).toContainText("Welcome");
  await expect(out.locator(".cv__view[data-view='Main']")).toContainText("O For a thousand tongues");
  // Blank empties every view
  await page.getByRole("button", { name: "Blank", exact: true }).first().click();
  await expect(out.locator(".cv__view[data-view='Information'] img")).toHaveCount(0);
  await expect(out.locator(".cv__view[data-view='Lower bar']")).not.toContainText("Welcome");
});

test("a canvas view moves with the arrow keys, and the canvas is kept with the screen", async ({ page }) => {
  await page.goto("/#/control");
  await openCanvas(page);
  await page.getByRole("dialog", { name: "Choose a layout" }).getByRole("button", { name: /Picture in picture/ }).click();
  const inset = page.getByRole("button", { name: "View: Inset" });
  await inset.click();
  await page.getByRole("tab", { name: "Place" }).click();
  await expect(page.locator(".cve__num", { hasText: "Left" }).locator("input")).toHaveValue("68");
  await inset.press("Shift+ArrowLeft");
  await expect(page.locator(".cve__num", { hasText: "Left" }).locator("input")).toHaveValue("63");
  await page.getByRole("tab", { name: "Content" }).click();
  await page.getByLabel("View name").fill("Camera corner");
  await page.getByRole("button", { name: "Save and use on this screen" }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  // closed and opened again: the same views
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await openCanvas(page);
  await expect(page.getByRole("dialog", { name: "Choose a layout" })).toHaveCount(0);
  await page.getByRole("button", { name: "View: Camera corner" }).click();
  await page.getByRole("tab", { name: "Place" }).click();
  await expect(page.locator(".cve__num", { hasText: "Left" }).locator("input")).toHaveValue("63");
});

test("the package export lists what goes in before saving", async ({ page }) => {
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.locator(".palette__input").fill("Export a Worship Presenter package");
  await page.keyboard.press("Enter");
  const what = () => page.getByLabel("What goes in");
  await expect(what()).toContainText("songs: every song in the library now");
  await expect(what()).toContainText("themes:");
  await page.getByLabel(/Themes, with their pictures/).uncheck();
  await expect(what()).not.toContainText("themes:");
});

test("a hymn number typed from anywhere shows its song, Enter previews it, Shift+Enter puts it on the screens", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.type("50");
  const box = page.getByLabel(/Hymn number, song or scripture/);
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("50");
  const hits = page.getByRole("listbox", { name: "What this may be" });
  await expect(hits.getByRole("option").first()).toContainText("MHB 50");
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("");
  await expect(page.locator("[data-region='preview']")).toContainText("MHB 50");
  // the box is left: the arrow keys drive Live again; Shift+Enter goes straight on
  await expect(box).not.toBeFocused();
  await page.keyboard.type("MHB 1");
  await expect(hits.getByRole("option").first()).toContainText("MHB 1");
  await page.keyboard.press("Shift+Enter");
  await expect(out.locator("body")).toContainText("O For a thousand tongues");
});

test("the check before the service looks at every item of the service order and leads to the problem", async ({ page }) => {
  await answerDialogs(page);
  await page.goto("/#/control");
  const rows = page.locator(".lt-row--songs");
  await expect(rows.first()).toBeVisible();
  // two songs in the service, then one is deleted from the library
  await rows.nth(0).click();
  await rows.nth(1).click({ modifiers: ["Control"] });
  await rows.nth(1).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Add 2 songs" }).click();
  const before = await rows.count();
  await rows.nth(1).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: /^Delete$/ }).click();
  await expect(rows).toHaveCount(before - 1);
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.getByRole("button", { name: "Check before the service" }).click();
  const panel = page.getByRole("dialog", { name: "Check before the service" });
  const bad = panel.locator(".opn__item--bad", { hasText: "deleted from the library" });
  await expect(bad).toHaveCount(1);
  // problems come first, and Fix leads to the item
  await expect(panel.locator(".opn__item").first()).toHaveClass(/opn__item--bad/);
  await bad.getByRole("button", { name: "Fix" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator(".wp-pane--schedule li.is-selected")).toHaveCount(1);
  await expect(page.locator(".wp-pane--schedule li").nth(1)).toHaveClass(/is-selected/);
});

test("after a crash mid-service the same slide is back on the screens by itself; hours later it asks", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control?crash");
  // slide 2 of the first item, with no click
  await expect(out.locator("body")).toContainText("The glories of my God and King");
  await expect(page.getByText(/closed unexpectedly and started again/)).toBeVisible();
  await expect(page.locator(".recovery")).toHaveCount(0);

  // the next morning: nothing goes up by itself; the operator is asked
  const later = await context.newPage();
  await later.goto("/#/control?powercut");
  await expect(later.locator(".recovery")).toContainText("Pick up where you were");
});

test("planned lengths show in the service order, and the run of show says on time or over", async ({ page }) => {
  await answerDialogs(page, () => "4:30");
  await page.goto("/#/control");
  const rows = page.locator(".lt-row--songs");
  await rows.nth(0).click();
  await rows.nth(1).click({ modifiers: ["Control"] });
  await rows.nth(1).click({ button: "right" });
  await page.locator("[data-menu-depth='0'] button", { hasText: "Add 2 songs" }).click();
  const sched = page.locator(".wp-pane--schedule li");
  await sched.nth(0).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Planned length/ }).click();
  await expect(sched.nth(0).locator(".wp-row__plan")).toHaveText("4′30″");
  // typical lengths for the rest, from the command palette
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+k");
  await page.locator(".palette__input").fill("Plan the service");
  await page.keyboard.press("Enter");
  await expect(sched.nth(1).locator(".wp-row__plan")).toHaveText("4′");
  await expect(page.locator(".wp-pane--schedule .wp-subhead")).toContainText("8 min 30 s planned");
  const ros = page.getByRole("status", { name: "Run of show" });
  await expect(ros).toContainText("the clock starts with the first item sent to Live");
  // the first item goes on: the clock starts, on time
  await sched.nth(0).dblclick();
  await expect(ros).toContainText("On time");
  await expect(ros).toContainText("ends ≈");
});

test("Ctrl+Alt+E, O, N type ɛ ɔ ŋ in any text box, and tone marks go on the letter before", async ({ page }) => {
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  const search = page.getByPlaceholder(/Title, a line/);
  await search.click();
  let want = "";
  for (const [k, adds] of [["Ny", "Ny"], ["Control+Alt+KeyO", "ɔ"], ["Control+Alt+KeyN", "ŋ"], ["m", "m"], ["Control+Alt+KeyO", "ɔ"], ["Control+Alt+Shift+KeyE", "Ɛ"], ["e", "e"], ["Control+Alt+Quote", "\u0301"]]) {
    if (k.includes("+")) await page.keyboard.press(k);
    else await page.keyboard.type(k);
    want += adds;
    await expect(search).toHaveValue(want);
  }
});

test("? shows every keyboard shortcut, with the Live keys this computer is set to", async ({ page }) => {
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Shift+Slash");
  const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(sheet).toContainText("Send what is in Preview to Live");
  await expect(sheet).toContainText("Ctrl+Alt+E");
  await expect(sheet.locator(".ks__row", { hasText: "Blank" })).toContainText("Esc");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  // typed in a box, ? is just a question mark
  const search = page.getByPlaceholder(/Title, a line/);
  await search.click();
  await page.keyboard.type("who?");
  await expect(search).toHaveValue("who?");
  await expect(sheet).toHaveCount(0);
});

test("a new install gets a short getting-ready list that ticks itself off; a set-up library never sees it", async ({ page }) => {
  await page.goto("/#/control?fresh");
  const gs = page.getByRole("complementary", { name: "Getting started" });
  await expect(gs).toContainText("Getting ready for your first service");
  await expect(gs).toContainText("0 of 4");
  // the screen step opens the screen setup
  await gs.getByRole("button", { name: "Set up a screen" }).click();
  await expect(page.getByRole("dialog").first()).toBeVisible();
  await page.keyboard.press("Escape");
  // closed: it does not come back
  await gs.getByRole("button", { name: "Close getting started" }).click();
  await expect(gs).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".wp-pane--schedule")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Getting started" })).toHaveCount(0);

  // songs and Bibles already there (no screen chosen yet): those steps come ticked
  const other = await page.context().newPage();
  await other.goto("/#/control");
  await other.evaluate(() => (sessionStorage.setItem("gs-test", "1"), localStorage.removeItem("wp-getting-started")));
  await other.reload();
  const list = other.getByRole("complementary", { name: "Getting started" });
  await expect(list).toContainText("2 of 4");
  await expect(list.locator("li.is-done")).toHaveText([/Bring in your songs/, /Add a Bible/]);
});

test("a theme can put two languages in one box: one after the other, or line by line", async ({ page, context }) => {
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Themes").click();
  await page.locator(".lt-theme").first().dblclick();
  const where = page.locator("label.prop:has(> span:text-is('Where they go')) select");
  await where.selectOption("together");
  await page.getByRole("button", { name: /^Save Ctrl/ }).first().click();
  await page.locator(".wp-wstab", { hasText: "Service" }).click();
  await page.locator(".lib-tabs").getByText("Songs").click();
  await page.locator(".lt-row--songs", { hasText: "Morning Light" }).click();
  await page.locator(".send-live").click();
  // both languages in the words box, English first; the second language's own box is empty
  const words = out.locator("[data-field='lyrics']");
  await expect(words).toContainText("Morning light");
  await expect(words.locator("[data-paired]").first()).toBeVisible();
  await expect(out.locator("[data-field='second']")).toHaveCount(0);
  const text = (await words.innerText()).split("\n").filter((l) => l.trim());
  const firstPaired = await words.locator("[data-paired]").first().innerText();
  expect(text.indexOf(firstPaired.trim())).toBeGreaterThan(text.findIndex((l) => l.includes("Morning light")));
});

test("a picture in Preview stays in its monitor and card, like a video", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Media").click();
  for (const name of ["Sunrise", "Motion loop"]) {
    await page.locator(".wp-row--lib", { hasText: name }).first().click();
    const pane = page.locator(".ew-pane[aria-label=Preview]");
    await expect(pane.locator(".mtile").first()).toBeVisible();
    const mon = await pane.locator(".ew-out__mon").boundingBox();
    const pic = await pane.locator(".ew-out__mon img, .ew-out__mon video").first().boundingBox();
    expect(mon!.height, `${name}: the monitor has its 16:9 height`).toBeGreaterThan(mon!.width * 0.5);
    expect(pic!.width, `${name}: the picture stays inside the monitor`).toBeLessThanOrEqual(mon!.width + 1);
    expect(pic!.height).toBeLessThanOrEqual(mon!.height + 1);
  }
});

test("a web page shows the page itself in Preview (https:// added for you)", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator("button[aria-label='Add a web page']").click();
  // two questions in a row: the address, then its name
  await page.locator(".ask input").fill("example.com");
  await page.locator(".ask__foot .wp-btn").last().click();
  await expect(page.locator(".ask input")).toHaveValue("example.com");
  await page.locator(".ask input").fill("Example");
  await page.locator(".ask__foot .wp-btn").last().click();
  await page.locator(".wp-pane--schedule li", { hasText: "Example" }).click();
  const frame = page.locator(".tv--web iframe").first();
  await expect(frame).toHaveAttribute("src", "https://example.com");
  await expect(page.locator(".tv-web__tag").first()).toContainText("example.com");
});

test("Settings: a search finds the page, and old page names still open the right one", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator("button", { hasText: "Settings" }).first().click();
  await page.getByLabel("Find a setting").fill("ndi");
  await expect(page.locator(".wp-settings__cat")).toHaveText([/Screens and outputs/]);
  await page.getByLabel("Find a setting").press("Enter");
  await expect(page.locator(".wp-settings__head h2")).toHaveText("Screens and outputs");
  await page.getByLabel("Find a setting").fill("backup");
  await page.locator(".wp-settings__cat").first().click();
  await expect(page.locator(".wp-settings__head h2")).toHaveText("Import, backups and sync");
  // the command palette's "Backups" lands on the page that now holds backups
  await page.getByRole("button", { name: "Service", exact: true }).first().click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Profiles");
  await page.keyboard.press("Enter");
  await expect(page.locator(".wp-settings__head h2")).toHaveText("Import, backups and sync");
});

test("a song chosen on a phone comes into Preview or onto the service order", async ({ page }) => {
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  const before = await page.locator(".wp-pane--schedule li").count();
  // what the app's remote server sends the service window (see remote.rs)
  await page.evaluate(() => (window as unknown as { __wpControl: (a: string) => void }).__wpControl("add-song:2:MHB 50"));
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(before + 1);
  await expect(page.locator(".wp-pane--schedule li").last()).toContainText("MHB 50");
  await page.evaluate(() => (window as unknown as { __wpControl: (a: string) => void }).__wpControl("preview-song:2:MHB 50"));
  await expect(page.locator(".ew-pane[aria-label=Preview]")).toContainText("MHB 50");
});

test("theme editor: a layer copies to another theme, and a lower third's scripture layout stays a lower third", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Themes").click();
  await page.locator(".lt-theme").first().dblclick();
  const layers = page.locator(".te__layers li");
  // copy the words layer of the first theme
  await page.locator(".te__layer").first().click();
  await page.getByRole("button", { name: "Copy layer" }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  // the lower third: paste it in, then look at its Scripture page
  await page.getByRole("button", { name: /^Lower third \d/ }).click();
  await page.locator(".lt-theme").first().dblclick();
  await expect(page.locator(".te__name")).toContainText(/lower/i);
  await expect(layers.first()).toBeVisible();
  const before = await layers.count();
  await page.getByRole("button", { name: "Paste layer" }).click();
  await expect(layers).toHaveCount(before + 1);
  await page.keyboard.press("Control+z");
  await expect(layers).toHaveCount(before);
  await page.getByRole("tab", { name: "Scripture" }).click();
  const box = async (sel: string) => {
    const c = (await page.locator(".te__canvas").boundingBox())!;
    const b = (await page.locator(`.te__canvas ${sel}`).first().boundingBox())!;
    return (b.y - c.y) / c.height;
  };
  expect(await box("[data-field='lyrics']")).toBeGreaterThan(0.6);
  await expect(page.locator(".te__layer", { hasText: "Reference" })).toHaveCount(1);
  // and any theme's layout can be taken over (here the song theme's, as scripture)
  const pick = page.getByLabel("Copy layout from");
  const first = await pick.locator("optgroup[label='Songs layouts'] option").first().getAttribute("value");
  await pick.selectOption(first!);
  expect(await box("[data-field='lyrics']")).toBeLessThan(0.3);
  await expect(page.locator(".te__dirty")).toBeVisible();
});

test("a background stays on when its tile is clicked twice, and the panel says when Media off hides it", async ({ page }) => {
  await page.goto("/#/control");
  const tile = page.locator(".bg-dock__grid li").nth(1);
  await tile.locator("button").dblclick();
  await expect(tile).toHaveAttribute("aria-selected", "true");
  await page.locator(".wp-bar button", { hasText: "Media" }).first().click();
  const note = page.locator(".bg-dock__note");
  await expect(note).toContainText("Media is off");
  await note.getByRole("button", { name: "Turn media on" }).click();
  await expect(note).toHaveCount(0);
  await expect(tile).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Theme's own background" }).click();
  await expect(tile).toHaveAttribute("aria-selected", "false");
});

test("theme editor: in one box, the second language still has its own colour, bold and size", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Themes").click();
  await page.locator(".lt-theme").first().dblclick();
  await expect(page.locator(".te__layers li").first()).toBeVisible();
  await page.getByLabel("Where they go").selectOption("together");
  const box = page.locator(".te__second");
  await expect(box).toBeVisible();
  await box.getByLabel("Bold").check();
  await box.locator("input[type=color]").first().fill("#3b82f6");
  await box.getByLabel("Second language size").fill("100");
  // room between the two: the second language moves down by it
  const apart = () => page.locator(".te__canvas [data-field='lyrics']").first().evaluate((l) => {
    const p = [...l.querySelectorAll("p")];
    const i = p.findIndex((x) => x.hasAttribute("data-paired"));
    return (p[i].getBoundingClientRect().top - p[i - 1].getBoundingClientRect().bottom) / parseFloat(getComputedStyle(p[i - 1]).fontSize);
  });
  const near = await apart();
  await box.getByLabel("Space between the languages").fill("100");
  await expect.poll(async () => (await apart()) - near).toBeGreaterThan(0.3);
  const paired = page.locator(".te__canvas [data-paired]").first();
  await expect(paired).toHaveCSS("color", "rgb(59, 130, 246)");
  await expect(paired).toHaveCSS("font-weight", "700");
  // the first language keeps its own colour
  const first = page.locator(".te__canvas [data-field='lyrics'] p:not([data-paired])").first();
  await expect(first).not.toHaveCSS("color", "rgb(59, 130, 246)");
});


/** A screen's canvas lives with the screen: Settings → Screens and outputs → its canvas button. */
async function openCanvas(page: import("@playwright/test").Page) {
  await page.locator("button", { hasText: "Settings" }).first().click();
  await page.getByRole("button", { name: /Split this screen into views…|Edit this screen's canvas…/ }).click();
}

// ---------- 22 December: updates, the phone remote, old scripture layouts, icons ----------

test("a look for updates that failed is tried again, and Later stays quiet", async ({ page }) => {
  await page.clock.install();
  await page.goto("/#/control?noupdate"); // no internet at the first look
  await expect(page.locator(".golive")).toBeVisible();
  const offer = page.getByText(/Worship Presenter 0\.2\.0 is available/);
  await page.clock.runFor(9_000);
  await expect(offer).toHaveCount(0);
  // jumped, not played: ten minutes frame by frame take half a minute on a slow computer
  await page.clock.fastForward(10 * 60_000 + 1_000);
  await page.clock.runFor(1_000);
  await expect(offer).toBeVisible();
  await page.getByRole("button", { name: "Later" }).click();
  await page.clock.fastForward(4 * 3600_000 + 1_000);
  await page.clock.runFor(1_000);
  await expect(offer).toHaveCount(0);
});

test("a remote left on says what it is waiting for, and can be turned off", async ({ page }) => {
  await page.goto("/#/control?remotewait");
  await page.locator("button", { hasText: "Settings" }).first().click();
  await page.getByRole("navigation", { name: "Settings" }).getByRole("button", { name: "Remote and buttons" }).click();
  const waiting = page.getByText(/will start by itself\. Waiting: This computer is not on a network/);
  await expect(waiting).toBeVisible();
  await page.getByRole("button", { name: "Turn it off" }).click();
  await expect(waiting).toHaveCount(0);
});

test("old scripture layouts are compared, fixed and not asked about again", async ({ page }) => {
  await page.goto("/#/control?oldthemes");
  await page.getByRole("button", { name: "Compare and fix…" }).click();
  const box = page.getByRole("dialog", { name: "Match readings to songs" });
  await expect(box).toBeVisible();
  await page.keyboard.press("Escape"); // closes the box only
  await expect(box).toHaveCount(0);
  await page.getByRole("button", { name: "Compare and fix…" }).click();
  await box.getByRole("button", { name: /^Change \d+ theme/ }).click();
  await expect(page.getByText(/Readings now match the songs in \d+ theme/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Compare and fix…" })).toHaveCount(0);
});

test("buttons use icons, not text symbols", async ({ page }) => {
  await page.goto("/#/control");
  await expect(page.locator(".golive")).toBeVisible();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  const symbols = await page.evaluate(() => [...document.querySelectorAll("button")].map((b) => b.textContent ?? "").filter((t) => /[▾▸▲▼●○◌■▶▭◩↑↓⟲↺⋯×‹›]/.test(t)));
  expect(symbols).toEqual([]);
});

for (const [w, h] of [[1366, 768], [1440, 900]]) {
  test(`every Live tool fits in the Live pane at ${w}×${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/#/control");
    await page.locator(".lt-row--songs").first().click();
    await page.locator(".send-live").click();
    const last = page.locator(".wp-live-tools").getByRole("button", { name: "Stage", exact: true });
    await expect(last).toBeVisible();
    const [b, row] = [await last.boundingBox(), await page.locator(".wp-live-tools").boundingBox()];
    expect(b!.x + b!.width).toBeLessThanOrEqual(row!.x + row!.width);
  });
}

test("on a 1366×768 laptop every language button shows, and Live has room for slides", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/#/control");
  await page.locator(".lt-row--songs").first().click();
  await page.locator(".send-live").click();
  await expect(page.locator(".wp-live-tools")).toBeVisible();
  for (const pane of ["Preview", "Live"]) {
    const sw = page.locator(`.ew-pane[aria-label="${pane}"] .lang-switch`).first();
    const [seen, all] = await sw.evaluate((e) => [e.clientWidth, e.scrollWidth]);
    expect(all, `${pane}: nothing cut off`).toBeLessThanOrEqual(seen);
  }
  const room = await page.locator('.ew-pane[aria-label="Live"] .ew-scroll').evaluate((e) => e.clientHeight);
  expect(room).toBeGreaterThanOrEqual(170); // it was 82
});

test("theme editor: the brand colours are round, on a line of their own", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Themes").click();
  await page.locator(".lt-theme").first().dblclick();
  const b = await page.locator(".prop__brand button").first().boundingBox();
  expect(Math.round(b!.width)).toBe(20);
  expect(Math.round(b!.height)).toBe(20);
});

test("the stream monitor shows what is sent and who receives it, closes easily, or stays when kept open", async ({ page }) => {
  await page.goto("/#/control?sending");
  const open = async () => {
    await page.getByRole("button", { name: "Tools", exact: true }).click();
    await page.getByRole("button", { name: "Stream monitor", exact: true }).click();
  };
  const mon = page.getByRole("dialog", { name: "Stream monitor" });
  await open();
  await expect(mon.getByText("Received by 1 program")).toBeVisible();
  await expect(mon.getByText("Nothing is receiving it")).toBeVisible();
  await expect(mon.getByRole("img", { name: "What Livestream is sending" })).toBeVisible();
  // Esc closes it, and does not blank the screens
  await page.keyboard.press("Escape");
  await expect(mon).toHaveCount(0);
  await expect(page.locator(".wp-service-actions button", { hasText: "Blank" })).toHaveAttribute("aria-pressed", "false");
  await open();
  await page.locator(".lt-row--songs").first().click();
  await expect(mon).toHaveCount(0); // a click outside
  await open();
  await mon.getByRole("button", { name: "Keep open" }).click();
  await page.locator(".lt-row--songs").first().click();
  await expect(mon).toBeVisible();
  await page.reload();
  await expect(mon).toBeVisible(); // still there next time
  // kept open, it leaves all of Live free (its next and previous buttons too)
  await expect
    .poll(async () => (await mon.boundingBox())!.y - (await page.locator('.ew-pane[aria-label="Live"]').boundingBox().then((b) => b!.y + b!.height)))
    .toBeGreaterThanOrEqual(0);
  await mon.getByRole("button", { name: "Close the stream monitor" }).click();
  await expect(mon).toHaveCount(0);
});

test("Test NDI says it works, or what to do", async ({ page }) => {
  await page.goto("/#/control?sending");
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.getByRole("button", { name: "Stream monitor", exact: true }).click();
  await page.getByRole("button", { name: "Test NDI", exact: true }).click();
  await expect(page.getByText("NDI works on this computer.")).toBeVisible();
  await expect(page.getByText("Moving smoothly, 30 pictures a second.")).toBeVisible();
  // in Settings, on a computer without NDI
  await page.goto("/#/control");
  await page.reload();
  await page.locator("button", { hasText: "Settings" }).first().click();
  await page.getByRole("button", { name: "Test NDI", exact: true }).click();
  await expect(page.getByText("NDI is not working yet.")).toBeVisible();
  await expect(page.getByText(/The NDI Runtime is not installed/)).toBeVisible();
});

test("NDI is chosen on a screen, carries the screen's name, and follows a rename without a complaint", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator("button", { hasText: "Settings" }).first().click();
  // no separate senders any more
  await expect(page.getByText("Main over NDI")).toHaveCount(0);
  await expect(page.getByText("Lower third over NDI")).toHaveCount(0);
  await expect(page.getByText("NDI groups")).toHaveCount(0);
  await page.locator(".oo-item", { hasText: "Stage" }).first().click();
  await page.getByLabel("Output monitor").selectOption("ndi");
  await page.getByLabel("Screen name").fill("Livestream");
  await page.locator(".oo").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved. Sending as “Livestream”.")).toBeVisible();
  await expect(page.locator(".oo-item.is-selected")).toContainText("Sending over NDI");
  // renamed: said before saving, then sent under the new name
  await page.getByLabel("Screen name").fill("Online church");
  await expect(page.getByText("Saving renames the stream to “Online church”.")).toBeVisible();
  await page.getByLabel("Send this computer's sound with it").check();
  await page.locator(".oo").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved. Sending as “Online church”.")).toBeVisible();
  await expect(page.getByText(/in use|the same name/i)).toHaveCount(0);
  await expect(page.getByLabel("Send this computer's sound with it")).toBeChecked();
});

test("a see-through screen sent over NDI is drawn on the key green, a solid one is not", async ({ page }) => {
  const behind = async () => (await page.locator(".output").waitFor(), await page.evaluate(() => [document.body, document.querySelector(".output")!].map((e) => getComputedStyle(e).backgroundColor)));
  await page.goto("/#/output/alternate/keyed");
  await expect.poll(behind).toEqual(["rgb(0, 255, 0)", "rgb(0, 255, 0)"]);
  await page.goto("/#/output/alternate");
  await page.reload();
  await page.locator(".output").waitFor();
  expect((await behind())[0]).not.toBe("rgb(0, 255, 0)"); // on a monitor
});

test("a screen is added in one window: name, look and where it goes", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator("button", { hasText: "Settings" }).first().click();
  const box = page.getByRole("dialog", { name: "Add a screen" });
  await page.getByRole("button", { name: "+ Add screen" }).click();
  await expect(box).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await page.getByRole("button", { name: "+ Add screen" }).click();
  await box.getByRole("button", { name: "Add screen" }).click();
  await expect(box.getByRole("alert")).toHaveText("Give the screen a name.");
  await box.getByLabel("Name of the new screen").fill("Stage");
  await box.getByRole("button", { name: "Add screen" }).click();
  await expect(box.getByRole("alert")).toContainText("already a screen called “Stage”");
  await box.getByLabel("Name of the new screen").fill("Livestream");
  await box.getByRole("radio", { name: "Lower third" }).click();
  await expect(box.getByLabel("Where the new screen goes")).toHaveValue("ndi"); // offered, can be changed
  await box.getByRole("button", { name: "Add screen" }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByText("Added. Sending over NDI as “Livestream”.")).toBeVisible();
  await expect(page.getByLabel("Screen name")).toHaveValue("Livestream");
  await expect(page.getByLabel("Output monitor")).toHaveValue("ndi");
  await expect(page.getByLabel("Alpha channel")).toHaveCount(0); // a lower third is always see-through
});

test("an NDI screen that cannot be sent is said at once, and in the bottom bar", async ({ page }) => {
  await page.goto("/#/control?ndifail");
  await expect(page.getByText(/“Lower third”: Not being sent over NDI: The NDI Runtime is not installed/)).toBeVisible();
  await expect(page.locator(".wp-status")).toContainText("Lower third: NDI not being sent");
  // and Go live with nothing chosen says what is missing
  await page.goto("/#/control");
  await page.reload();
  await expect(page.locator(".wp-status")).toContainText("Lower third: NDI");
  await page.locator(".wp-control").waitFor();
  await page.keyboard.press("F5");
  await expect(page.getByText(/Nothing is in Preview/)).toBeVisible();
});

test("a screen's canvas shows on the operator's monitor too, not only on the projector", async ({ page }) => {
  await page.goto("/#/control");
  await openCanvas(page);
  await page.getByText("Squeeze bar", { exact: true }).click();
  await page.getByRole("button", { name: "Save and use on this screen" }).click();
  await expect(page.getByRole("status").filter({ hasText: "now shows this canvas" })).toBeVisible();
  await page.getByRole("button", { name: "Return to service" }).click();
  const mon = page.locator(".scr.is-watched .cvm");
  await expect(mon.locator("[data-view='Lower bar']")).toContainText("Welcome");
  await expect(mon.locator("[data-view='Main'] .tv").first()).toBeVisible();
});

test("squeeze back: made once, brought on with one click on the screens and the monitors, and it goes back", async ({ page, context }) => {
  await page.goto("/#/control");
  const main = await context.newPage();
  await main.goto("/#/output/main");
  const stream = await context.newPage();
  await stream.goto("/#/output/alternate");
  await page.bringToFront();
  await page.locator(".lt-row--songs").first().dblclick();
  await expect(page.locator('.ew-pane[aria-label="Preview"]')).toContainText("O For a thousand tongues");
  await page.keyboard.press("F5");
  await expect(main.locator(".sq__pic")).toContainText("O For a thousand tongues");
  // make one
  await page.getByRole("button", { name: "Squeeze", exact: true }).click();
  await page.getByRole("button", { name: "New squeeze back" }).click();
  await page.getByRole("button", { name: /^Plain layouts/ }).click();
  await page.getByText("L-shape", { exact: true }).click();
  await page.getByRole("button", { name: "View: First line" }).click();
  await page.getByLabel("Text", { exact: true }).fill("MoMo: 024 555 0100");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved. Bring it on with Squeeze, in the service.")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  // the picture is the same element before, during and after (a video keeps playing)
  await main.locator(".sq__pic").evaluate((e) => ((e as HTMLElement).dataset.same = "yes"));
  await page.getByRole("button", { name: "Squeeze", exact: true }).click();
  const go = page.getByRole("button", { name: "Offering", exact: true });
  await go.click();
  await expect(go).toHaveAttribute("aria-pressed", "true");
  await expect(main.locator(".sq")).toHaveAttribute("data-squeezed", "Offering");
  await expect(main.getByText("MoMo: 024 555 0100")).toBeVisible();
  await expect.poll(() => main.locator(".sq__pic").evaluate((e) => Math.round(e.getBoundingClientRect().width / innerWidth * 100))).toBe(75);
  await expect(page.locator(".scr.is-watched")).toContainText("MoMo: 024 555 0100");
  await expect(stream.locator(".sq")).not.toHaveAttribute("data-squeezed", /./); // the lower third is left alone
  // the next slide goes into the box; Blank takes everything away
  await page.keyboard.press("Escape");
  await page.locator(".ew-pane[aria-label=Live]").getByRole("button", { name: "Next slide" }).click();
  await expect(main.locator(".sq__pic")).toContainText("The glories of my God");
  await page.locator(".wp-service-actions button", { hasText: "Blank" }).click();
  await expect(main.getByText("MoMo: 024 555 0100")).toHaveCount(0);
  await page.locator(".wp-service-actions button", { hasText: "Blank" }).click();
  await expect(main.getByText("MoMo: 024 555 0100")).toBeVisible();
  // and back
  await page.getByRole("button", { name: "Squeeze", exact: true }).click();
  await page.getByRole("button", { name: "Go back" }).click();
  await expect(main.getByText("MoMo: 024 555 0100")).toHaveCount(0);
  await expect.poll(() => main.locator(".sq__pic").evaluate((e) => [Math.round(e.getBoundingClientRect().width / innerWidth * 100), (e as HTMLElement).dataset.same].join())).toBe("100,yes");
});

test("squeeze back: goes back by itself, and can be a macro's step", async ({ page }) => {
  await page.goto("/#/control");
  await page.evaluate(() => localStorage.setItem("wp-mock-squeezes", JSON.stringify([{ id: 7, name: "Notice", ms: 200, motion: "fade", screens: [], seconds: 3, canvas: { background: "#0b1a33", views: [{ id: "a", name: "A", x: 0, y: 0, w: 60, h: 60, content: { kind: "program" }, background: null, opacity: 1, border: null, radius: 0 }] } }])));
  await page.reload();
  await page.getByRole("button", { name: "Squeeze", exact: true }).click();
  const go = page.getByRole("button", { name: "Notice", exact: true });
  await go.click();
  await expect(page.getByText(/On, goes back in \d s/)).toBeVisible();
  await expect(go).toHaveAttribute("aria-pressed", "false", { timeout: 8000 });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Macros", exact: true }).click();
  await page.getByRole("button", { name: /New macro/ }).click();
  await expect(page.locator("option", { hasText: "Squeeze back on" }).first()).toBeAttached();
});

test("the monitors show what lies over the slides as the screen does: props, alert, timer, logo", async ({ page, context }) => {
  await page.goto("/#/control");
  const main = await context.newPage();
  await main.goto("/#/output/main");
  await page.bringToFront();
  await page.locator(".lt-row--songs").first().dblclick();
  await expect(page.locator('.ew-pane[aria-label="Preview"]')).toContainText("O For a thousand tongues");
  await page.keyboard.press("F5");
  const mon = page.locator(".scr.is-watched .mon-all");
  // a prop, at its own size on the screen (it was 12 pixels, from the theme editor's style)
  await page.getByRole("button", { name: /^Props/ }).click();
  await page.locator(".prp__row button", { hasText: "Sermon title" }).first().click();
  await page.locator(".opn__head button", { hasText: "Close" }).click();
  await expect(mon.locator(".prop__text")).toContainText("Grace upon grace");
  const share = await main.locator(".prop__text").evaluate((e) => (parseFloat(getComputedStyle(e).fontSize) / innerHeight) * 100);
  expect(share).toBeCloseTo(4, 0);
  // an alert
  await page.locator(".wp-bar button", { hasText: "Alert" }).click();
  await page.locator(".popover textarea, .popover input[type=text], .popover input:not([type])").first().fill("Car GT 1234 is blocking the gate");
  await page.locator(".popover").getByRole("button", { name: /^Show/ }).first().click();
  await expect(main.locator(".cue-alert")).toContainText("GT 1234");
  await expect(mon.locator(".cue-alert")).toContainText("GT 1234");
  // the logo
  await page.keyboard.press("Escape");
  await page.locator(".wp-service-actions button", { hasText: "Logo" }).click();
  await expect(mon.locator(".output__logo")).toBeVisible();
});

test("squeeze back: a QR code and a countdown, filled from the offering slide", async ({ page, context }) => {
  await page.goto("/#/control");
  await page.evaluate(() => localStorage.setItem("wp-offering", JSON.stringify({ title: "Offering", qr: "https://pay.example.org/give", lines: [{ network: "MTN MoMo", number: "024 555 0100", name: "Church account" }], message: "" })));
  const main = await context.newPage();
  await main.goto("/#/output/main");
  await page.bringToFront();
  await page.getByRole("button", { name: "Squeeze", exact: true }).click();
  await page.getByRole("button", { name: "New squeeze back" }).click();
  await page.getByRole("button", { name: /^Plain layouts/ }).click();
  await page.getByText("Offering with QR code", { exact: true }).click();
  await page.getByRole("button", { name: "View: Under the code" }).click();
  await page.getByLabel("What this view shows").selectOption("countdown");
  await page.getByLabel("What it counts").selectOption("back");
  await page.getByRole("button", { name: "Movement and screens" }).click();
  await page.getByText("Goes back by itself").click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Squeeze", exact: true }).click();
  await page.getByRole("button", { name: "Offering", exact: true }).click();
  await expect(main.getByText("MTN MoMo: 024 555 0100")).toBeVisible();
  await expect(main.getByRole("img", { name: "QR code" })).toBeVisible();
  await expect(main.locator("[data-view='Under the code']")).toContainText(/^(1:0\d|0:5\d)$/);
  await expect(page.locator(".scr.is-watched svg.cv__qr")).toBeVisible();
});

test("the theme editor shows the whole screen, whatever its shape, and the samples keep that shape", async ({ page }) => {
  await openThemeEditor(page);
  for (const [w, h] of [[1024, 768], [1280, 800], [1920, 1080], [3000, 1000], [1080, 1920]]) {
    await page.evaluate((a) => document.documentElement.style.setProperty("--wp-aspect", a), `${w} / ${h}`);
    await expect
      .poll(() =>
        page.evaluate((ratio) => {
          const box = (q: string) => document.querySelector(q)!.getBoundingClientRect();
          const [room, big, small] = [box(".te__canvas"), box(".te__canvas > .tv"), box(".te__stylepic > .tv")];
          const right = (r: DOMRect) => Math.abs(r.width / r.height - ratio) / ratio < 0.02;
          return { inside: big.top >= room.top && big.bottom <= room.bottom && big.left >= room.left && big.right <= room.right, big: right(big), small: right(small) };
        }, w / h),
      )
      .toEqual({ inside: true, big: true, small: true });
    // and no sample's words run out of their box
    await expect.poll(() => page.locator(".te__stylepic .tl-box > div").evaluateAll((all) => all.filter((e) => e.scrollWidth > e.parentElement!.clientWidth + 2).length)).toBe(0);
  }
});

test("the lower third's Media tick also rules the picture behind its words, and never leaves it black", async ({ page, context }) => {
  const lower = await context.newPage();
  await lower.goto("/#/output/alternate");
  await page.goto("/#/control");
  await page.bringToFront();
  const pictures = lower.locator("img.tv__bg, video.tv__bg");
  // see-through: no black behind the words
  const clear = () => lower.locator(".tv").last().evaluate((e) => getComputedStyle(e).backgroundColor);
  await page.locator(".lt-row--songs", { hasText: "MHB 1" }).first().click();
  await page.locator(".send-live").click();
  await expect(lower.locator(".output")).toContainText("O For a thousand tongues");
  await page.locator(".bg-dock__grid li > button").nth(1).click();
  await expect(pictures).toHaveCount(0); // backgrounds stay off the stream unless asked for
  await page.getByRole("button", { name: "Set up a screen" }).click();
  const dlg = page.getByRole("dialog", { name: "Options: outputs" });
  await dlg.locator(".oo-item", { hasText: "Lower third" }).click();
  await expect(dlg.getByLabel("Screen name")).toHaveValue("Lower third");
  const save = dlg.getByRole("button", { name: "Save", exact: true });
  await dlg.getByLabel("Backgrounds behind the words too").check();
  await save.click();
  await expect(pictures).toHaveCount(1);
  await dlg.getByLabel("Layer: Media").uncheck();
  await expect(dlg.getByLabel("Backgrounds behind the words too")).toBeDisabled();
  await save.click();
  await expect(pictures).toHaveCount(0);
  await expect(lower.locator(".output")).toContainText("O For a thousand tongues");
  await expect.poll(clear).toBe("rgba(0, 0, 0, 0)");
  // the Media button in Live, with the tick on
  await dlg.getByLabel("Layer: Media").check();
  await save.click();
  await expect(pictures).toHaveCount(1);
  await dlg.getByRole("button", { name: "Done" }).click();
  await page.locator(".wp-service-actions button", { hasText: "Media" }).first().click();
  await expect(pictures).toHaveCount(0);
  await expect.poll(clear).toBe("rgba(0, 0, 0, 0)");
});

// ---------- the Dec 2026 redesign ----------

/** The theme editor on the songs layout of the theme in use. */
async function openThemeEditor(page: import("@playwright/test").Page) {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Themes").click();
  await page.getByText("Classic lyrics").first().click();
  await page.locator(".lt-foot button, .lib-dock button", { hasText: /^Edit/ }).last().click();
  await expect(page.locator(".te__canvas .tv")).toBeVisible();
}

test("Whole service shows every item's slides; a click stages one, a double-click sends it live", async ({ page }) => {
  await page.goto("/#/control");
  for (const n of [0, 2]) {
    const row = page.locator(".lt-row--songs").nth(n);
    await row.hover();
    await row.getByRole("button", { name: "Add to service" }).click();
  }
  await page.getByRole("radio", { name: /Whole service/i }).click();
  const items = page.locator(".whole__item");
  await expect(items).toHaveCount(2);
  await items.nth(1).locator(".wp-thumb").nth(1).click();
  await expect(items.nth(1).locator(".wp-thumb").nth(1)).toHaveClass(/is-current/);
  await expect(page.locator(".wp-rows--schedule .wp-row").nth(1)).toHaveClass(/is-selected/);
  await expect(page.locator(".wp-thumb.is-live")).toHaveCount(0);
  // straight from another item to the screens, on that very slide
  await items.nth(0).locator(".wp-thumb").nth(2).dblclick();
  await expect(items.nth(0).locator(".wp-thumb").nth(2)).toHaveClass(/is-live/);
  await expect(page.locator(".ew-pane[aria-label=Live] .sl-slide.is-current .sl-num")).toHaveText("3");
});

test("Backgrounds stay at the bottom left, and every screen shows under Live without covering anything", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lt-row--songs").first().dblclick();
  await page.locator(".send-live").click();
  const dock = (await page.locator(".bg-dock").boundingBox())!;
  const lib = (await page.locator(".ew-bottom__lib").boundingBox())!;
  const order = (await page.locator(".wp-pane--schedule").boundingBox())!;
  expect(dock.x + dock.width).toBeLessThanOrEqual(lib.x);
  expect(Math.abs(dock.x - order.x)).toBeLessThan(3);
  const live = (await page.locator(".ew-pane[aria-label=Live]").boundingBox())!;
  for (const s of await page.locator(".scr").all()) {
    const inner = await s.locator(".wp-monitor > *").first().boundingBox();
    expect(inner!.x).toBeGreaterThanOrEqual(live.x);
    expect(inner!.x + inner!.width).toBeLessThanOrEqual(live.x + live.width + 1);
    expect(inner!.y + inner!.height).toBeLessThanOrEqual(live.y + live.height + 1);
  }
});

test("the popups of the top bar and the Live tools never cover Go live", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lt-row--songs").first().dblclick();
  await page.locator(".send-live").click();
  const take = (await page.locator(".golive").boundingBox())!;
  const clear = async (what: string, box: import("@playwright/test").Locator) => {
    const b = (await box.boundingBox())!;
    const over = b.x < take.x + take.width && b.x + b.width > take.x && b.y < take.y + take.height && b.y + b.height > take.y;
    expect(over, `${what} covers Go live`).toBe(false);
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
  };
  await page.locator(".wp-bar button", { hasText: "Timer" }).click();
  await clear("Timer", page.locator(".popover"));
  await page.locator(".wp-bar button", { hasText: "Alert" }).click();
  await clear("Alert", page.locator(".popover"));
  await page.locator(".looks__btn").click();
  await clear("Screen setup", page.locator(".looks__pop"));
  await page.locator(".livepop button", { hasText: "Words" }).click();
  // beside the Live pane, so the words on the screens stay in sight
  const words = (await page.locator(".livepop__box:not([hidden])").boundingBox())!;
  const live = (await page.locator(".ew-pane[aria-label=Live]").boundingBox())!;
  expect(words.x + words.width).toBeLessThanOrEqual(live.x);
  await clear("Words", page.locator(".livepop__box:not([hidden])"));
});

test("theme editor: a ready style, only its colours, undo and redo, put back, find an option", async ({ page }) => {
  await openThemeEditor(page);
  const lyrics = page.locator(".te__canvas .tl").filter({ has: page.locator("[data-field=lyrics]") });
  const place = () => lyrics.evaluate((e) => (e as HTMLElement).style.top + (e as HTMLElement).style.height);
  const before = await place();
  await page.getByRole("tab", { name: "Styles" }).click();
  await page.getByRole("radio", { name: "Colours, fonts" }).click();
  await page.locator(".te__style", { hasText: "Hymn book" }).click();
  // the letters change, the church's own places do not
  await expect(lyrics.locator("p").first()).toHaveCSS("color", "rgb(43, 29, 16)");
  expect(await place()).toBe(before);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(lyrics.locator("p").first()).toHaveCSS("color", "rgb(255, 255, 255)");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(lyrics.locator("p").first()).toHaveCSS("color", "rgb(43, 29, 16)");
  await page.getByRole("radio", { name: "Everything" }).click();
  await page.locator(".te__style", { hasText: "Hymn book" }).click();
  expect(await place()).not.toBe(before);
  // one section put back as it was saved: the background, not the words
  await page.locator(".prop-group[data-title=Background]").getByRole("button", { name: "Put back" }).click();
  await expect(page.locator(".te__canvas .tv")).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await expect(lyrics.locator("p").first()).toHaveCSS("color", "rgb(43, 29, 16)");
  // find: only the sections with those words stay, opened
  await page.getByRole("tab", { name: "Layers" }).click();
  await page.locator(".te__layer", { hasText: "Lyrics" }).click();
  await page.getByLabel("Find an option").fill("outline");
  await expect(page.locator(".prop-group[data-title=Effects]")).toBeVisible();
  await expect(page.locator(".prop-group[data-title=Layer]")).toBeHidden();
  await page.getByLabel("Find an option").fill("zzz");
  await expect(page.locator(".te__none")).toBeVisible();
});

test("theme editor: an oval, tilted; a tilt and a blur reach the screens", async ({ page, context }) => {
  await openThemeEditor(page);
  await page.getByRole("button", { name: "Oval", exact: true }).click();
  await page.getByLabel("Tilt").fill("30");
  const oval = page.locator(".te__canvas .tl.is-selected");
  await expect(oval).toHaveCSS("rotate", "30deg");
  await expect(oval.locator(".tl-fill")).toHaveCSS("border-radius", "50%");
  await page.locator(".te__head .btn", { hasText: "Save" }).click();
  await expect(page.locator(".te__dirty")).toHaveCount(0);
  await page.locator(".wp-wstab", { hasText: "Service" }).click();
  const out = await context.newPage();
  await out.goto("/#/output/main");
  await page.locator(".lib-tabs").getByText("Songs").click();
  await page.locator(".lt-row--songs").first().click();
  await page.locator(".send-live").click();
  await expect(out.locator(".tl").filter({ has: out.locator(".tl-fill") }).first()).toHaveCSS("rotate", "30deg");
});

test("a designed slide: the middle catches a box, a double-click types in it, and Undo steps back", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Presentations").click();
  await page.locator(".wp-row--lib", { hasText: "Welcome before service" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("button", { name: "+ Designed" }).click();
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: "Oval", exact: true }).click();
  const canvas = page.getByRole("application", { name: /Slide design/ });
  const oval = canvas.locator("[data-object=shape]");
  const left = () => oval.evaluate((e) => parseFloat((e as HTMLElement).style.left));
  const drag = async (dx: number) => {
    const b = (await oval.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 5 });
    await page.mouse.up();
  };
  await page.waitForTimeout(700);
  await drag(90);
  expect(await left()).toBeGreaterThan(35);
  // most of the way back: the middle takes it the rest
  await page.waitForTimeout(700);
  await drag(-86);
  expect(await left()).toBe(30);
  await page.getByRole("button", { name: "Undo" }).click();
  expect(await left()).toBeGreaterThan(35);
  await page.getByRole("button", { name: "Redo" }).click();
  expect(await left()).toBe(30);
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: "Text box" }).click();
  await canvas.locator("[data-object=text]").dblclick();
  await page.keyboard.type("Watch night");
  await page.keyboard.press("Escape");
  await expect(canvas.locator("[data-object=text] .cv-text")).toHaveText("Watch night");
});

// ---------- Titles ----------

/** A saved title with three names, made in the editor; back in the service window. */
async function makeTitle(page: import("@playwright/test").Page) {
  await page.goto("/#/control");
  await page.locator(".ttab__designs button", { hasText: "Gold edge" }).click();
  await page.getByRole("tab", { name: "Names" }).click();
  await page.getByRole("button", { name: "Paste a list" }).click();
  await page.getByLabel("The list of names").fill("Rev. Ofori, Head Pastor\nAma Boateng\tWorship leader\nKofi Asante");
  await page.getByRole("button", { name: "Use this list" }).click();
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.getByText("Saved. It is ready in the Titles card.")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".tcard__names > button")).toHaveCount(3);
}
const name = (page: import("@playwright/test").Page, n: string) => page.locator(".tcard__names > button", { hasText: n });

test("titles: a click brings a name on the main screen, another changes it, the same takes it off", async ({ page, context }) => {
  await makeTitle(page);
  const stream = await context.newPage();
  await stream.goto("/#/output/main");
  const low = await context.newPage();
  await low.goto("/#/output/alternate");
  await page.bringToFront();
  await name(page, "Rev. Ofori").click();
  await expect(name(page, "Rev. Ofori")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".ttl-line")).toContainText("Rev. Ofori, Head Pastor");
  await expect(page.locator(".ttl-line")).toContainText(/leaves in \d+ s/);
  await stream.bringToFront();
  await expect(stream.locator(".ttl__part[data-part=Name]")).toHaveText("Rev. Ofori");
  await expect(stream.locator(".ttl__part[data-part='Role bar']")).toHaveCount(1);
  await expect(low.locator(".ttl__part")).toHaveCount(0);
  // the next name: the bar stays, only the words change; no role, so no role bar
  await page.bringToFront();
  await name(page, "Kofi Asante").click();
  await stream.bringToFront();
  await expect(stream.locator(".ttl__part[data-part=Name]")).toHaveText("Kofi Asante");
  await expect(stream.locator(".ttl__part[data-part='Role bar']")).toHaveCount(0);
  await page.bringToFront();
  await name(page, "Kofi Asante").click();
  await expect(page.locator(".ttl-line")).toHaveCount(0);
  await stream.bringToFront();
  await expect(stream.locator(".ttl__part")).toHaveCount(0);
});

test("titles card: at the bottom right a name comes on with one click while the library shows songs", async ({ page, context }) => {
  await makeTitle(page);
  // a second title beside it (the starters are offered only while there is none)
  const names = await page.evaluate(() => [localStorage.getItem("wp-mock-titles")!, localStorage.setItem("wp-mock-titles", "[]")][0]!);
  await page.reload();
  await quickTitle(page, "Scoreboard", "Youth, 2, Choir, 1");
  await page.evaluate((n) => localStorage.setItem("wp-mock-titles", JSON.stringify([...JSON.parse(n), ...JSON.parse(localStorage.getItem("wp-mock-titles")!).map((t: { id: number }) => ({ ...t, id: 99 }))])), names);
  await page.reload();
  await page.locator(".lib-tabs").getByText("Songs", { exact: true }).click();
  const card = page.getByRole("complementary", { name: "Titles card" });
  const stream = await context.newPage();
  await stream.goto("/#/output/main");
  await page.bringToFront();
  await card.getByLabel("Which title").selectOption({ index: 0 });
  const ama = card.locator(".tcard__names > button", { hasText: "Ama Boateng" });
  await ama.click();
  await expect(ama).toHaveAttribute("aria-pressed", "true");
  await expect(card.locator(".tcard__out")).toContainText(/Send out · \d+ s/);
  await stream.bringToFront();
  await expect(stream.locator(".ttl__part[data-part=Name]")).toHaveText("Ama Boateng");
  await page.bringToFront();
  // a visitor, typed and shown with Enter, and kept
  await card.getByLabel("Name", { exact: true }).fill("Dr Sarpong");
  await card.getByLabel("Name", { exact: true }).press("Enter");
  await expect(card.locator(".tcard__names > button")).toHaveCount(4);
  await stream.bringToFront();
  await expect(stream.locator(".ttl__part[data-part=Name]")).toHaveText("Dr Sarpong");
  await page.bringToFront();
  if (process.env.WP_SHOT) await page.screenshot({ path: `${process.env.WP_SHOT}/card.png` });
  // the scores, on the card too; the title that shows says so
  await card.getByLabel("Which title").selectOption({ label: "Scoreboard" });
  await expect(card.locator(".tcard__out")).toContainText("Send out · Speaker name");
  await card.getByRole("button", { name: / up$/ }).first().click();
  await expect(card.locator("output").first()).toHaveText("3");
  if (process.env.WP_SHOT) await page.screenshot({ path: `${process.env.WP_SHOT}/score.png` });
  await card.locator(".tcard__out").click();
  await expect(page.locator(".ttl-line")).toHaveCount(0);
  await expect(page.getByLabel("Which title").locator("option:checked")).toHaveText("Scoreboard");
  // put away it is a strip at the edge, and it stays so
  await card.getByRole("button", { name: "Hide the titles card" }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Open the titles card" }).click();
  await expect(card).toBeVisible();
});

test("a right-click on the song list's header chooses its columns, and they are kept", async ({ page }) => {
  await page.goto("/#/control");
  const head = page.locator(".lt-header--songs");
  await expect(head.locator(".lt-th")).toHaveCount(6);
  await head.click({ button: "right" });
  await page.getByRole("menuitemcheckbox", { name: "Copyright" }).click();
  // it stays open for the next one
  await page.getByRole("menuitemcheckbox", { name: "Author" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Title" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(head.locator(".lt-th")).toHaveText([/Number/, /Title/, /First line/, /Languages/]);
  await expect(page.locator(".lt-row--songs").first()).not.toContainText("Public Domain");
  // each word stands under its own heading
  const x = async (l: import("@playwright/test").Locator) => (await l.boundingBox())!.x;
  expect(Math.abs((await x(head.locator(".lt-th").nth(3))) - (await x(page.locator(".lt-row--songs").first().locator("> span").nth(3))))).toBeLessThan(3);
  await head.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Show them all" }).click();
  await expect(head.locator(".lt-th")).toHaveCount(6);
});

test("titles: Main, the lower third, or both at the same time, chosen in the card", async ({ page, context }) => {
  await makeTitle(page);
  const where = page.locator(".tcard").getByRole("group", { name: "Shows on" });
  const button = (n: string) => where.getByRole("button", { name: n, exact: true });
  await expect(button("Main")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Lower third")).toHaveAttribute("aria-pressed", "false");
  const low = await context.newPage();
  await low.goto("/#/output/alternate");
  const main = await context.newPage();
  await main.goto("/#/output/main");
  await page.bringToFront();
  await name(page, "Ama Boateng").click();
  await expect(main.locator(".ttl__part[data-part=Name]")).toHaveText("Ama Boateng");
  await expect(low.locator(".ttl__part")).toHaveCount(0);
  // both, while it is on
  await button("Lower third").click();
  await expect(low.locator(".ttl__part[data-part=Name]")).toHaveText("Ama Boateng");
  await expect(main.locator(".ttl__part[data-part=Name]")).toHaveText("Ama Boateng");
  // moved: the lower third alone, and one screen at least stays chosen
  await button("Main").click();
  await expect(main.locator(".ttl__part")).toHaveCount(0, { timeout: 8000 });
  await expect(low.locator(".ttl__part[data-part=Name]")).toHaveText("Ama Boateng");
  await expect(button("Lower third")).toBeDisabled();
});

test("titles: a guest typed in shows at once and stays in the list; the screens and the time are chosen there", async ({ page, context }) => {
  const main = await context.newPage();
  await main.goto("/#/output/main");
  await page.bringToFront();
  await makeTitle(page);
  await page.getByRole("button", { name: "Title settings" }).click();
  await expect(page.locator(".ttab__chips").getByRole("button", { name: "Main", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("radio", { name: "Until I click" }).click();
  await page.getByRole("button", { name: "Back to the names" }).click();
  await page.locator(".tcard__add").getByLabel("Name").fill("Dr Sarpong");
  await page.locator(".tcard__add").getByLabel("Role").fill("Guest speaker");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(name(page, "Dr Sarpong")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".tcard__names > button")).toHaveCount(4);
  await expect(page.locator(".ttl-line")).not.toContainText("leaves in");
  await main.bringToFront();
  await expect(main.locator(".ttl__part[data-part=Name]")).toHaveText("Dr Sarpong");
  await page.bringToFront();
  await page.locator(".ttl-line").getByRole("button", { name: "Send out" }).click();
  await expect(name(page, "Dr Sarpong")).toHaveAttribute("aria-pressed", "false");
});

test("titles editor: a part drags on the picture, a bar on the timeline; undo; words of its own", async ({ page }) => {
  await makeTitle(page);
  await page.locator(".tcard").getByRole("button", { name: "Edit this title" }).click();
  const edge = page.locator(".tte__stage .ttl__part[data-part=Edge]");
  const at = () => edge.evaluate((e) => parseFloat((e as HTMLElement).style.left));
  const before = await at();
  const b = (await edge.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 - 25, b.y + b.height / 2, { steps: 4 });
  await page.mouse.up();
  expect(await at()).toBeLessThan(before - 1);
  await expect(page.getByLabel("Name of this part")).toHaveValue("Edge");
  await page.getByRole("button", { name: "Undo" }).click();
  expect(await at()).toBe(before);
  // the timeline
  const bar = page.locator(".tte__lane", { hasText: "Name bar" }).locator(".tte__bit");
  const left = () => bar.evaluate((e) => parseFloat((e as HTMLElement).style.left));
  const was = await left();
  const t = (await bar.boundingBox())!;
  await page.mouse.move(t.x + 20, t.y + 8);
  await page.mouse.down();
  await page.mouse.move(t.x + 90, t.y + 8, { steps: 4 });
  await page.mouse.up();
  expect(await left()).toBeGreaterThan(was + 3);
  // new words, always the same, then changing with every name
  await page.locator(".tte__parthead").getByRole("button", { name: "Words" }).click();
  await page.getByLabel("Always says").fill("PMKY");
  await expect(page.locator(".tte__stage .ttl__part[data-part=Words]")).toHaveText("PMKY");
  await page.locator(".tte__field select").first().selectOption("changes");
  await page.getByRole("tab", { name: "Names" }).click();
  await expect(page.getByLabel("Text 3 1", { exact: true })).toHaveValue("PMKY");
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.getByText("Saved. It is ready in the Titles card.")).toBeVisible();
  // it moves here, and ends where it was
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".tte__headroom span")).toBeVisible();
  await expect(page.locator(".tte__headroom span")).toBeHidden({ timeout: 8000 });
  await expect(page.locator(".tte__stage .ttl__part[data-part=Edge]")).toHaveCSS("clip-path", "none");
});

test("theme editor: a chorus has its own look on the screens, and the whole theme is one click away", async ({ page, context }) => {
  await openThemeEditor(page);
  await page.locator(".te__layer", { hasText: "Lyrics" }).click();
  // with the words chosen, the chorus is right there too
  await expect(page.locator(".prop-group[data-title='Chorus and other parts']")).toHaveCount(1);
  await page.locator(".te__find").getByRole("button", { name: "Whole theme" }).click();
  const parts = page.locator(".prop-group[data-title='Chorus and other parts']");
  await parts.getByRole("radio", { name: "Own look" }).click();
  await parts.getByLabel("Capitals").check();
  await parts.getByLabel("Size beside the verses").first().fill("150");
  const line = page.locator(".te__canvas [data-field=lyrics] p").first();
  await expect(line).toHaveCSS("text-transform", "uppercase");
  await expect(line).toHaveCSS("font-style", "italic");
  // the verses are as they were
  await page.locator(".te__trierow button", { hasText: "Hymn, English and Fante" }).click();
  await expect(page.locator(".te__canvas [data-field=lyrics] p").first()).toHaveCSS("text-transform", "none");
  await page.getByRole("button", { name: /^Save Ctrl/ }).click();
  await expect(page.getByText("Saved. Outputs using this theme have updated.")).toBeVisible();
  void context;
});

test("theme editor: save as a new one, copy a look, the reference below, use for all", async ({ page }) => {
  await openThemeEditor(page);
  await page.locator(".te__layer", { hasText: "Second language" }).click();
  await page.getByRole("button", { name: "Copy look" }).click();
  await page.locator(".te__layer", { hasText: "Lyrics" }).click();
  const colour = () => page.locator(".te__canvas [data-field=lyrics] p").first().evaluate((e) => getComputedStyle(e).color);
  const before = await colour();
  await page.getByRole("button", { name: "Paste look" }).click();
  expect(await colour()).not.toBe(before);
  await page.getByRole("button", { name: "Save as a new one" }).click();
  await expect(page.locator(".te__name")).toHaveText("Classic lyrics copy");
  await page.getByRole("button", { name: "Use for all songs" }).click();
  await expect(page.getByText("This is the theme for all songs that have no theme of their own.")).toBeVisible();
  await page.getByRole("tab", { name: "Scripture" }).click();
  const place = async (f: string) => (await page.locator(".te__canvas .tl").filter({ has: page.locator(`[data-field=${f}]`) }).boundingBox())!;
  await page.locator(".prop-group[data-title='Verses and reference'] select").first().selectOption("above");
  expect((await place("reference")).y).toBeLessThan((await place("lyrics")).y);
  await page.locator(".prop-group[data-title='Verses and reference'] select").first().selectOption("below");
  expect((await place("reference")).y).toBeGreaterThan((await place("lyrics")).y);
});

/** A ready design saved as it is, with these lines; back in the service window. */
async function quickTitle(page: import("@playwright/test").Page, design: string, lines: string) {
  await page.goto("/#/control");
  await page.locator(".ttab__designs button", { hasText: design }).click();
  await page.getByLabel("Name of the title").fill(design);
  if (lines) {
    await page.getByRole("tab", { name: "Names" }).click();
    await page.getByRole("button", { name: "Paste a list" }).click();
    await page.getByLabel("The list of names").fill(lines);
    await page.getByRole("button", { name: "Use this list" }).click();
  }
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.getByText("Saved. It is ready in the Titles card.")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
}

test("titles: a score goes up on the screen with one click, and only the score changes", async ({ page, context }) => {
  const stream = await context.newPage();
  await stream.goto("/#/output/main");
  await page.bringToFront();
  await quickTitle(page, "Scoreboard", "Youth, 2, Choir, 1");
  await page.locator(".tcard .ttab__match").click();
  await expect(page.locator(".tcard .ttab__match")).toHaveAttribute("aria-pressed", "true");
  await page.locator(".tcard").getByRole("button", { name: "Score 1 up" }).click();
  await page.locator(".tcard").getByRole("button", { name: "Score 1 up" }).click();
  await page.locator(".tcard").getByRole("button", { name: "Score 2 down" }).click();
  await expect(page.locator(".tcard").getByRole("button", { name: "Score 2 down" })).toBeDisabled();
  await expect(page.locator(".ttl-line")).toContainText("Youth, 4, Choir, 0");
  // still on: it is the same line
  await expect(page.locator(".tcard .ttab__match")).toHaveAttribute("aria-pressed", "true");
  await stream.bringToFront();
  await expect(stream.locator(".ttl__part[data-part='Score 1']")).toHaveText("4");
  await expect(stream.locator(".ttl__part[data-part='Score 2']")).toHaveText("0");
  await expect(stream.locator(".ttl__part[data-part='Team 1']")).toHaveText("Youth");
  await page.bringToFront();
  await page.locator(".tcard").getByRole("button", { name: "Set to 0" }).click();
  await expect(page.locator(".ttab__num output").first()).toHaveText("0");
});

test("titles: a countdown runs in the title, and it leaves when it ends", async ({ page, context }) => {
  const main = await context.newPage();
  await main.goto("/#/output/main");
  await page.bringToFront();
  await quickTitle(page, "Starting soon", "");
  // six seconds instead of five minutes
  await page.locator(".tcard").getByRole("button", { name: "Edit this title" }).click();
  await page.locator(".tte__parts button", { hasText: "Countdown" }).click();
  await page.getByLabel("Minutes").first().fill("0.1");
  await page.getByRole("button", { name: "Save title" }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.locator(".tcard__names > button").click();
  await main.bringToFront();
  await expect(main.locator(".ttl__part[data-part=Countdown]")).toHaveText(/0:0[1-6]/);
  await expect(main.locator(".ttl__part[data-part=Words]")).toHaveText("The service begins in");
  await expect(main.locator(".ttl__part")).toHaveCount(0, { timeout: 12_000 });
});

test("titles: a macro shows a name and sends it out; a title file opens", async ({ page }) => {
  await makeTitle(page);
  await page.getByRole("button", { name: "Macros" }).first().click();
  const mac = page.getByRole("dialog", { name: "Macros" });
  await mac.getByRole("button", { name: /New macro/ }).click();
  await mac.locator("select").first().selectOption("title_on");
  await mac.getByLabel("Which title").selectOption({ label: "Speaker name" });
  await mac.getByLabel("Which name").selectOption("Ama Boateng, Worship leader");
  await mac.locator("input.wp-input").first().fill("Ama");
  await mac.getByRole("button", { name: /^Save/ }).click();
  await mac.locator(".mac__run", { hasText: "Ama" }).click();
  await expect(page.locator(".ttl-line")).toContainText("Ama Boateng, Worship leader");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Title settings" }).click();
  await page.locator(".tcard").getByRole("button", { name: "Open a title file" }).click();
  await expect(page.getByLabel("Which title").locator("option:checked")).toHaveText("Scoreboard");
});

test("titles: the gallery finds a design, dresses it in other colours, and the names come next", async ({ page, context }) => {
  const stream = await context.newPage();
  await stream.goto("/#/output/main");
  await page.bringToFront();
  await page.goto("/#/control");
  await page.getByRole("button", { name: /^See all \d+ designs/ }).click();
  const g = page.getByRole("dialog", { name: "Choose a design" });
  await g.getByLabel("Find a design").fill("round photo");
  await expect(g.locator(".dgal__grid button")).toHaveCount(1);
  await g.getByRole("radio", { name: "Wine and cream" }).click();
  await g.locator(".dgal__grid button").click();
  await expect(g).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Names" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("Name 1", { exact: true }).fill("Rev. Samuel Ofori");
  await page.getByLabel("Role 1", { exact: true }).fill("Head Pastor");
  await page.getByRole("button", { name: "Photo: choose" }).click();
  await page.locator(".dialog--picker").getByText("Sunrise").click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("Name 2", { exact: true }).fill("Ama Boateng");
  await page.getByRole("button", { name: "Save title" }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  // the photo is not read out as words anywhere
  await expect(name(page, "Rev. Samuel")).toHaveText(/^Rev. Samuel OforiHead Pastor$/);
  await name(page, "Rev. Samuel").click();
  await expect(page.locator(".ttl-line strong")).toHaveText("Rev. Samuel Ofori, Head Pastor");
  await stream.bringToFront();
  const photo = stream.locator(".ttl__part[data-part=Photo] .ttl__paint");
  await expect(photo).toHaveCSS("background-image", /sunrise/);
  // someone without one: their initials
  await page.bringToFront();
  await name(page, "Ama Boateng").click();
  await stream.bringToFront();
  await expect(stream.locator(".ttl__part[data-part=Photo]")).toHaveText("AB");
});

test("titles designer: shape, outline, letters, several parts, hide and lock, whole-title colours", async ({ page }) => {
  await makeTitle(page);
  await page.locator(".tcard").getByRole("button", { name: "Edit this title" }).click();
  const part = (n: string) => page.locator(".tte__parts button", { hasText: n }).first();
  const drawn = (n: string) => page.locator(`.tte__stage .ttl__part[data-part='${n}']`);
  const field = (n: string) => page.locator(".prop").filter({ has: page.locator(`:scope > span:text-is("${n}")`) }).locator("select, input").first();
  await part("Name bar").click();
  await field("Shape").selectOption("slant");
  await expect(drawn("Name bar").locator("polygon")).toHaveCount(1);
  await page.locator(".tsec > summary", { hasText: "Shadow and outline" }).click();
  await field("Outline").fill("6");
  await expect(drawn("Name bar").locator("polygon")).toHaveAttribute("stroke-width", "6");
  // its look on another part
  await page.getByRole("button", { name: "Copy look" }).click();
  await part("Role bar").click();
  await page.getByRole("button", { name: "Paste look" }).click();
  await expect(drawn("Role bar").locator("polygon")).toHaveAttribute("stroke-width", "6");
  // letter by letter, on the name
  await page.locator(".tte__parts button", { hasText: /^NameChanges/ }).click();
  await field("Comes in").selectOption("letters");
  await expect(drawn("Name").locator(".ttl__ch")).toHaveCount("Rev.Ofori".length);
  await expect(drawn("Name")).toHaveText("Rev. Ofori");
  // two parts move together
  await page.waitForTimeout(1800);
  await page.locator(".tte__parts button", { hasText: /^RoleChanges/ }).click({ modifiers: ["Shift"] });
  await expect(page.getByText("2 parts chosen")).toBeVisible();
  const left = async (n: string) => parseFloat(await drawn(n).evaluate((e) => (e as HTMLElement).style.left));
  const [a, b] = [await left("Name"), await left("Role")];
  await page.locator(".tte__stage").focus();
  await page.keyboard.press("Shift+ArrowRight");
  expect((await left("Name")) - a).toBeCloseTo((await left("Role")) - b, 3);
  expect(await left("Name")).toBeGreaterThan(a);
  // hidden here is hidden on the screens; a locked part is passed by
  await page.getByRole("button", { name: "Hide Edge" }).click();
  await expect(drawn("Edge")).toHaveCount(0);
  await page.getByRole("button", { name: "Lock Name bar" }).click();
  await expect(page.getByRole("button", { name: "Unlock Name bar" })).toHaveAttribute("aria-pressed", "true");
  // the whole title in other colours, then back
  await page.getByRole("tab", { name: "Whole" }).click();
  const fill = () => drawn("Name bar").locator("polygon").getAttribute("fill");
  const was = await fill();
  await page.getByRole("button", { name: "Wine and cream" }).click();
  expect(await fill()).toBe("#6d1a36");
  await page.getByRole("button", { name: "Undo" }).click();
  expect(await fill()).toBe(was);
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.getByText("Saved. It is ready in the Titles card.")).toBeVisible();
});

test("titles designer: closing the gallery of a new title leaves nothing behind; one can start empty", async ({ page }) => {
  await makeTitle(page);
  await page.locator(".tcard").getByRole("button", { name: "Make a new title" }).click();
  await page.getByRole("dialog", { name: "Choose a design" }).getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".tte")).toHaveCount(0);
  await expect(page.getByLabel("Which title").locator("option")).toHaveCount(1);
  await page.locator(".tcard").getByRole("button", { name: "Make a new title" }).click();
  // the church's own titles are there to start from
  await expect(page.locator(".dgal__groups button", { hasText: "Your titles" })).toContainText("1");
  await page.getByRole("button", { name: "Start empty" }).click();
  await expect(page.locator(".tte__parts li")).toHaveCount(1);
});

test("theme gallery: a designed set in another colour is used for songs, readings and announcements", async ({ page, context }) => {
  await page.goto("/#/control");
  await page.locator(".lib-tabs").getByText("Themes").click();
  await page.getByRole("button", { name: "Gallery…" }).click();
  const dlg = page.getByRole("dialog", { name: "Theme gallery" });
  await dlg.getByRole("button", { name: /Church year/ }).click();
  await expect(dlg.locator(".dgal__grid button")).toHaveCount(8);
  await dlg.getByLabel("Find a theme").fill("still water");
  await dlg.locator(".dgal__grid button", { hasText: "Still water" }).click();
  await dlg.getByRole("radio", { name: "Cream" }).click();
  await expect(dlg.locator(".tgal__big [data-field=lyrics] .tl-box > div")).toHaveCSS("color", /rgb\(\d{2}, \d{2}, \d{2}\)/);
  for (const n of ["Chorus", "Readings", "Announcements"]) await dlg.getByRole("tab", { name: n }).click();
  await expect(dlg.locator(".tgal__big [data-field=title]")).toContainText("Harvest");
  await dlg.getByRole("button", { name: "Add and use for all" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator(".lt-theme", { hasText: "Still water, cream · in use" })).toBeVisible();
  // on the screens: the drawing moves, and stands still in small pictures
  await expect(page.locator(".lt-theme", { hasText: "Still water, cream" }).locator(".art > i").first()).toHaveCSS("animation-name", "none");
  await page.locator(".lt-node", { hasText: "Announcements" }).click();
  await expect(page.locator(".lt-theme", { hasText: "Still water, cream · in use" })).toBeVisible();
  void context;
});

test("theme editor: a drawn background, a set of colours for the whole theme, one colour everywhere", async ({ page }) => {
  await openThemeEditor(page);
  const words = page.locator(".te__canvas .tl [data-field=lyrics] .tl-box > div").first();
  await page.locator(".prop-group[data-title=Background]").getByLabel("Type").selectOption("art");
  await expect(page.locator(".te__canvas .art > i").first()).toBeVisible();
  await page.locator(".te__artnow").click();
  await page.getByRole("radio", { name: "Church arches" }).click();
  await expect(page.locator(".te__artnow")).toContainText("Church arches");
  // a design from the Styles panel can be given another set of colours
  await page.getByRole("tab", { name: "Styles" }).click();
  await page.locator(".te__style", { hasText: "Order of service" }).click();
  await expect(words).toHaveCSS("color", "rgb(16, 28, 52)");
  const colours = page.locator(".prop-group[data-title=Colours]");
  await colours.getByRole("radio", { name: "Wine", exact: true }).click();
  await expect(words).toHaveCSS("color", "rgb(255, 255, 255)");
  await colours.getByLabel(/^Colour \d+ of this theme$/).nth(2).fill("#12ab34");
  await expect(page.locator(".te__canvas .tv").evaluate((e) => e.innerHTML.includes("rgb(18, 171, 52)") || e.outerHTML.includes("rgb(18, 171, 52)"))).resolves.toBe(true);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(words).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(page.locator(".te__canvas .tv").evaluate((e) => e.outerHTML.includes("rgb(18, 171, 52)"))).resolves.toBe(false);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(words).toHaveCSS("color", "rgb(16, 28, 52)");
});

test("an imported schedule: one item is live, never every song that is not in the library; a repeated song too", async ({ page }) => {
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("EasyWorship schedule");
  await page.keyboard.press("Enter");
  const rows = page.locator(".wp-pane--schedule li");
  await expect(rows).toHaveCount(6);
  const tags = page.locator(".wp-live-tag");
  await rows.filter({ hasText: "Morning Joy" }).dblclick();
  await expect(tags).toHaveCount(1);
  await expect(rows.filter({ hasText: "Morning Joy" }).locator(".wp-live-tag")).toBeVisible();
  // the whole service: a click on another such song stages that song, not the one in Preview
  await page.getByRole("radio", { name: /Whole service/i }).click();
  await page.locator(".whole__item", { hasText: "Evening Peace" }).locator(".wp-thumb").first().click();
  await expect(page.locator(".whole__item.is-staged")).toContainText("Evening Peace");
  await expect(page.locator(".wp-thumb.is-live")).toHaveCount(1);
  await page.locator(".whole__item", { hasText: "Evening Peace" }).locator(".wp-thumb").first().dblclick();
  await expect(rows.filter({ hasText: "Evening Peace" }).locator(".wp-live-tag")).toBeVisible();
  await expect(tags).toHaveCount(1);
  // the same song twice in the order: the one sent is marked, and stays marked when it moves
  await rows.filter({ hasText: "Evening Peace" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Duplicate/ }).click();
  await expect(rows).toHaveCount(7);
  await rows.nth(6).dblclick();
  await expect(rows.nth(6).locator(".wp-live-tag")).toBeVisible();
  await expect(tags).toHaveCount(1);
  await rows.nth(6).focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(rows.nth(5).locator(".wp-live-tag")).toBeVisible();
  await expect(tags).toHaveCount(1);
});

test("the virtual camera: set up once, turned on for a screen, changed while on, taken out", async ({ page }) => {
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("webcam");
  await page.keyboard.press("Enter");
  const item = page.locator(".oo-item", { hasText: "Virtual camera" });
  await expect(item).toContainText("Not set up");
  await page.getByRole("button", { name: "Set up the camera" }).click();
  await page.getByRole("button", { name: "Turn the camera on" }).click();
  await expect(page.locator(".vcam [role=status]")).toContainText("Worship Presenter Camera");
  await expect(item).toContainText("On, showing");
  await page.getByLabel("The camera shows").selectOption("alternate");
  await expect(item).toContainText(/On, showing .*(ower|lternate)/);
  await page.getByRole("button", { name: "Turn the camera off" }).click();
  await expect(item).toContainText("Off");
  // the screens are as before
  await page.locator(".oo-item").first().click();
  await expect(page.locator(".oo-tabs")).toBeVisible();
  await item.click();
  await page.getByRole("button", { name: "Take it out of this computer" }).click();
  await page.getByRole("button", { name: /^(Yes|OK|Continue)/ }).click();
  await expect(item).toContainText("Not set up");
});

test("an item goes on by itself: its slides, then the next item; Stay here holds it", async ({ page }) => {
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("EasyWorship schedule");
  await page.keyboard.press("Enter");
  const rows = page.locator(".wp-pane--schedule li");
  await expect(rows).toHaveCount(6);
  const setAuto = async (name: string, secs: string) => {
    await rows.filter({ hasText: name }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Go on by itself…" }).click();
    await page.getByLabel("Seconds").fill(secs);
    await page.getByRole("button", { name: "Save", exact: true }).click();
  };
  await setAuto("Jesus Reigns", "2");
  await setAuto("Morning Joy", "60");
  await expect(page.locator(".wp-row__auto")).toHaveCount(2);
  await rows.filter({ hasText: "Jesus Reigns" }).dblclick();
  await expect(page.locator(".adv")).toContainText("Morning Joy");
  // held: nothing happens
  await page.getByRole("button", { name: "Stay here" }).click();
  await expect(page.locator(".adv")).toContainText("Staying on this item");
  await page.waitForTimeout(2600);
  await expect(rows.filter({ hasText: "Jesus Reigns" }).locator(".wp-live-tag")).toBeVisible();
  await page.getByRole("button", { name: "Go on by itself" }).click();
  await expect(rows.filter({ hasText: "Morning Joy" }).locator(".wp-live-tag")).toBeVisible({ timeout: 6000 });
  await expect(page.locator(".adv")).toContainText("Evening Peace");
  await expect(page.locator(".wp-live-tag")).toHaveCount(1);
});

test("a title's names come from a spreadsheet and are read again with one click", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator(".ttab__designs button").first().click();
  await page.getByRole("button", { name: "From Excel or Google Sheets…" }).click();
  await page.getByLabel("Google Sheets link").fill("https://docs.google.com/spreadsheets/d/private/edit");
  await page.getByRole("button", { name: "Read it" }).click();
  await expect(page.locator(".tsheet")).toContainText("Anyone with the link");
  await page.getByRole("button", { name: "Choose an Excel or CSV file" }).click();
  await expect(page.locator(".tsheet__rows")).toContainText("Rev. Kofi Ofori, Head Pastor");
  await page.getByRole("button", { name: "Use these 3" }).click();
  await expect(page.locator(".tsheet__from")).toContainText("Workers.xlsx");
  await page.getByRole("button", { name: /^Save/ }).first().click();
  await page.evaluate(() => localStorage.setItem("wp-mock-sheet", "Abena Sika"));
  await page.goto("/#/control");
  await page.reload();
  await expect(page.locator(".tcard__names")).toContainText("Yaw Darko");
  await page.getByRole("button", { name: "Title settings" }).click();
  await page.getByRole("button", { name: "Update the names" }).click();
  await page.getByRole("button", { name: "Back to the names" }).click();
  await expect(page.locator(".tcard__names")).toContainText("Abena Sika");
  await expect(page.locator(".tcard__names")).not.toContainText("Yaw Darko");
});

test("a web page: the lower third shows it only with its media layer on, the stage names it", async ({ page }) => {
  await page.goto("/#/control");
  await page.locator("button[aria-label='Add a web page']").click();
  await page.locator(".ask input").fill("example.org/notices");
  await page.locator(".ask__foot .wp-btn").last().click();
  await expect(page.locator(".ask input")).toHaveValue("example.org");
  await page.locator(".ask__foot .wp-btn").last().click();
  await page.locator(".wp-pane--schedule li", { hasText: "example.org" }).dblclick();
  // the operator's monitor of the main screen shows the page
  const main = page.locator(".webfeed").first();
  await expect(main).toHaveCount(1);
  const other = await page.context().newPage();
  await other.goto("/#/output/alternate");
  await expect(other.locator(".output")).toBeVisible();
  // the stream carries it full frame, as pictures and videos
  await expect(other.locator(".webfeed")).toHaveCount(1);
  await page.bringToFront();
  await page.getByRole("button", { name: "Set up a screen" }).click();
  const dlg = page.getByRole("dialog", { name: "Options: outputs" });
  await dlg.locator(".oo-item", { hasText: "Lower third" }).click();
  await dlg.getByLabel("Layer: Media").uncheck();
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  // nothing of it, not even its name as if it were words
  await expect(other.locator(".webfeed")).toHaveCount(0);
  await expect(other.locator("body")).not.toContainText("example");
  await other.goto("/#/output/main");
  await other.reload();
  await expect(other.locator(".webfeed")).toHaveCount(1);
  await other.goto("/#/output/foldback");
  await other.reload();
  await expect(other.locator(".stage-view")).toContainText("Web page:");
  await expect(other.locator(".stage-view .webfeed")).toHaveCount(1);
});

test("a squeeze back is designed: a design, its colours, letters and movement, then its words from the panel", async ({ page, context }) => {
  await page.goto("/#/control");
  const main = await context.newPage();
  await main.goto("/#/output/main");
  await page.bringToFront();
  await page.getByRole("button", { name: "Squeeze", exact: true }).click();
  await page.getByRole("button", { name: "New squeeze back" }).click();
  const gallery = page.getByRole("dialog", { name: "Choose a layout" });
  await gallery.getByRole("button", { name: /^Notices/ }).click();
  await gallery.getByRole("radio", { name: "Wine and cream" }).click();
  await gallery.getByText("Three notices", { exact: true }).click();
  // the whole in other colours, with one click
  await page.locator(".cve__side").getByRole("radio", { name: "Deep sea" }).click();
  const card = page.getByRole("button", { name: "View: Card 1" });
  await expect(card.locator(".cve__skin").first()).toHaveCSS("background-color", "rgb(15, 76, 92)");
  // one part: its shape and how it comes in; its words in capitals
  await page.locator(".cve__views button", { hasText: "Card 1" }).click();
  await page.getByRole("tab", { name: "Movement" }).click();
  await page.getByLabel("How this part comes in").selectOption("bottom");
  await page.locator(".cve__views button", { hasText: "What 1" }).click();
  await page.getByRole("tab", { name: "Look" }).click();
  await page.getByText("CAPITALS").click();
  await page.getByRole("button", { name: "Try it" }).click();
  await expect(page.locator(".cve__try .sq")).toHaveAttribute("data-squeezed", "Offering");
  await expect(page.locator(".cve__try")).toHaveCount(0, { timeout: 9000 });
  await page.getByLabel("Name of the squeeze back").fill("Notices");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  // the words are changed without the designer
  await page.getByRole("button", { name: "Squeeze", exact: true }).click();
  await page.getByRole("button", { name: "Words of Notices" }).click();
  await page.getByLabel("What 1", { exact: true }).fill("Dawn prayers");
  await page.getByRole("button", { name: "Save the words" }).click();
  await expect(page.getByLabel("What 1", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Copy Notices" }).click();
  await expect(page.getByRole("button", { name: "Notices copy", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Notices", exact: true }).click();
  const what = main.locator("[data-view='What 1']");
  await expect(what).toContainText("Dawn prayers");
  await expect(what.locator(".cv__text")).toHaveCSS("text-transform", "uppercase");
  // all of it stands in its place in the end
  await expect.poll(() => main.locator("[data-view='Card 3']").evaluate((e) => Math.round((e.getBoundingClientRect().right / innerWidth) * 1000))).toBe(975);
});

test("one row at the top; Blank, Logo and Clear beside Go live in the Live pane; the menu is under the icon", async ({ page }) => {
  for (const [w, h] of [[1280, 720], [1366, 768], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/#/control");
    await expect(page.locator(".lt-row--songs").first()).toBeVisible();
    await expect.poll(() => page.locator(".wp-bar").evaluate((e) => [e.clientHeight < 60, e.scrollWidth <= e.clientWidth + 1].join())).toBe("true,true");
    const live = page.locator(".ew-pane[aria-label=Live]");
    for (const name of ["Blank", "Logo", "Clear"]) await expect(live.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
    await expect(live.locator(".golive")).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole("button", { name: "Worship Presenter menu" }).click();
  await page.getByRole("menuitem", { name: "Backups…" }).click();
  await expect(page.locator(".wp-wstab.is-active")).toContainText("Settings");
  await expect(page.getByText("Backups", { exact: true }).first()).toBeVisible();
});
