import { expect, test, type Page } from "@playwright/test";

// Faults found by hunting for them (29 Dec 2026), each kept from coming back.

type Slow = (cmd: string, a: Record<string, unknown>) => number | string | undefined;
const slow = (page: Page, f: Slow) => page.evaluate((src) => void ((window as unknown as { __wpSlow: unknown }).__wpSlow = new Function(`return (${src})`)()), f.toString());
const row = (page: Page, i: number) => page.locator(".wp-pane--schedule li").nth(i);
const live = (page: Page) => page.locator(".ew-pane[aria-label=Live]");
const preview = (page: Page) => page.locator(".ew-pane[aria-label=Preview]");

/** The service window with these songs in the service order. */
async function desk(page: Page, songs = ["Blessed Assurance", "MHB 50", "Morning Light"]) {
  await page.addInitScript(() => localStorage.setItem("wp-getting-started", "closed"));
  await page.goto("/#/control");
  await expect(page.locator(".lt-row--songs").first()).toBeVisible();
  for (const s of songs) {
    const r = page.locator(".lt-row--songs", { hasText: s }).first();
    await r.hover();
    await r.getByRole("button", { name: "Add to service" }).click();
  }
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(songs.length);
}

test("a hymn number typed fast sends that hymn, not the one its first digits found", async ({ page }) => {
  await desk(page, []);
  const box = page.getByPlaceholder(/^555, a song/);
  await box.fill("MHB 1");
  await expect(page.locator(".quick")).toContainText("ENG&FANTE");
  // the rest of the number and Enter at once, before anything was looked up
  await box.fill("MHB 422");
  await box.press("Shift+Enter");
  await expect(live(page)).toContainText("Blessed Assurance");
});

test("two items clicked quickly: the last one clicked is in Preview", async ({ page }) => {
  await desk(page);
  await slow(page, (cmd, a) => (cmd === "preview_song" && a.songId === 3 ? 900 : undefined));
  await row(page, 0).click();
  await row(page, 1).click();
  await expect(preview(page).locator("h2 + .wp-pane__sub")).toHaveText("MHB 50");
  await page.waitForTimeout(1200);
  await expect(preview(page).locator("h2 + .wp-pane__sub")).toHaveText("MHB 50");
});

test("an item that could not be opened never goes live later by itself", async ({ page }) => {
  await desk(page);
  await slow(page, (cmd, a) => (cmd === "preview_song" && a.songId === 3 ? "It could not be read." : undefined));
  await row(page, 0).dblclick();
  await expect(page.locator(".wp-banner--bad")).toContainText("could not be read");
  await slow(page, () => undefined);
  // only looked at
  await row(page, 0).click();
  await expect(preview(page).locator("h2 + .wp-pane__sub")).toHaveText("Blessed Assurance");
  await page.waitForTimeout(400);
  await expect(live(page)).toContainText("Nothing on the screens");
});

