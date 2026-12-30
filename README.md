# Worship Presenter

Church presentation software for Windows: songs, scriptures, media and announcements on
the projector, the stream and the stage, in English and Ghanaian languages.
Bilingual songs are first class, with extras such as automatic scripture recognition. Churches moving from other software can bring their songs, Bibles and
themes with them.

## What it does

- **Moving from EasyWorship**: its songs, Bibles and themes import (Settings → Import), and
  The menu under the app's icon → Open an EasyWorship schedule opens a saved EasyWorship 7 schedule (.ewsx).
- **Songs** with two languages on one slide (e.g. English and Fante), chords for the band,
  and quick hymn numbers ("555", "MHB 1"). Find a song's words online by title and artist
  (Songs → right-click → Find lyrics online): Hymnary.org for hymns, LRCLIB for others.
- **Scriptures** from any Bible you add, including free downloads (Scriptures → More
  available…). English references work in every Bible.
- **Scripture recognition**: listens to the preacher and suggests the verse being
  announced or read. Nothing goes on screen until you choose.
- **Web pages** in the service ("Add a web page" in the Schedule): shown in Preview and Live, and over the main screen when live.
- **Media, PowerPoint and PDF**, announcements, timers, alerts and background music. Free
  pictures and videos from Pixabay and Unsplash (Media → Online; each needs a free key).
- **Squeeze back**, as on TV: the screen shrinks with a movement and the offering or a notice comes in around it.
- **Camera switcher**: USB, capture card and NDI cameras in a row, live. Choose one, then cut, fade or sweep the logo across. Layouts put two cameras side by side, or the preacher beside the verse. On the lower third the words stay over the camera, ready to stream or record.
- **Themes**: a gallery of 45 designed themes (worship, hymns, kente and adinkra, young people, the church year, weddings and funerals) and 12 lower thirds. Each one covers songs, readings and announcements, in fifteen colour sets or your brand, with backgrounds that can move slowly. Everything can be changed in the editor.
- **Titles**: 65 ready designs for names, verses, sermons, notices, giving, countdowns, scores and whole screens, in twelve colour sets or your brand. Or build your own from shapes, words and photos, each with its own movement. Type the list once, click a line in the service. Scoreboards and countdowns too, from the desk, a phone or a Stream Deck.
- **Virtual camera**: any screen as a webcam in Zoom, Teams or Google Meet, without NDI or OBS.
- **Several outputs**: projector, lower third for the livestream, stage display, and NDI
  for OBS or vMix. As in FreeShow, NDI sends the real output page: moving video, text
  animations and transitions exactly as on the screens (the lower third keyed to transparency).
- **Themes** with a gallery, brand colours, and import from EasyWorship and ProPresenter.
- **Phones**: a remote control for the media desk, and the words on the congregation's
  phones.
- **Recording and going live** on YouTube, Facebook or any RTMP address.
- **Sync** between church computers through a shared folder.
- **Printing** of song sheets, chord charts and the service order.
- **ProPresenter-style control**: screens with layers and looks, clear one layer at a time
  and clear groups, one transition for every screen, slides that advance by themselves,
  video trim and colour, screen masks, designed slides (text, shapes and pictures placed
  anywhere), Planning Center plans, and ProPresenter's API for Stream Deck and Companion.

## Installing

1. Open the repository's **Releases** page and download the latest installer:
   - `…-setup.exe`: the usual installer.
   - `…-setup-offline.exe`: for a computer without internet.
2. Run it. If Windows says "Windows protected your PC", choose **More info → Run anyway**.
   The installer is not code-signed yet.

You need:

- Windows 10 or 11 (64-bit).
- For Whisper scripture recognition, a processor from 2013 or later.
- For NDI, the free NDI Runtime (Settings → Screens and outputs → NDI). Any screen can be sent: set its
  Output monitor to NDI Stream; receivers see it under the screen's name.

Internet is only needed for downloads, Deepgram, streaming and updates.

## First steps

1. **Settings → Outputs**: choose the projector's monitor (or NDI Stream).
2. **Settings → Import**: bring in your songs and Bibles (EasyWorship, Bible Show,
   OpenLyrics, OpenSong, ProPresenter, ChordPro and others).
3. Build the service: drag songs, scriptures and media into the **Schedule**.
4. Click an item to see it in **Preview**, then press **F5** or double-click to go live.

## Keys

| Key | Action |
| --- | --- |
| F5 | Go live with what is in Preview |
| Space, Enter, → | Next slide |
| ← | Previous slide |
| Page Down / Page Up | Next / previous item |
| 1–9 | Jump to verse or section |
| Esc / L / C | Blank / Logo / Clear the words (press again to bring them back) |
| Ctrl+K | Search for any command |
| Ctrl+P | Print the service order |

Keys can be changed in **Settings → Keyboard**.

## Scripture recognition

Choose the engine in **Settings → Scripture recognition**. Open the **Transcript** panel
(beside Listen) to see the words, the microphone level and the verses detected.

