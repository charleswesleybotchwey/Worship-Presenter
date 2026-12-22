# Worship Presenter: handover

Written 22 December 2026 for the next model taking over this project from a long chat.
Read this whole file once, then `CLAUDE.md` (the short rules), before changing anything.

---

## 1. Where everything lives

| What | Where |
|---|---|
| Source of truth | GitHub: `charleswesleybotchwey/Worship-Presenter` (public repo, `main` branch) |
| The owner's working copy (Windows) | `C:\Users\<owner>\Documents\GitHub\Worship-Presenter` (GitHub Desktop clone). **This is the folder to attach to the chat.** |
| A second, older clone | `C:\Users\<owner>\source\repos\charleswesleybotchwey\Worship-Presenter` (ignore it unless the owner says otherwise) |
| Windows installer builds | GitHub Actions, `.github/workflows/windows-build.yml` (every push builds; a `v*` tag releases) |
| Earlier deliveries | `worship-presenter.zip`: the whole source tree, without `target/`, `node_modules/`, `dist/` and test output |
| Product spec (original) | https://claude.ai/artifact/4ANhbed4f4BFnnMuMRMkGU |
| Design brief | `docs/design/design-brief-v1.0.md`, logos in `docs/design/` |
| Release steps | `docs/RELEASE-CHECKLIST.md` |
| Audits | `docs/security/audit-2026-11-11.md`, `docs/performance/audit-2026-11-18.md` |

**Where finished work goes (the product destination).**
- When the owner's folder is attached, write changes straight into
  `Documents\GitHub\Worship-Presenter`. He reviews and commits them in GitHub Desktop, and the
  push builds the installer.
- When no folder is attached, deliver the full source as `worship-presenter.zip` (same exclusions
  as above) for him to unpack over that folder.
- Never deliver part of a tree.

**Before the first change in the new chat:** check that the attached folder holds the latest code.
The newest code (22 Dec 2026) is in the last `worship-presenter.zip` from the previous chat. If the
owner has not unpacked it over his clone yet, ask him to:
1. Commit what he has in GitHub Desktop.
2. Unpack the zip's `wp` folder over `Documents\GitHub\Worship-Presenter`, replacing files.
3. Look over the changes in GitHub Desktop, then commit.

Check by searching for `HANDOVER.md` at the repo root and `function scripture_from` in
`crates/wp-core/src/themes.rs`. If both are there, the folder is current. (Second chat: also
`fn keep_on` in `src-tauri/src/remote.rs`.)

---

## 2. The owner and how he works

- Charles, in Ghana. Call him **"buddy"**. Keep replies **short, with little formatting**: what
  changed, what he should try, and the file.
- **Hands-on mode.** You write and run everything: code, tests, builds, packaging. He tests on
  real Windows machines (projectors, TVs, NDI to OBS/vMix, speech engines) and reports back,
  often by voice-typed messages and screenshots. Read the screenshots closely; voice-typing
  garbles words ("teams" means "themes", "sreen" means "screen").
- He can't easily run Tauri locally. **Windows builds happen in GitHub Actions.** He pastes the
  build errors back to you.
- **Public repo: never put keys or secrets in code.** Users paste their own API keys (Deepgram,
  Pixabay, Unsplash, Planning Center, YouTube) into the app. The updater's private key lives
  only in GitHub Secrets.
- When he attaches files he has already edited, edit those copies. Don't regenerate them.

---

## 3. Product decisions (all his; keep them)

- A product **for any church**. No PMKY or other church name anywhere in it. Two pilot
  churches before public release.
- Stack: **Tauri 2 + Rust workspace + React/TypeScript + SQLite.** He has thought about leaving
  Tauri because of UI and NDI pain. Don't switch without asking him.
- Benchmarks:
  - **ProPresenter** is the main one: named screens with looks, layers and props, slide groups
    and arrangements, Title Designer–style themes.
  - **EasyWorship** for familiarity (layout, double-click to Preview, triple-click to go live).
  - **FreeShow's source** for how features are built.
  - Don't copy EasyWorship's look so closely that it invites legal trouble.
