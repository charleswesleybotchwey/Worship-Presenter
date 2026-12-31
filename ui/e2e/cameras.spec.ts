import { expect, test, type FrameLocator, type Page } from "@playwright/test";

// The camera switcher, with three pretend cameras (canvas pictures) in place of real ones.

function pretendCameras() {
  localStorage.setItem("wp-getting-started", "closed");
  localStorage.setItem("wp-cameras-row", "open");
  const all = [
    ["cam-a", "Logitech BRIO (046d:085e)", "#7a4a2b"],
    ["cam-b", "Cam Link 4K (0fd9:0066)", "#2b5d7a"],
    ["cam-c", "HD Webcam C920 (046d:082d)", "#3f6b3a"],
  ];
  const w = window as unknown as { opened: Record<string, number>; unplug: (id: string | null) => void };
  w.opened = {};
  let gone: string | null = null;
  const made: Record<string, MediaStreamTrack[]> = {};
  const md = navigator.mediaDevices;
  // a microphone too; the gains made for it can be read by the tests
  const heard: GainNode[] = ((window as unknown as { heard: GainNode[] }).heard = []);
  const makeGain = AudioContext.prototype.createGain;
  AudioContext.prototype.createGain = function () {
    const g = makeGain.call(this);
    heard.push(g);
    return g;
  };
  const mic = { kind: "audioinput", deviceId: "mic-1", label: "USB Audio CODEC (08bb:2902)", groupId: "" } as MediaDeviceInfo;
  md.enumerateDevices = async () => [...all.filter((c) => c[0] !== gone).map((c) => ({ kind: "videoinput", deviceId: c[0], label: c[1], groupId: "" }) as MediaDeviceInfo), mic];
  md.getUserMedia = async (q) => {
    if (q?.audio) {
      const c = new AudioContext();
      const o = c.createOscillator();
      const to = c.createMediaStreamDestination();
      o.connect(to);
      o.start();
      return to.stream;
    }
    const id = ((q?.video as MediaTrackConstraints)?.deviceId as ConstrainDOMStringParameters)?.exact;
    const c = all.find((x) => x[0] === id) ?? (id ? undefined : all[0]);
    if (!c || c[0] === gone) throw new DOMException("none", "NotFoundError");
    await new Promise((r) => setTimeout(r, 200));
    w.opened[c[0]] = (w.opened[c[0]] ?? 0) + 1;
    const v = document.createElement("canvas");
    [v.width, v.height] = [320, 180];
    const g = v.getContext("2d")!;
    setInterval(() => ((g.fillStyle = c[2]), g.fillRect(0, 0, 320, 180)), 40);
    const s = v.captureStream(25);
    (made[c[0]] ??= []).push(...s.getVideoTracks());
    return s;
  };
  w.unplug = (id) => {
    gone = id;
    if (id) (made[id] ?? []).splice(0).forEach((t) => (t.stop(), t.dispatchEvent(new Event("ended"))));
  };
}