test("the arrows and F5 work with the sound panel open, and F5 from a search box", async ({ page }) => {
  await desk(page, []);
  await page.locator(".lt-row--songs").first().click();
  await expect(preview(page).locator("h2 + .wp-pane__sub")).toHaveText("MHB 1, ENG&FANTE");
  await page.locator("input[placeholder*='Title, a line']").focus();
  await page.keyboard.press("F5");
  await expect(live(page).locator(".sl-slide.is-current")).toContainText("O For a thousand");
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.getByRole("button", { name: "Sound", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Sound" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(live(page).locator(".sl-slide.is-current")).toContainText("glories of my God");
});

test("after a click in the service order the right arrow still turns the slide on the screens", async ({ page }) => {
  await desk(page);
  await row(page, 1).dblclick();
  await expect(live(page).locator(".sl-slide.is-current")).toContainText("Come, let us join");
  await row(page, 2).click();
  await expect(preview(page).locator("h2 + .wp-pane__sub")).toHaveText("Morning Light");
  await page.keyboard.press("ArrowRight");
  await expect(live(page).locator(".sl-slide.is-current")).toContainText("Ten thousand thousand");
  await page.keyboard.press("PageUp");
  await expect(preview(page).locator("h2 + .wp-pane__sub")).toHaveText("MHB 50");
});

test("taking an item out can be undone, and the chosen item stays the chosen one", async ({ page }) => {
  await desk(page);
  await row(page, 1).click();
  await expect(preview(page).locator("h2 + .wp-pane__sub")).toHaveText("MHB 50");
  await row(page, 0).hover();
  await page.getByRole("button", { name: "Remove Blessed Assurance" }).click();
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(2);
  await expect(row(page, 0)).toHaveClass(/is-selected|is-current/);
  // the next one after it, not the one after that
  await page.keyboard.press("PageDown");
  await expect(preview(page).locator("h2 + .wp-pane__sub")).toHaveText("Morning Light");
  await row(page, 0).hover();
  await page.getByRole("button", { name: "Remove MHB 50" }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row(page, 0)).toContainText("MHB 50");
  await expect(row(page, 1)).toContainText("Morning Light");
});

test("a save that fails is tried again, and an edit never lands in another service", async ({ page }) => {
  await desk(page, ["MHB 50"]);
  await expect(page.locator(".wp-status")).toContainText("Service saved");
  await slow(page, (cmd) => (cmd === "save_schedule" ? "The disk is busy." : undefined));
  const add = async (t: string) => {
    const r = page.locator(".lt-row--songs", { hasText: t }).first();
    await r.hover();
    await r.getByRole("button", { name: "Add to service" }).click();
  };
  await add("Morning Light");
  await expect(page.locator(".wp-status")).toContainText("Service not saved");
  await slow(page, () => undefined);
  await expect(page.locator(".wp-status")).toContainText("Service saved", { timeout: 8000 });
  // every save is for the service it was made in
  await page.evaluate(() => {
    const w = window as unknown as { __wpSlow: unknown; saves: [number, number][] };
    w.saves = [];
    w.__wpSlow = (cmd: string, a: { id?: number; scheduleId?: number; items?: unknown[] }) => void (cmd === "save_schedule" && w.saves.push([(a.id ?? a.scheduleId)!, a.items!.length]));
  });
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Open or start a service");
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: "New" }).click();
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(0);
  await add("Blessed Assurance");
  await expect.poll(() => page.evaluate(() => (window as unknown as { saves: [number, number][] }).saves.length)).toBeGreaterThan(0);
  const saves = await page.evaluate(() => (window as unknown as { saves: [number, number][] }).saves);
  expect(new Set(saves.map((s) => s[1]))).toEqual(new Set([1]));
});

test("words being typed in the song editor are still there after a look at the service", async ({ page }) => {
  await desk(page, []);
  await page.locator(".lt-row--songs", { hasText: "Morning Light" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Edit/ }).first().click();
  const title = page.locator(".wp-tabpage:not([hidden]) .editor input").first();
  await expect(title).toHaveValue(/Morning Light/);
  await title.fill("Morning Light, new words");
  const tabs = page.getByRole("navigation", { name: "Workspace" });
  await expect(tabs.getByRole("img", { name: "Not saved yet" })).toBeVisible();
  await tabs.getByRole("button", { name: "Service", exact: true }).click();
  await expect(preview(page)).toBeVisible();
  await tabs.getByRole("button", { name: /Song editor/ }).click();
  await expect(title).toHaveValue("Morning Light, new words");
  // the cross on the tab asks first
  await tabs.getByRole("button", { name: "Close tab" }).click();
  await expect(page.getByText("without saving?")).toBeVisible();
  await page.locator("[aria-modal=true]").getByRole("button", { name: "Cancel" }).click();
  await expect(title).toHaveValue("Morning Light, new words");
  await tabs.getByRole("button", { name: "Close tab" }).click();
  await page.locator("[aria-modal=true]").getByRole("button", { name: "Close", exact: true }).click();
  await expect(preview(page)).toBeVisible();
  await expect(page.locator(".wp-tabpage")).toHaveCount(0);
});

test("a theme being worked on waits behind the service, and its keys do nothing there", async ({ page }) => {
  await desk(page, []);
  await page.locator(".lib-tabs").getByText("Themes").click();
  await page.getByText("Classic lyrics").first().click();
  await page.locator(".lt-foot button, .lib-dock button", { hasText: /^Edit/ }).last().click();
  const te = page.locator(".te");
  await te.locator(".te-layers button, .te__layers button", { hasText: "Lyrics" }).first().click();
  await page.keyboard.press("ArrowRight");
  await expect(te.getByText("Unsaved changes")).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Workspace" });
  await tabs.getByRole("button", { name: "Service", exact: true }).click();
  await page.locator("body").press("Delete");
  await tabs.getByRole("button", { name: /^Themes/ }).click();
  await expect(te.getByText("Unsaved changes")).toBeVisible();
  await expect(te.locator(".te-layers button, .te__layers button", { hasText: "Lyrics" }).first()).toBeVisible();
});