- **Languages:** Ghanaian languages are first class (ɛ ɔ ŋ, Twi/Fante/Ga). Songs in two languages
  show both, in the song's order. For three or more, he picks the languages in Preview, and that
  choice carries to later songs with the same languages. Scripture versions are ticked, one or
  more, like Bible Show.
- **Themes:** one theme per output. Each theme holds a **songs layout and a scripture layout**.
  A service item's own theme applies to the main screen only.
- **Two languages:** a theme can use two boxes, one box (one language after the other), or one
  box line by line. The second language keeps its own colour, italic, bold, font and size.
- **Backgrounds** panel in the bottom area beside the library. It only swaps the theme
  background. Each output decides whether it takes backgrounds.
- **Interface:** modern, linear and "3D", not flat and not AI-looking. **No emojis anywhere.
  Use SVG icons** (`ui/src/Icon.tsx`). Dark and light themes. The phone remote follows the
  desk's theme.
- **Output windows must never cover the app** when they share a display. Popovers and notices
  must close easily (Esc, a click outside).
- **NDI** must carry video, pictures and text. The NDI runtime is packaged with the installer.
- PowerPoint is never turned into snapshot images.
- Opening an EasyWorship schedule must not add its songs to the library.
- The user picks the speech engine. The light engine is the default.

---

## 4. Code map

```
crates/wp-core      Rust: database, songs/Bibles/themes/schedule, import (EW, ProPresenter, OpenLyrics,
                    Bible Show .bib), live state machine (live.rs), search, NDI keying (ndi/key.rs)
crates/wp-render    Rust: built-in renderer for NDI/stream (themes drawn without a webview)
crates/wp-remote    Rust: phone remote server (axum) + web/remote.html, stage.html, follow.html
crates/wp-audio     Rust: audio, speech engines
src-tauri/          Tauri app: lib.rs (commands, windows, outputs; very large), remote.rs (remote host),
                    ndi.rs (Windows window capture → NDI), stream.rs (RTMP)
ui/src/             React: Control.tsx (main window; very large), Output.tsx (screen windows),
                    SlideView.tsx, theme/ (ThemeView renders themes, ThemeEditor), features/…,
                    api.ts (Tauri calls) and api.mock.ts (the browser stand-in for tests/screenshots)
ui/e2e/             Playwright interface tests (run against the browser stand-in)
docs/               brief, audits, release checklist, design baselines
```

About 53,000 lines in all. `src-tauri/src/lib.rs` and `ui/src/Control.tsx` are the largest files,
the hardest to work in, and the most likely to break.

---

## 5. Build, test, look

Linux sandbox (what the previous model used; Windows targets can't be installed there):

```bash
# Rust (all crates + the app library)
WHISPER_DONT_GENERATE_BINDINGS=1 CARGO_PROFILE_DEV_DEBUG=0 cargo test -p wp-core -p wp-remote -p wp-render -p worship-presenter --lib
# UI
cd ui && npx tsc --noEmit -p . && npx vite build && npx vitest run
# Interface tests (serve dist, so build first; stop any `vite preview` on :4173 before)
PW_CHROMIUM=<chromium path> CI=1 npx playwright test --reporter=line --retries=0
```

Last results (22 Dec 2026, second chat): Rust 240 tests, vitest 54, Playwright 82. All passing.

- **Seeing the UI:** `npx vite preview --port 4173`, then Playwright scripts that open
  `#/control` and `#/output/main` (a second page acts as the screen). Add
  `localStorage.setItem('wp-getting-started','closed')` first. The browser stand-in
  (`api.mock.ts`) answers every Tauri call. Hash flags `?crash`, `?powercut`, `?fresh` act out
  those situations.
- **Rules:** a new Tauri command must be added to `generate_handler!`, `api.ts` and
  `api.mock.ts`. A new setting key must be added to the `SETTINGS` whitelist in `lib.rs`.
- **Windows-only code** (`#[cfg(windows)]`: NDI window capture, stream capture, window placement)
  **does not compile in the sandbox.** Last time, two missed call sites broke the Windows build
  (fixed 21 Dec). Search every call site by hand when you change a signature.

---

## 6. What happened in the last chat (Dec 2026, newest last)

- **NDI and lower third:** the lower third keeps a picture or video background over NDI, both
  in the built-in renderer and in window capture (sent solid, not keyed, when media fills it).
- **Interface pass from screenshots:**
  - The Tools menu was cleaned up.
  - The Live pane's tools fit in one row, with Words, Tune and Stage popovers.
  - The V1/V2 section tiles are pinned above the Live slides.
  - The Media tab header is compact.
  - The output dots are named, and the "Disconnected" note no longer overlaps.
  - The palette lists each group once.
- **Settings redesigned:** 12 pages in 4 groups, cards, a search box, and the old page names
  still work.
- **Theme editor:**
  - The right panel was reorganised: labels above controls, folding sections that say what is
    on, and icon actions on the layer.
  - Layers copy and paste between themes and layouts.
  - "Copy layout from…" copies a whole layout from another theme.
  - A scripture layout is now **built from the theme's own design** (a lower third stays a
    lower third), not the full-screen default.
  - In one-box mode, the second language has its own colour, italic, bold, font and size again.