/** The service window with the main screen and the lower third beside it, all drawing. */
async function desk(page: Page): Promise<{ op: FrameLocator; main: FrameLocator; low: FrameLocator }> {
  await page.context().addInitScript(pretendCameras);
  await page.setViewportSize({ width: 2100, height: 920 });
  const f = (id: string, at: string, css: string) => `<iframe id=${id} src="/#/${at}" style="position:absolute;border:0;${css}"></iframe>`;
  await page.route("**/desk.html", (r) => r.fulfill({ contentType: "text/html", body: `<body style="margin:0">${f("op", "control", "width:1440px;height:900px")}${f("main", "output/main", "left:1450px;width:640px;height:360px")}${f("low", "output/alternate", "left:1450px;top:370px;width:640px;height:360px")}` }));
  await page.goto("/desk.html");
  const d = { op: page.frameLocator("#op"), main: page.frameLocator("#main"), low: page.frameLocator("#low") };
  await d.op.getByRole("button", { name: "Use these 3" }).click();
  await expect(d.op.locator(".cam-card")).toHaveCount(3);
  return d;
}
async function songLive(op: FrameLocator) {
  await op.locator(".lt-row--songs").first().click();
  await op.locator(".send-live").click();
}
const card = (op: FrameLocator, n: number) => op.locator(".cam-card").nth(n);
const on = (s: FrameLocator) => s.locator(".camstage:not(.camstage--corner)");
const button = (op: FrameLocator, name: string) => op.getByRole("group", { name: "Change camera" }).getByRole("button", { name, exact: true });
const setUp = (page: Page, p: object) =>
  page.evaluate((x) => {
    localStorage.setItem("wp-mock-cameras", JSON.stringify({ ...JSON.parse(localStorage.getItem("wp-mock-cameras")!), ...x }));
    new BroadcastChannel("wp-live").postMessage({ type: "cameras" });
  }, p);

test("cameras: a click makes one ready, Cut and Fade put it on, and each is opened once", async ({ page }) => {
  const { op, main } = await desk(page);
  await expect(button(op, "Cut")).toBeDisabled();
  await card(op, 1).click();
  await expect(card(op, 1)).toHaveClass(/is-next/);
  await expect(on(main)).not.toHaveAttribute("data-camera", /./);
  await button(op, "Cut").click();
  await expect(on(main)).toHaveAttribute("data-camera", "Cam Link 4K");
  await expect(card(op, 1)).toHaveClass(/is-on/);
  await card(op, 0).click();
  await button(op, "Fade").click();
  await expect(on(main)).toHaveAttribute("data-camera", "Logitech BRIO");
  // the one that left is ready to come back; straight there with a double-click
  await expect(card(op, 1)).toHaveClass(/is-next/);
  await card(op, 2).dblclick();
  await expect(on(main)).toHaveAttribute("data-camera", "HD Webcam C920");
  expect(await main.locator("body").evaluate(() => (window as unknown as { opened: object }).opened)).toEqual({ "cam-a": 1, "cam-b": 1, "cam-c": 1 });
  // Blank covers it, and it is there again at once
  await op.locator(".wp-service-actions button", { hasText: "Blank" }).click();
  await expect(on(main)).not.toHaveAttribute("data-camera", /./);
  await op.locator(".wp-service-actions button", { hasText: "Blank" }).click();
  await expect(on(main)).toHaveAttribute("data-camera", "HD Webcam C920");
  await button(op, "Take off").click();
  await expect(on(main)).not.toHaveAttribute("data-camera", /./);
});

test("cameras: a change never shows black between two cameras", async ({ page }) => {
  const { op, main } = await desk(page);
  await card(op, 0).dblclick();
  await expect(on(main)).toHaveAttribute("data-camera", "Logitech BRIO");
  await page.waitForTimeout(700);
  // straight to one that was not made ready
  const least = main.locator("body").evaluate(async () => {
    let least = 9;
    for (const end = performance.now() + 1500; performance.now() < end; await new Promise((r) => requestAnimationFrame(r))) {
      const whole = [...document.querySelectorAll<HTMLElement>(".camstage__one")].filter((x) => x.querySelector('[data-feed="ready"]')).map((x) => Number(getComputedStyle(x).opacity));
      least = Math.min(least, Math.max(0, ...whole));
    }
    return least;
  });
  await card(op, 1).dblclick();
  expect(await least).toBe(1);
  await expect(on(main)).toHaveAttribute("data-camera", "Cam Link 4K");
});