test("a button whose request is refused says why instead of doing nothing", async ({ page }) => {
  await desk(page, []);
  await slow(page, (cmd) => (cmd === "clear_all" ? "The screens did not answer." : undefined));
  await page.keyboard.press("Control+k");
  await page.keyboard.type("clear all");
  await page.getByText("Clear all (words, media").click();
  await expect(page.locator(".wp-banner--bad")).toContainText("The screens did not answer.");
});

test("deleting a song that the open service uses says so first", async ({ page }) => {
  await desk(page, ["Morning Light"]);
  const ask = async (name: string) => {
    await page.locator(".lt-row--songs", { hasText: name }).first().click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Delete/ }).click();
  };
  await ask("Morning Light");
  await expect(page.locator("[aria-modal=true]")).toContainText("in the service that is open now");
  await page.locator("[aria-modal=true]").getByRole("button", { name: "Cancel" }).click();
  await ask("Blessed Assurance");
  await expect(page.locator("[aria-modal=true]")).toContainText("A backup is made first");
  await expect(page.locator("[aria-modal=true]")).not.toContainText("open now");
});

test("both languages in one box: the box moves, resizes and nudges", async ({ page }) => {
  await desk(page, []);
  await page.locator(".lib-tabs").getByText("Themes").click();
  await page.getByText("Classic lyrics").first().click();
  await page.locator(".lt-foot button, .lib-dock button", { hasText: /^Edit/ }).last().click();
  const te = page.locator(".te");
  await te.getByLabel("Where they go").selectOption("lines");
  const box = te.locator(".te__canvas .tl:has([data-field=lyrics])");
  const at = async () => (await box.boundingBox())!;
  const drag = async (x: number, y: number, dx: number, dy: number) => {
    await page.keyboard.down("Alt");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y + dy / 2);
    await page.mouse.move(x + dx, y + dy);
    await page.mouse.up();
    await page.keyboard.up("Alt");
  };
  for (const words of [null, "One language"]) {
    if (words) await te.getByRole("radio", { name: words }).click();
    const a = await at();
    await drag(a.x + a.width / 2, a.y + a.height / 2, 30, 24);
    const b = await at();
    expect(b.x - a.x).toBeGreaterThan(25);
    expect(b.y - a.y).toBeGreaterThan(19);
    expect(Math.abs(b.width - a.width)).toBeLessThan(2);
    await drag(b.x + b.width, b.y + b.height, -60, -50);
    const c = await at();
    expect(b.width - c.width).toBeGreaterThan(54);
    expect(b.height - c.height).toBeGreaterThan(44);
  }
  // the numbers and the arrows move the same box
  const left = te.locator("label.prop, .prop", { hasText: /^Left/ }).locator("input").first();
  await left.fill("20");
  await left.press("Tab");
  const frame = (await te.locator(".te__canvas .tv").boundingBox())!;
  expect(Math.abs((await at()).x - frame.x - frame.width * 0.2)).toBeLessThan(3);
  // the second language's row in the list holds the same box
  await te.locator(".te__layer", { hasText: /second/i }).first().click();
  await expect(te.getByText("Both languages are in one box here")).toBeVisible();
  await expect(box.locator(".handle")).toHaveCount(8);
  await expect(left).toHaveValue("20");
});

test("every gap between the cards resizes them, and follows the mouse", async ({ page }) => {
  await desk(page);
  await row(page, 0).dblclick();
  const first = live(page).locator(".sl-slide.is-current");
  await expect(first).toBeVisible();
  const words = await first.innerText();
  const w = async (s: string) => (await page.locator(s).boundingBox())!;
  const pull = async (name: string, dx: number, dy: number) => {
    const b = (await page.getByRole("separator", { name }).boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 5 });
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    await page.mouse.up();
  };
  const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(3);
  let was = await w(".ew-cell--order");
  await pull("Resize the service order", 90, 0);
  near((await w(".ew-cell--order")).width, was.width + 90);
  near((await w(".bg-dock")).width, was.width + 90); // still in line under it
  was = await w(".ew-cell--preview");
  await pull("Resize Preview and Live", -100, 0);
  near((await w(".ew-cell--preview")).width, was.width - 100);
  was = await w(".bg-dock");
  await pull("Resize Backgrounds and the library", 120, 0);
  near((await w(".bg-dock")).width, was.width + 120);
  near((await w(".ew-cell--order")).width, was.width); // only the one below
  was = await w(".ew-top");
  await pull("Resize the upper and lower rows", 0, -60);
  near((await w(".ew-top")).height, was.height - 60);
  // the arrows still belong to the slides after a drag
  await page.keyboard.press("ArrowRight");
  await expect(first).not.toHaveText(words);
  near((await w(".ew-top")).height, was.height - 60);
  // kept for the next time, and put back by a double-click
  const all = async () => Promise.all([".ew-cell--order", ".ew-cell--preview", ".bg-dock", ".ew-top"].map(async (s) => Math.round((await w(s)).width)));
  const kept = await all();
  await page.reload();
  await expect(page.locator(".ew-cell--order")).toBeVisible();
  await expect.poll(all).toEqual(kept);
  await page.getByRole("separator", { name: "Resize Preview and Live" }).dblclick();
  near((await w(".ew-cell--preview")).width, (await w(".ew-cell--live")).width);
  // far too far: every card keeps room to work in
  await pull("Resize Preview and Live", 2000, 0);
  expect((await w(".ew-cell--live")).width).toBeGreaterThan(300);
});