| Engine | Internet | Notes |
| --- | --- | --- |
| Whisper | No (one download) | Recommended. Accurate, works offline. |
| Deepgram | Yes | Very accurate. Needs a Deepgram account (paid per minute); Whisper takes over if the internet drops. |
| Vosk | No (one download) | Light, less accurate. |
| Windows Speech | No | Built into Windows, least accurate. |

For the best results, feed the computer from the mixing desk through a USB audio
interface rather than a laptop microphone.

## Updates

The app checks for a new version once a day and offers **Install and restart**. It never
installs while something is live. You can also use **Settings → About → Check for updates**.

## Live tools (as ProPresenter)

Beside Blank / Logo / Clear: **Media** (hide backgrounds and video, keep the words),
**Props** (a logo, a LIVE badge, the sermon title, a clock, on screens or stream),
**Macros** (one button for several actions; Stream Deck: `/api/v1/macro/N`) and **Clear
all**. Songs have coloured groups, group buttons on Live and a drag-and-drop arrangement
editor; right-click a slide in Preview to make it run a macro when it goes live.

## Replay, sound, web pages and a second desk

- **Replay:** in the cameras row, the arrow beside *Replay* chooses which cameras to keep. One
  click shows the last seconds again, slowly, then goes back. Stream Deck: `/api/v1/replay`.
- **Tools → Sound:** the volume of the video, the music, microphones and capture cards.
- **Go on by itself:** right-click an item in the service order.
- **Titles → From Excel or Google Sheets…** fills a title's names; *Update the names* reads
  the sheet again.
- **A second person:** switch on Settings → Remote and buttons, then open the address ending in
  `/desk` in the browser of another computer on the same network, and enter the PIN.

## The lectionary

Ctrl+K → **Lectionary readings** shows any date's place in the Revised Common Lectionary
(e.g. "Advent 1 · Year B") and your church's readings for it, ready to add to the service.
The calendar is calculated (checked against an independent one for every day 2013–2035);
the readings are your church's own list, imported in Settings → Library → Lectionary from a
CSV saved from Excel: a first row with `date` (or `sunday` and `year`), optionally
`occasion`, then the readings in order. No readings are shipped with the app.

## Before the service

The dots beside Blank / Logo / Clear show every output at a glance (green live, blue
blank, amber held, red off or not answering). Click them for the Outputs panel and
**Check system**: screens, NDI, disk space, backup, Bibles, scripture recognition and
recording, each problem with a Fix button.

## When something goes wrong

Go to **Settings → About → Copy a diagnostic report**, and send it with a description of
what happened. The app keeps a log of errors; it records no song words or notes.

---

## For maintainers

**Releasing.** Upload to the main branch. GitHub builds and tests it (**Actions** → "Windows
installer"), and when everything is green it releases it by itself as the next version
(4.8 → 4.9 → 4.10). Church computers are then offered it. If anything is red, nothing is
released and they keep the version they have. Several uploads in a row make one release, of
the last one. An upload that changes only notes (`.md`, `docs`) releases nothing.

**A test build only.** Put `[no release]` in the commit message, and download the installers
from the run's page, under Artifacts.

**A version number of your own** (say `5.0`): Actions → **Windows installer** → **Run
workflow** → type it → Run, or push a tag such as `v5.0`. The next upload goes on from there.

**Update signing (one time).** Run `npx tauri signer generate -w worship-presenter.key`.
Then, in GitHub → Settings → Secrets and variables → Actions, add:

- Secret `TAURI_SIGNING_PRIVATE_KEY`: the key file's contents.
- Secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password.
- Variable `TAURI_UPDATER_PUBKEY`: the contents of the `.pub` file.

Keep the key and password safe: anyone with them could publish updates.

**Where updates come from.** Computers download updates without logging in to GitHub, so
the releases must be public. Either make this repository public, or keep it private and
publish to a separate public repository:

1. Create a public repository, e.g. `Worship-Presenter-Releases`, with a README so it has
   a `main` branch.
2. Create a fine-grained token with "Contents: read and write" on that repository only.
3. Here, under Settings → Secrets and variables → Actions, add the secret
   `RELEASES_TOKEN` (the token) and the variable `RELEASES_REPO`
   (e.g. `charleswesleybotchwey/Worship-Presenter-Releases`).

**Building locally** (Node 22, Rust, and LLVM/CMake for Whisper): `npm run setup`, then
`npm run dev`. Tests: `cargo test -p wp-core -p wp-remote -p wp-audio -p wp-render`, and
for the interface `npm --prefix ui test` (unit) and `npm --prefix ui run e2e` (operator
workflows in a browser; run `npm --prefix ui run build` first). Every push runs them all.
A GitHub Codespace has everything installed; `npm run preview` shows the interface in a
browser.

**More detail**: the design brief, the security audit and the performance audit are in `docs/`.

**Third-party parts**: softcam and Microsoft's DirectShow base classes for the virtual camera (MIT).
Noto Sans fonts (SIL Open Font License). Downloaded by the app when
first needed: FFmpeg (recording), the Whisper and Vosk speech models, and Bibles from
eBible.org.