test("cameras: on the lower third the words stay over the camera", async ({ page }) => {
  const { op, low } = await desk(page);
  await op.getByRole("button", { name: "Set up the cameras" }).click();
  await op.getByRole("tab", { name: "Screens and changes" }).click();
  await op.getByRole("checkbox", { name: "Lower third" }).check();
  await op.getByRole("button", { name: "Close", exact: true }).click();
  await songLive(op);
  await expect(low.locator(".tl-box").first()).toBeVisible();
  await card(op, 0).dblclick();
  await expect(on(low)).toHaveAttribute("data-camera", "Logitech BRIO");
  await expect(on(low)).not.toHaveClass(/camstage--over/);
  await page.waitForTimeout(700);
  const box = low.locator(".tl-box").first();
  const above = await box.evaluate((el) => {
    const slide = el.closest(".xf")!;
    return Number(getComputedStyle(slide).zIndex) > 0;
  });
  expect(above).toBe(true);
});

test("cameras: a layout beside the words is made once and brought on like a camera", async ({ page }) => {
  const { op, main } = await desk(page);
  await songLive(op);
  await op.getByRole("button", { name: "New camera layout" }).click();
  await op.locator(".cve-layouts__card", { hasText: "Beside the words" }).click();
  await op.getByLabel("Name of the layout").fill("Preacher and verse");
  await op.getByRole("button", { name: "Save", exact: true }).click();
  await expect(op.getByText("Saved. It is in the row of cameras")).toBeVisible();
  await op.getByRole("button", { name: "Close", exact: true }).click();
  await expect(op.locator(".cam-card")).toHaveCount(4);
  await card(op, 3).dblclick();
  await expect(on(main)).toHaveAttribute("data-camera", "Preacher and verse");
  await expect(on(main)).toHaveClass(/camstage--over/);
  await expect(main.locator(".camstage__layout video")).toHaveCount(1);
  await expect(main.locator(".camstage__layout .tl-box").first()).toBeVisible();
});

test("cameras: the sweep covers the screen before the picture changes", async ({ page }) => {
  const { op, main } = await desk(page);
  await card(op, 0).dblclick();
  await expect(on(main)).toHaveAttribute("data-camera", "Logitech BRIO");
  await card(op, 1).click();
  const seen = main.locator("body").evaluate(async () => {
    const start = document.querySelector(".camstage")?.getAttribute("data-camera");
    for (const end = performance.now() + 4000; performance.now() < end; await new Promise((r) => requestAnimationFrame(r))) {
      if (document.querySelector(".camstage")?.getAttribute("data-camera") === start) continue;
      const band = document.querySelector(".sweep__strip > span:nth-child(3)")?.getBoundingClientRect();
      // the slanted band covers from side to side
      return !!band && band.left + innerHeight * 0.25 <= 0 && band.right - innerHeight * 0.25 >= innerWidth;
    }
    return null;
  });
  await button(op, "Sweep").click();
  expect(await seen).toBe(true);
  await expect(main.locator(".sweep")).toHaveCount(0);
});

test("go live behind the logo sweep", async ({ page }) => {
  const { op, main, low } = await desk(page);
  await op.locator(".lt-row--songs").first().click();
  await op.getByRole("button", { name: "Send to Live behind the logo sweep" }).click();
  await expect(main.locator(".sweep")).toHaveCount(1);
  // a see-through lower third has nothing to sweep: its words only change
  await expect(low.locator(".sweep")).toHaveCount(0);
  await expect(main.locator(".tl-box").first()).toBeVisible();
  await expect(main.locator(".sweep")).toHaveCount(0);
});

test("cameras: one that is pulled out comes back by itself", async ({ page }) => {
  const { op, main } = await desk(page);
  await card(op, 0).dblclick();
  await expect(on(main)).toHaveAttribute("data-camera", "Logitech BRIO");
  const all = (id: string | null) => Promise.all([op, main].map((f) => f.locator("body").evaluate((_, x) => (window as unknown as { unplug: (id: string | null) => void }).unplug(x), id)));
  await all("cam-a");
  await expect(card(op, 0).getByText("not available")).toBeAttached();
  // the church sees no message
  await expect(main.locator(".camfeed__problem")).toBeHidden();
  await all(null);
  await expect(card(op, 0).getByText("not available")).toHaveCount(0, { timeout: 8000 });
  await expect(main.locator(".camfeed__problem")).toHaveCount(0, { timeout: 8000 });
});

