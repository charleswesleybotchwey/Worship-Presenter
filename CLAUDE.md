# Worship Presenter: rules for every session

Read `HANDOVER.md` first. It has the full history, decisions, code map and known problems.

- Owner: Charles. Call him "buddy". Short replies, little formatting.
- You write and run everything (code, tests, builds, packaging). He tests on Windows and sends
  screenshots and build errors.
- Public repo: **no keys or secrets in code**. The updater's private key is only in GitHub Secrets.
- A product for any church. No church names in the app.
- **No emojis in the interface. Use SVG icons** from `ui/src/Icon.tsx`.
- Labels in plain words, sentence case and short. Explanations go in tooltips.
- Benchmark is ProPresenter. Familiar where EasyWorship users expect it.
- Ghanaian letters (ɛ ɔ ŋ) and two-language songs are first class.
- Output windows never cover the app. Popovers close with Esc and a click outside.
- New Tauri command: add it to `generate_handler!`, `ui/src/api.ts` and `ui/src/api.mock.ts`.
  New setting: add it to `SETTINGS` in `src-tauri/src/lib.rs`.
- `#[cfg(windows)]` code doesn't compile on Linux. Check every caller by hand when a signature
  changes.

Checks before delivering (all must pass):

```bash
WHISPER_DONT_GENERATE_BINDINGS=1 CARGO_PROFILE_DEV_DEBUG=0 cargo test -p wp-core -p wp-remote -p wp-render -p worship-presenter --lib
cd ui && npx tsc --noEmit -p . && npx vite build && npx vitest run && CI=1 npx playwright test --retries=0
```

Look at every changed screen in screenshots (1440×900 and 1366×768, dark and light) before
delivering.

Deliver into the attached repo folder (he commits in GitHub Desktop). With no folder attached,
deliver the whole tree as `worship-presenter.zip`.
