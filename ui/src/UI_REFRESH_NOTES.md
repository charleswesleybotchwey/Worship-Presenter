# Worship Presenter — UI/UX refresh

This is a source-level visual refinement. It does not change live/preview behavior, hotkeys, media output, or rendering of projected slides.

## Improvements
- Harmonized dark navy and light cool-neutral palettes with accessible text tones.
- Modernized workspace tabs, theme toggle, buttons, dialogs, form fields, search, sidebar rows, monitors, and status bar.
- Increased tap/keyboard target size and scanability in the operator shell.
- High visibility keyboard focus and selection states.
- Reduced motion option honored; smaller window adjustments.
- Live/red, preview/green, warning/amber semantics preserved.
- Existing theme toggle and system-theme behavior remain available.

## Run
From `ui`: `npm ci`, then `npm run build` and `npm test`; `npm run dev` launches the Vite development interface. Desktop functionality also needs the existing Tauri/Rust environment described in the project's README.