test("cameras: names and behind the words are kept, and macros can switch", async ({ page }) => {
  const { op, main } = await desk(page);
  await op.getByRole("button", { name: "Set up the cameras" }).click();
  await op.getByLabel("Name of camera 1").fill("Pulpit");
  await op.getByRole("button", { name: "Close", exact: true }).click();
  await expect(card(op, 0)).toContainText("Pulpit");
  await setUp(page, { mode: "behind" });
  await songLive(op);
  await op.getByRole("button", { name: "Macros" }).click();
  await op.getByRole("button", { name: "New macro" }).click();
  await op.locator(".mac__name input, input[aria-label='Name'], .mac input").first().fill("To the pulpit");
  await op.locator("select", { has: op.locator('option[value="camera_on"]') }).first().selectOption("camera_on");
  await op.getByLabel("Which camera").selectOption("camera:1");
  await op.getByLabel("How it changes").selectOption("cut");
  await op.getByRole("button", { name: "Save", exact: true }).click();
  await op.getByRole("button", { name: /^To the pulpit/ }).first().click();
  await expect(on(main)).toHaveAttribute("data-camera", "Pulpit");
  await expect(on(main)).not.toHaveClass(/camstage--over/);
  await expect(main.locator(".tl-box").first()).toBeVisible();
});

test("instant replay: the last seconds come again in slow motion, then the camera is back", async ({ page }) => {
  const d = await desk(page);
  await songLive(d.op);
  await card(d.op, 1).dblclick();
  await expect(d.main.locator(".camstage")).toHaveAttribute("data-camera", "Cam Link 4K");
  // no camera is kept until it is chosen: the button opens the choices
  await d.op.getByRole("button", { name: "Replay", exact: true }).click();
  const box = d.op.getByRole("dialog", { name: "Replay choices" });
  await box.getByRole("checkbox", { name: "Cam Link 4K" }).click();
  await box.getByRole("radio", { name: "5 s" }).click();
  await expect(box.getByRole("radio", { name: "5 s" })).toHaveAttribute("aria-checked", "true");
  await box.getByRole("radio", { name: "Normal speed" }).click();
  await page.waitForTimeout(3200);
  await d.op.getByRole("button", { name: "Replay 5 s" }).click();
  const clip = d.main.locator(".camstage video[src^='blob:']");
  await expect(clip).toHaveCount(1);
  await expect(d.main.locator(".camstage")).toHaveAttribute("data-camera", "Cam Link 4K, replay");
  await expect.poll(() => clip.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.5);
  // its picture is the camera's own
  const colour = await clip.evaluate((v: HTMLVideoElement) => {
    const c = document.createElement("canvas");
    [c.width, c.height] = [8, 8];
    c.getContext("2d")!.drawImage(v, 0, 0, 8, 8);
    return [...c.getContext("2d")!.getImageData(4, 4, 1, 1).data];
  });
  expect(Math.abs(colour[2] - 0x7a)).toBeLessThan(14);
  await expect(d.op.getByRole("button", { name: "End the replay" })).toBeVisible();
  // by itself, at its end
  await expect(d.main.locator(".camstage")).toHaveAttribute("data-camera", "Cam Link 4K", { timeout: 9000 });
  await expect(clip).toHaveCount(0);
  await d.op.getByRole("button", { name: "Replay choices" }).click();
  await box.getByRole("button", { name: "Show the last one again" }).click();
  await expect(clip).toHaveCount(1);
  await d.op.getByRole("button", { name: "End the replay" }).click();
  await expect(clip).toHaveCount(0);
});