test("where everything is kept: shown, opened, moved; a library someone sent becomes a profile", async ({ page }) => {
  await desk(page, []);
  await page.evaluate(() => {
    const w = window as unknown as { __asked: string[]; __wpSlow: Slow };
    w.__asked = [];
    w.__wpSlow = (cmd, a) => (/^(data_folder_|profile_add)/.test(cmd) && w.__asked.push(`${cmd} ${JSON.stringify(a)}`), undefined);
  });
  const asked = () => page.evaluate(() => (window as unknown as { __asked: string[] }).__asked.join("\n"));
  await page.getByRole("button", { name: "Worship Presenter menu" }).click();
  await page.getByRole("menuitem", { name: "Open the data folder" }).click();
  await expect.poll(asked).toContain('data_folder_open {"profile":false}');
  await page.getByRole("button", { name: /^Settings/ }).click();
  await page.getByRole("button", { name: /Import, backups and sync/ }).first().click();
  await expect(page.getByText("C:\\Users\\Public\\Documents\\Worship Presenter", { exact: true })).toBeVisible();
  await expect(page.getByText(/1\.8 GB/)).toBeVisible();
  await page.getByRole("button", { name: "Keep it somewhere else…" }).click();
  await expect(page.locator("[aria-modal=true]")).toContainText("D:\\Church\\Worship Presenter");
  await page.locator("[aria-modal=true]").getByRole("button", { name: "Cancel" }).click();
  expect(await asked()).not.toContain("data_folder_use");
  await page.getByRole("button", { name: "Keep it somewhere else…" }).click();
  await page.locator("[aria-modal=true]").getByRole("button", { name: "Copy and use it" }).click();
  await expect.poll(asked).toContain('data_folder_use {"folder":"D:\\\\Church\\\\Worship Presenter","copy":true}');
  await page.getByRole("button", { name: "Open profiles…" }).click();
  await page.getByRole("button", { name: "Add a library someone sent…" }).click();
  await expect(page.getByRole("dialog", { name: "Profiles" })).toContainText("Kofi's library");
});

for (const theme of ["light", "dark"])
  test(`a presentation can be deleted from its list, and the red button stays red when pointed at (${theme})`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("wp-ui-theme", t), theme);
    await desk(page, []);
    await page.locator(".lib-tabs").getByText("Presentations").click();
    const rows = page.getByRole("listbox", { name: "Announcements" }).locator(".wp-row");
    await expect(rows.first()).toBeVisible();
    const n = await rows.count();
    const name = (await rows.first().locator(".wp-row__title").innerText()).trim();
    await rows.first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const yes = page.locator("[aria-modal=true]").getByRole("button", { name: "Delete" });
    await yes.hover();
    await page.waitForTimeout(250);
    const look = await yes.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
    expect(look).toEqual(["rgb(194, 47, 38)", "rgb(255, 255, 255)"]);
    await yes.click();
    await expect(rows).toHaveCount(n - 1);
    await expect(rows.filter({ hasText: name })).toHaveCount(0);
  });