- **Songs in one language** now fill both language boxes, so no empty band is left.
- **Web page items** show the actual page in the Preview and Live monitors (CSP `frame-src`
  opened, sandboxed, silent). "https://" is added for the user.
- **Phone remote:** follows the desk's dark or light theme. A Songs tab searches the library and
  sends songs Live (two taps), to Preview or to the service order.
- **No emojis:** every one was replaced by an SVG icon.
- **Backgrounds:** a double-click no longer switches a background off. The panel says why the
  main screen isn't showing the background (Media off, words-only screen, a picture or
  presentation live).
- **Screen canvas** moved from Tools to Settings → Screens and outputs → the screen's canvas
  button.

---

### Second chat (22 Dec 2026)

- **Updater.** The signing key, `latest.json` and the signatures of v3.0 to v4.3 were checked
  against the published installers: all correct. What was wrong:
  - A release made on GitHub's page is "latest" before its installer exists, so every check failed
    until the build finished (and for good with V3.2 and v3.1, which never got files: the capital
    V did not start a build). Now the `hold` job keeps a new release as a pre-release until the
    files are attached, `V` tags build too, and the release job checks what installed copies see.
  - The app looked once a day and counted a failed look. Now: at every start, every 4 hours, and
    10 minutes after a failure. Results go to the log ("UPDATE").
  - Windows closes the app hard to install, which looked like a crash to the new version. Fixed.
- **Phone remote** (`remote.rs`, `keep_on`): starts with the app, keeps trying (network not up,
  port still held), follows the computer to a new address (phones scan the code and join again there), and
  carries over between profiles. At the same address, joined phones stay joined when the app
  restarts (sealed in settings as `remote_phones`; six hours idle, or signed out, ends it). Settings says what it is waiting for.
- **CI:** `windows-check` job (cargo check on windows-2022) on every push.
- **Old scripture layouts:** asked once in a banner, with now/changed pictures to tick
  (`themes::old_scripture_layouts`). Layouts changed by hand are never offered.
- **NDI built-in renderer:** one-box second language has its own font, weight and size
  (`pairedSize`, 86 % when not set), as on the screens.
- **Icons:** symbols on buttons are SVG icons; a test guards the main window. Keyboard hints in
  the shortcut sheet keep their arrows (they are key names).
- **Releases** wait for the interface tests too: one failure keeps the version held back.
- **Short laptop screens** (`max-height: 820px` in `shell.css`): the panes get more of the height
  and the monitor strip is one line, so Live shows more slides. Preview's languages all fit.
- **Theme editor:** brand-colour swatches are round, on their own line.
- **Stream monitor** (Tools; `ui/src/StreamMonitor.tsx`): the pictures each NDI output and the
  recording or stream are sending (`ndi://…/sent/…`), who receives them, and "Keep open".
- **Test NDI** (`ndi_self_test`, in the monitor and in Settings → Screens and outputs): sends a test
  picture, finds it, receives it back, and says what is wrong. Tried here with a real NDI library:
  `pip download ndi-python` holds `libndi.so.6`; set `NDI_RUNTIME_DIR_V6` to its folder, run
  `avahi-daemon`, then `cargo test -p worship-presenter --lib real_ndi -- --ignored`.