test("the sound mixer: video, music and a microphone that follows a camera", async ({ page }) => {
  const d = await desk(page);
  await songLive(d.op);
  await d.op.getByRole("button", { name: "Tools" }).click();
  await d.op.getByRole("button", { name: "Sound", exact: true }).click();
  const mix = d.op.getByRole("dialog", { name: "Sound" });
  await mix.getByRole("button", { name: "Add a microphone or capture card" }).click();
  await mix.getByRole("button", { name: "USB Audio CODEC" }).click();
  const strip = mix.getByRole("group", { name: "USB Audio CODEC" });
  const gain = () => d.op.locator("body").evaluate(() => { const h = (window as unknown as { heard: GainNode[] }).heard; return h.length ? Math.round(h[h.length - 1].gain.value * 100) / 100 : -1; });
  // it starts muted, but its meter moves
  await expect.poll(gain).toBe(0);
  await expect.poll(() => strip.locator(".mix__meter span").evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a)).toBeGreaterThan(0.5);
  await strip.getByRole("button", { name: "Unmute" }).click();
  await expect.poll(gain).toBe(1);
  await expect(d.op.locator(".tool-chip", { hasText: "USB Audio CODEC" })).toBeVisible();
  await strip.getByRole("combobox").selectOption({ label: "With camera Cam Link 4K" });
  await expect.poll(gain).toBe(0);
  await expect(strip).toContainText("Waits for its camera");
  await page.keyboard.press("Escape");
  await expect(mix).toHaveCount(0);
  await card(d.op, 1).dblclick();
  await expect.poll(gain).toBe(1);
  // everything off with one button, and back as it was
  await d.op.locator(".tool-chip", { hasText: "USB Audio CODEC" }).click();
  await mix.getByRole("button", { name: "Mute everything" }).click();
  await expect.poll(gain).toBe(0);
  await expect(mix.getByRole("button", { name: "Unmute Video" })).toBeVisible();
  await mix.getByRole("button", { name: "Sound back on" }).click();
  await expect.poll(gain).toBe(1);
  await expect(mix.getByRole("button", { name: "Mute Video" })).toBeVisible();
});

test("the logo sweep has its own page in Settings: from a right click on its button, kept, and the same in the camera window", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("wp-getting-started", "closed"));
  await page.goto("/#/control");
  // nothing in Preview yet: the right click works all the same, and a click sends nothing
  const b = page.getByRole("button", { name: "Send to Live behind the logo sweep" });
  await expect(b).toHaveAttribute("aria-disabled", "true");
  await b.click({ button: "right", force: true });
  await expect(page.getByRole("heading", { name: "Logo sweep", level: 2 })).toBeVisible();
  const time = page.getByLabel("How long the sweep takes");
  await time.fill("2000");
  await expect(page.locator(".sweep-page")).toContainText("Takes 2.0 seconds");
  await page.locator(".sweep-page input[type=color]").first().fill("#ff0000");
  // left at once: the change is kept
  await page.keyboard.press("Control+k");
  await page.keyboard.type("set up the cameras");
  await page.keyboard.press("Enter");
  const cam = page.getByRole("dialog", { name: "Set up the cameras" });
  await cam.getByRole("tab", { name: "Screens and changes" }).click();
  await expect(cam).toContainText("Takes 2.0 seconds");
  await expect(cam.locator(".cam-set__sweep input[type=color]").first()).toHaveValue("#ff0000");
  await cam.getByRole("button", { name: "Close" }).click();
  await page.getByRole("navigation", { name: "Settings" }).getByRole("button", { name: "Keyboard" }).click();
  await page.getByLabel("Find a setting").fill("stinger");
  await page.keyboard.press("Enter");
  await expect(time).toHaveValue("2000");
  await page.getByRole("button", { name: "Try it" }).click();
  await expect(page.locator(".sweep-page .sweep")).toHaveCount(1);
  await expect(page.locator(".sweep-page .sweep")).toHaveCount(0);
});