test("a verse can be deleted in the song editor, in every language, and brought back", async ({ page }) => {
  await desk(page, []);
  await page.locator(".lt-row--songs").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Edit/ }).click();
  const verse2 = page.locator(".sbs__row", { hasText: "Verse 2" });
  const first = page.locator(".sbs__area").first();
  const words = await first.inputValue();
  await expect(verse2).toHaveCount(1);
  const order = page.getByPlaceholder(/As written/);
  await order.fill("V1 V2 V1");
  await page.getByRole("button", { name: "Delete Verse 2" }).click();
  await expect(verse2).toHaveCount(0);
  await expect(order).toHaveValue("V1 V1");
  await expect(page.locator(".grid--editor .thumb__label", { hasText: "V2" })).toHaveCount(0);
  await page.locator(".sbs__undo").getByRole("button", { name: "Undo" }).click();
  await expect(verse2).toHaveCount(1);
  await expect(order).toHaveValue("V1 V2 V1");
  await expect(first).toHaveValue(words);
});

test("a verse can be deleted in a song with one language too", async ({ page }) => {
  await desk(page, []);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("new song");
  await page.keyboard.press("Enter");
  const words = page.locator("textarea.lyrics");
  await words.fill("[V1]\nOne\n\n[C]\nSing\n\n[V2]\nTwo\n");
  await page.getByLabel("Delete a part").selectOption({ label: "Chorus" });
  await expect(words).toHaveValue("[V1]\nOne\n\n[V2]\nTwo\n");
  await page.locator(".sbs__undo").getByRole("button", { name: "Undo" }).click();
  await expect(words).toHaveValue(/\[C\]\nSing/);
});

test("in a theme, the verse and any other layer can be deleted, with one box or two", async ({ page }) => {
  await desk(page, []);
  await page.locator(".lib-tabs").getByText("Themes").click();
  await page.getByText("Classic lyrics").first().click();
  await page.locator(".lt-foot button, .lib-dock button", { hasText: /^Edit/ }).last().click();
  const te = page.locator(".te");
  await te.getByRole("tab", { name: "Scripture" }).click();
  await te.getByLabel("Where they go").selectOption("together");
  const list = te.locator(".te__layer");
  await expect(list.filter({ hasText: "Verse text" })).toBeVisible();
  const n = await list.count();
  await list.filter({ hasText: "Verse text" }).click();
  await page.keyboard.press("Delete");
  await expect(list).toHaveCount(n - 1);
  await expect(te.locator(".te__canvas [data-field=lyrics]")).toHaveCount(0);
  await te.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(list).toHaveCount(n);
  await list.filter({ hasText: "Second version" }).click();
  await te.getByRole("button", { name: "Delete layer" }).click();
  await expect(list).toHaveCount(n - 1);
  await te.getByRole("button", { name: /^Save(?! as)/ }).click();
  await expect(te.getByText("Unsaved changes")).toHaveCount(0);
});

test("the app opens without a loading screen, in its own colour, and the screens open black", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("wp-ui-theme", "light"));
  await page.route(/assets\/Control.*\.js/, async (r) => (await new Promise((x) => setTimeout(x, 800)), r.continue()));
  await page.goto("/#/control", { waitUntil: "commit" });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe("rgb(223, 230, 240)");
  expect((await page.locator("body").innerText()).trim()).toBe("");
  // said to be ready (the window is shown then) only with the library's songs in place
  await page.waitForFunction(() => document.documentElement.dataset.boot === "done");
  expect(await page.locator(".lt-row--songs").count()).toBeGreaterThan(0);
  await expect(page.locator(".boot")).toHaveCount(0);
  const screen = await page.context().newPage();
  await screen.goto("/#/output/main");
  await expect(screen.locator(".output")).toBeVisible();
  expect(await screen.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(0, 0, 0)");
});

test("a damaged library is said, with what to do", async ({ page }) => {
  await desk(page, []);
  await page.evaluate(() => new BroadcastChannel("wp-live").postMessage({ type: "library-damaged" }));
  await expect(page.locator("[aria-modal=true]")).toContainText("Your library file is damaged");
});