- **NDI lower third:** with nothing live, or on Blank or Logo, the built-in renderer left the
  theme's empty band on the stream. It is now fully see-through, as on a monitor.
- Stand-in flags added: `?sending`, `?noupdate`, `?remotewait`, `?oldthemes`.

---

### Third part (22 Dec 2026, evening): the redesign he approved as a mockup

Mockup: https://claude.ai/artifact/FZtrXCw9V7ivjbnaXk6yBa (his own layout, not another app's look).

- **The look** is one last style file, `ui/src/ui/look.css`, over `shell.css`; its colours are in
  `tokens.css`. Change the look there. Blue is for choices, red only for what is on the screens,
  green for what is ready. When `shell.css` is next tidied, fold the two together.
- **Service screen:** one top row while only the service is open (tabs come with a second page);
  Backgrounds fixed at the bottom left, as wide as the service order, no hide button; Look moved
  from Live to the toolbar; every screen shown under Live (3, or 4 on a wide window, then a list;
  one only on "low spec"); only the watched one plays video.
- **Preview → Whole service** (`features/service/WholeService.tsx`): every item with its slides,
  read and drawn as they come into view. List is still what a new install opens with (not asked).
- **Song rows** have "Add to service". Section names are chips; colours in `groups.ts`.
- **Popups:** the Live tools' boxes open beside the Live pane (`ui/besideLive.ts`); none covers Go
  live (tested).
- **Theme editor:** Styles tab (`theme/styles.ts`: 12 ready styles, "Everything" or "Colours,
  fonts"; the church's other themes too), Find an option, Put back per section (to the last save),
  Redo, Grid, test words under the slide, more layers to add.
  New theme fields: layer `turn`; shape `"oval"`; background `blur`, `zoom`, `grey`, `dimHow`.
  All are in `ThemeView.tsx` **and** in `wp-render` (NDI and stream), with tests. Any new theme
  field must go in both.
- Gradient words with a shadow were muddy on the screens (the shadow was painted over the
  letters). Fixed in `textCss`; the reading check now understands gradient words.
- **Canvases** (screen canvas, designed slides): Undo/Redo (`ui/useUndo.ts`), the middle catches a
  box, eight handles on designed slides, double-click to type.

---

## 7. Known problems: fix these first

1. **Not yet proven on Windows:** an update from one installed version to the next (the first
   version with these fixes must be installed by hand or by the old updater), and the
   `hold` and `windows-check` jobs, which have not run on GitHub yet.
2. **Web pages** only reach the main screen, in their own window. They don't reach NDI, the stage
   or lower thirds. Sites that refuse to be framed stay blank in the monitors.
3. **Huge files:** split `ui/src/Control.tsx` and `src-tauri/src/lib.rs` into modules without
   changing behaviour. Do it with tests running after each step.
4. Some e2e tests lean on fragile selectors. As the UI changes, prefer roles and labels.
5. **The installer isn't code-signed**, so Windows can warn "Windows protected your PC". It needs a
   signing certificate, which is the owner's decision.

---

## 8. Ideas he hasn't answered yet (offer, don't build unasked)

- Should Preview open on Whole service instead of List?
- A second operator on another computer.
- Auto-advance for announcements and lyrics with timings.
- Hymnal importers for his own hymn files. They need the files from him.
- A gap or size option for the one-box second language. Partly done (size).

---

## 9. How to make the work better (asked of the next model)

- **Look before and after every UI change.** Take Playwright screenshots of the affected screen
  at 1440×900 and 1366×768, in dark and light. Fix anything cut off, overlapping or uneven before
  delivering.
- **Keep a visual baseline.** `docs/design/baselines/` exists. Make it a habit: capture key screens
  and compare after changes.
- **Test what he reported:** each bug he reports gets an e2e or Rust test that fails before the
  fix.
- **Windows safety:** a CI check job (`windows-check`), and hand-check every `#[cfg(windows)]` caller.
- **One build per reply:** rebuild, run all suites, package, then send one file and a short note.
- **Write in his words.** Labels are plain English, sentence case, with no jargon (he is a church
  media operator, not a programmer). Keep option texts short and put the explanation in a tooltip.