test("the check before the service really opens each item and marks the one that will not play", async ({ page }) => {
  await desk(page, ["MHB 50"]);
  // the video's file is damaged
  await page.route("**/samples/motion-loop.webm", (r) => r.fulfill({ status: 200, contentType: "video/webm", body: "not a video" }));
  await page.locator(".lib-tabs").getByText("Media").click();
  for (const m of ["Motion loop blue", "Sunrise"]) {
    await page.locator(".wp-row--lib", { hasText: m }).first().hover();
    await page.getByRole("button", { name: `Add ${m} to the service` }).click();
  }
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(3);
  await page.getByRole("button", { name: "Check the service order" }).click();
  const panel = page.getByRole("dialog", { name: "Check before the service" });
  const bad = panel.locator(".opn__item--bad", { hasText: "Motion loop blue" });
  await expect(bad).toContainText("will not play on this computer");
  await expect(panel.locator(".opn__item", { hasText: "Sunrise" })).toHaveCount(0);
  await expect(panel).not.toContainText("items can go live");
  await expect(row(page, 1).getByRole("img", { name: "Will not show" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Will not show" })).toHaveCount(1);
  await bad.getByRole("button", { name: "Fix" }).click();
  await expect(row(page, 1)).toHaveClass(/is-selected/);
  // put right: checked again, all is well and the mark is gone
  await page.unroute("**/samples/motion-loop.webm");
  await page.getByRole("button", { name: "Check the service order" }).click();
  await expect(panel).toContainText("Opened all 2 this service uses.");
  await expect(page.getByRole("img", { name: "Will not show" })).toHaveCount(0);
});

test("the check before the service says when a web page does not answer", async ({ page }) => {
  await desk(page, ["MHB 50"]);
  await page.getByRole("button", { name: "Add a web page" }).click();
  await page.getByRole("dialog").locator("input").fill("nowhere.example");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(2);
  await page.getByRole("button", { name: "Check the service order" }).click();
  await expect(page.locator(".opn__item--bad", { hasText: "nowhere.example" })).toContainText("did not answer");
});

test("Ctrl+Z in the service order brings back a move and a removal, and Ctrl+Y does them again", async ({ page }) => {
  await desk(page);
  const names = page.locator(".wp-pane--schedule .wp-row__title");
  const start = await names.allTextContents();
  await row(page, 2).click();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(names).toHaveText([start[0], start[2], start[1]]);
  await row(page, 0).hover();
  await row(page, 0).getByRole("button", { name: /^Remove/ }).click();
  await expect(names).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(names).toHaveText([start[0], start[2], start[1]]);
  await page.getByRole("button", { name: "Undo in the service order" }).click();
  await expect(names).toHaveText(start);
  await page.keyboard.press("Control+y");
  await expect(names).toHaveText([start[0], start[2], start[1]]);
  // a new change ends what could be done again
  await page.keyboard.press("Control+z");
  await row(page, 1).click();
  await page.keyboard.press("Delete");
  await expect(names).toHaveText([start[0], start[2]]);
  await expect(page.getByRole("button", { name: "Redo in the service order" })).toBeDisabled();
  // the notice's Undo is that same step taken back, not a new one
  await page.locator(".wp-banner").getByRole("button", { name: "Undo" }).click();
  await expect(names).toHaveText(start);
  await expect(page.getByRole("button", { name: "Redo in the service order" })).toBeEnabled();
  // nothing reached the screens
  await expect(live(page)).toContainText("Nothing on the screens");
});

test("Ctrl+Z on the Live monitor still undoes the last Go live, not the service order", async ({ page }) => {
  await desk(page);
  await row(page, 0).dblclick();
  await expect(live(page)).toContainText("Blessed Assurance");
  await row(page, 1).dblclick();
  await expect(live(page)).toContainText("MHB 50");
  await page.locator(".wp-live-surface").first().focus();
  await page.keyboard.press("Control+z");
  await expect(live(page)).toContainText("Blessed Assurance");
  await expect(page.locator(".wp-pane--schedule li")).toHaveCount(3);
});

test("the pictures under Preview and Live, and the song folders, are dragged bigger and kept", async ({ page }) => {
  await desk(page);
  await row(page, 0).click();
  const pull = async (name: string, dx: number, dy: number) => {
    const b = (await page.getByRole("separator", { name }).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 5 });
    await page.mouse.up();
  };
  const size = async (what: string) => (await page.locator(what).first().boundingBox())!;
  const pic = ".ew-pane[aria-label=Preview] .ew-out__mon", scr = ".scr .ew-out__mon", tree = ".lt-tree";
  const was = [await size(pic), await size(scr), await size(tree)];
  await pull("Resize the preview picture", 0, -50);
  await pull("Resize the screens under Live", 0, -40);
  await pull("Resize the folders", 60, 0);
  const now = [await size(pic), await size(scr), await size(tree)];
  expect(Math.abs(now[0].height - was[0].height - 50)).toBeLessThan(3);
  expect(Math.abs(now[0].width / now[0].height - 16 / 9)).toBeLessThan(0.03);
  expect(now[1].height).toBeGreaterThan(was[1].height + 15);
  expect(Math.abs(now[2].width - was[2].width - 60)).toBeLessThan(3);
  await page.reload();
  await expect(page.locator(tree)).toBeVisible();
  await expect.poll(async () => Math.round((await size(tree)).width)).toBe(Math.round(now[2].width));
  await expect.poll(async () => Math.abs((await size(pic)).height - now[0].height)).toBeLessThan(2);
  await page.getByRole("separator", { name: "Resize the preview picture" }).dblclick();
  await expect.poll(async () => Math.abs((await size(pic)).height - was[0].height)).toBeLessThan(2);
});

test("what lies over a live web page: only the titles, alerts and props, and out of sight when there are none", async ({ page, context }) => {
  await desk(page, ["MHB 50"]);
  const over = await context.newPage();
  await over.goto("/#/output/main/over");
  const shows = () => over.evaluate(() => (window as unknown as { __wpOver?: boolean }).__wpOver);
  await row(page, 0).dblclick();
  await expect(live(page)).toContainText("MHB 50");
  await expect.poll(shows).toBe(false);
  await expect(over.locator(".tl-box, .slide")).toHaveCount(0);
  expect(await over.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  await page.locator(".wp-service-actions button", { hasText: "Props" }).click();
  const prop = page.locator(".prp__row button.wp-mode", { hasText: "Sermon title" });
  await prop.click();
  await expect(over.locator(".prop")).toHaveCount(1);
  await expect.poll(shows).toBe(true);
  await prop.click();
  await expect(over.locator(".prop")).toHaveCount(0);
  await expect.poll(shows).toBe(false);
});

test("each screen's small picture has that screen's own shape, with the same line breaks, and nothing on the stage is cut off", async ({ page, context }) => {
  const D = { margins: { left: 0, right: 0, top: 0, bottom: 0 }, alpha: false, song_theme_id: null, scripture_theme_id: null, custom: null, display_index: null, display_name: null, on_logo: "logo", on_blank: "blank", show_on_startup: false };
  await page.goto("/#/control");
  await page.evaluate((D) => {
    localStorage.setItem("wp-getting-started", "closed");
    const s = (role: string, name: string, width: number, height: number, more = {}) => ({ ...D, role, name, ndi: { width, height, fps: 30 }, ...more });
    localStorage.setItem("wp-mock-outputs", JSON.stringify([s("main", "Projector", 1024, 768), s("foldback", "Stage TV", 1080, 1920), s("wall", "Wall left", 1920, 1080, { look: "full", region: { x: 0, y: 0, w: 60, h: 100 } })]));
    localStorage.setItem("wp-mock-outputs-at", JSON.stringify(Date.now()));
  }, D);
  await page.reload();
  await page.locator(".lt-row--songs").first().click();
  await expect(preview(page)).toContainText("O For a thousand");
  await page.keyboard.press("F5");
  await expect(live(page).locator(".scr").first()).toContainText("O For a thousand");
  const shape = (i: number) => page.locator(".scr .wp-monitor").nth(i).evaluate((e) => e.getBoundingClientRect().width / e.getBoundingClientRect().height);
  await expect.poll(() => shape(0)).toBeCloseTo(4 / 3, 1);
  expect(await shape(1)).toBeCloseTo(9 / 16, 1);
  expect(await shape(2)).toBeCloseTo(16 / 9, 1);
  // a wall's screen: its own part of a wider picture
  const part = await page.locator(".scr").nth(2).locator(".mon-part").evaluate((e) => e.getBoundingClientRect().width / e.parentElement!.getBoundingClientRect().width);
  expect(part).toBeCloseTo(100 / 60, 1);
  // the lines break as on the screen
  const lines = (p: import("@playwright/test").Page, what: string) =>
    p.locator(what).first().evaluate((e) =>
      [...e.querySelectorAll("p")].flatMap((x) => {
        // each line's words, read off where the letters really are
        const out: string[] = [""];
        let top: number | null = null;
        const w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null)
          for (let i = 0; i < n.length; i++) {
            const r = document.createRange();
            r.setStart(n, i);
            r.setEnd(n, i + 1);
            const at = r.getBoundingClientRect();
            if (at.width && top != null && at.top > top + at.height / 2) out.push("");
            if (at.width) top = at.top;
            out[out.length - 1] += n.data[i];
          }
        return out.map((l) => l.trim());
      }),
    );
  const main = await context.newPage();
  await main.setViewportSize({ width: 1024, height: 768 });
  await main.goto("/#/output/main");
  await expect(main.locator(".tl-box").first()).toBeVisible();
  // the stage, upright: all its words are inside their places, small and large
  const stage = await context.newPage();
  await stage.setViewportSize({ width: 540, height: 960 });
  await stage.goto("/#/output/foldback");
  await expect(stage.locator(".stage-view__now")).toContainText("O For a thousand");
  const cut = (p: import("@playwright/test").Page) =>
    p.locator(".stage-view").first().evaluate((s) => [...s.querySelectorAll<HTMLElement>(".stage-view__top, .stage-view__now, .stage-view__next")].filter((e) => e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2).map((e) => e.className));
  await expect.poll(() => cut(stage)).toEqual([]);
  await expect.poll(() => cut(page)).toEqual([]);
  const onScreen = await lines(main, ".tl-box");
  expect(onScreen.length).toBeGreaterThan(2);
  await expect.poll(() => lines(page, ".scr .tl-box")).toEqual(onScreen);
});

test("Clear: on every screen all but the background plays out, and it all comes back", async ({ page, context }) => {
  await desk(page, ["MHB 50"]);
  const low = await context.newPage();
  await low.goto("/#/output/alternate");
  const main = await context.newPage();
  await main.goto("/#/output/main");
  await page.bringToFront();
  await row(page, 0).dblclick();
  const clear = page.locator(".ew-pane[aria-label=Live]").getByRole("button", { name: "Clear", exact: true });
  for (const p of [low, main]) await expect(p.locator(".tl-box").first()).toContainText("Come, let us join");
  const ground = () => main.locator(".tv").first().evaluate((e) => getComputedStyle(e).background + e.querySelectorAll(".tv__bgfade *").length);
  const before = await ground();
  // the layers play out: they are seen on their way before they are gone
  const seen = low.evaluate(
    () =>
      new Promise<boolean>((done) => {
        const o = new MutationObserver(() => document.querySelector(".tl.anim-out") && (o.disconnect(), done(true)));
        o.observe(document.body, { subtree: true, childList: true, attributes: true });
        setTimeout(() => done(false), 4000);
      }),
  );
  await clear.click();
  expect(await seen).toBe(true);
  for (const p of [low, main]) await expect(p.locator(".tl")).toHaveCount(0);
  await expect(page.locator(".scr .tl")).toHaveCount(0);
  expect(await ground()).toBe(before);
  await clear.click();
  for (const p of [low, main]) await expect(p.locator(".tl-box").first()).toContainText("Come, let us join");
  await expect(page.locator(".scr .tl")).not.toHaveCount(0);
});

test("whole service: a picture and a video stay inside their own small picture", async ({ page }) => {
  await desk(page, ["MHB 50"]);
  await page.locator(".lib-tabs").getByText("Media", { exact: true }).click();
  for (const m of ["Sunrise", "Motion loop blue"]) {
    await page.locator(".wp-row--lib", { hasText: m }).first().hover();
    await page.getByRole("button", { name: `Add ${m} to the service` }).click();
  }
  await page.getByRole("button", { name: "Whole service" }).or(page.getByRole("radio", { name: "Whole service" })).first().click();
  await expect(page.locator(".whole .xf img")).toHaveCount(2);
  const out = await page.locator(".whole .wp-thumb").evaluateAll((all) =>
    all.filter((t) => {
      const b = t.getBoundingClientRect();
      return [...t.querySelectorAll(".xf, .xf img, .tv")].some((x) => {
        const r = x.getBoundingClientRect();
        return r.width < 50 || r.height < 30 || r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1;
      });
    }).length,
  );
  expect(out).toBe(0);
});

test("a long word gets smaller and is never cut in two, on the screen and in the small pictures", async ({ page, context }) => {
  // a song whose first line is one very long word
  const word = "SUPERCALIFRAGILISTICEXPIALIDOCIOUSNESS";
  await context.route("**/assets/*.js", async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()).replaceAll("Morning light is breaking", word) });
  });
  await desk(page, ["Morning Light"]);
  const main = await context.newPage();
  await main.setViewportSize({ width: 1024, height: 768 });
  await main.goto("/#/output/main");
  await page.bringToFront();
  await row(page, 0).dblclick();
  const rows = (p: import("@playwright/test").Page, box: string) =>
    p.locator(`${box} p`, { hasText: word }).first().evaluate((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      const w = r.getBoundingClientRect(), b = e.closest(".tl-box")!.getBoundingClientRect();
      return { lines: new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size, inside: w.left >= b.left - 3 && w.right <= b.right + 3 };
    });
  await expect.poll(() => rows(main, ".output .tl-box")).toEqual({ lines: 1, inside: true });
  await expect.poll(() => rows(page, ".scr .tl-box")).toEqual({ lines: 1, inside: true });
});
