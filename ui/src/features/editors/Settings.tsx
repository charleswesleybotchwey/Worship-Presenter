import { isoDay } from "../../day";
import { redrawBrandPictures } from "../../theme/art";
import { Icon } from "../../Icon";
import { StageLayoutEditor } from "../../StageLayoutEditor";
import { askYes } from "../../ask";
import { lineName } from "../../titles/motion";
import { useTitles } from "../../titles/TitleView";
import { useCameraSetup } from "../../cameras/setup";
import { SweepPage } from "../../cameras/SweepSettings";
import { useSqueezes } from "../../live/CanvasPieces";
import { NdiTest } from "../../StreamMonitor";
import { useEffect, useState } from "react";
import { pickLectionaryFile, pickPath } from "../../api";
import { api, pickAnyFolder, type DataFolder, pickCsvSave, pickFolder, pickRecording, pickTextSave, type SpeechStatus, type NdiStatus, type RemoteStatus, type ServiceInterval, type UsageRow } from "../../api";
import { OutputOptions } from "./OutputOptions";
import { printUsage } from "../../print";
import { BRAND_DEFAULT, BRAND_NAMES, parseBrand, type Brand } from "../../theme/brand";
import { FontPicker } from "../../theme/FontPicker";
import { ACTION_NAMES, DEFAULT_KEYS, RESERVED, conflict, isSingleLetter, keyName, usePrefs, type Action } from "../../ui/prefs";
import type { OutputView } from "../../live/outputs";

// Settings: twelve pages in four groups; every page has the same shape: a title, one line
// on what it is for, then cards of labelled rows. A search box finds the page for a word.

type Cat = "outputs" | "projection" | "sweep" | "scripture" | "stage" | "keyboard" | "remote" | "speech" | "library" | "data" | "planning" | "appearance" | "about";
/** Older page names (menus, the command palette, Getting started) and where they now live. */
type OldCat = "brand" | "import" | "backups" | "profiles" | "sync" | "buttons" | "intervals";
const MOVED: Record<OldCat, Cat> = { brand: "appearance", import: "data", backups: "data", profiles: "data", sync: "data", buttons: "remote", intervals: "planning" };
const pageOf = (x: string | undefined): Cat | undefined => (x ? ((MOVED as Record<string, Cat>)[x] ?? (x as Cat)) : undefined);

type Page = { id: Cat; label: string; icon: string; about: string; words: string };
// grouped as an operator thinks of them; "words" are what people search for
const GROUPS: { name: string; cats: Page[] }[] = [
  {
    name: "Screens",
    cats: [
      { id: "outputs", label: "Screens and outputs", icon: "monitor", about: "Each screen: which monitor, what it shows, its theme, margins and NDI.", words: "projector tv display monitor ndi output screen margins wall led lower third obs vmix stream" },
      { id: "projection", label: "Slides and songs", icon: "slides", about: "How songs are cut into slides and how slides change.", words: "lines per slide chorus title slide fade restart advance font fallback low-spec" },
      { id: "sweep", label: "Logo sweep", icon: "sweep", about: "Your colours and logo cross the screens while the item or the camera changes behind them.", words: "stinger wipe transition logo colours sweep camera change" },
      { id: "scripture", label: "Scripture", icon: "book", about: "How readings appear: verse numbers, verses per slide and the reference.", words: "bible verse numbers reference abbreviate passage reading" },
      { id: "stage", label: "Stage display", icon: "stage", about: "What the pulpit and the band see on the stage screen.", words: "foldback confidence pulpit band clock timer stage" },
    ],
  },
  {
    name: "During the service",
    cats: [
      { id: "keyboard", label: "Keyboard", icon: "keyboard", about: "Keys that drive the screens from the Live pane.", words: "shortcuts keys hotkeys blank logo clear next previous" },
      { id: "remote", label: "Remote and buttons", icon: "phone", about: "Phones on the church network, Stream Deck, Companion and MIDI pads.", words: "phone tablet remote pin stream deck companion propresenter midi buttons" },
      { id: "speech", label: "Scripture recognition", icon: "mic", about: "Listens to the preacher and suggests the scriptures it hears.", words: "speech whisper deepgram vosk microphone listen transcript sermon" },
    ],
  },
  {
    name: "Library",
    cats: [
      { id: "library", label: "Songs and hymns", icon: "music", about: "The main hymnbook, Ghanaian letters, creeds and library repairs.", words: "hymnbook hymnal mhb ncan ghanaian letters twi fante ga creeds prayers repair search rebuild" },
      { id: "data", label: "Import, backups and sync", icon: "backup", about: "Where everything is kept. Bring songs in, keep backups, share the library and switch profiles.", words: "import easyworship propresenter openlyrics backup restore profile sync onedrive google drive shared folder data folder where database files location send copy library" },
      { id: "planning", label: "Planning and reports", icon: "calendar", about: "Planning Center, your lectionary, service times and the song usage report.", words: "planning center pco lectionary methodist diary ccli usage report service times intervals" },
    ],
  },
  {
    name: "This app",
    cats: [
      { id: "appearance", label: "Appearance and brand", icon: "palette", about: "This window's colours, and your church's colours and fonts for themes.", words: "dark light theme brand colours fonts pane sizes low-spec interface" },
      { id: "about", label: "About and updates", icon: "info", about: "Version, updates and help when something goes wrong.", words: "version update logs diagnostic report crash folder" },
    ],
  },
];
const PAGES = GROUPS.flatMap((g) => g.cats);

/** A card on a settings page: a title, an optional line under it, then its rows. */
function Card({ title, note, children, wide }: { title?: string; note?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  return (
    <section className={`wp-scard ${wide ? "wp-scard--wide" : ""}`}>
      {title && <h3 className="wp-scard__title">{title}</h3>}
      {note && <p className="wp-scard__note">{note}</p>}
      {children}
    </section>
  );
}

function Row({ name, hint, children }: { name: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="wp-setting wp-setting--two">
      <div>
        <div className="wp-setting__name">{name}</div>
        {hint && <div className="wp-setting__hint">{hint}</div>}
      </div>
      <div className="wp-row-inline">{children}</div>
    </div>
  );
}

export function Settings({
  uiTheme,
  setUiTheme,
  views,
  mainLive,
  initial,
  onOpen,
  onResetPanes,
  onEditCanvas,
}: {
  /** Opens a screen's canvas (its views) in the canvas editor. */
  onEditCanvas?: (role: string) => void;
  uiTheme: "dark" | "light" | "system";
  setUiTheme: (t: "dark" | "light" | "system") => void;
  views: (role: string) => OutputView;
  mainLive: boolean;
  onOpenOutputs?: () => void;
  /** Open at this page (the Help menu's About and Keyboard shortcuts). */
  initial?: string;
  /** Opens the import, backup or profile windows. */
  onOpen?: (what: "import" | "backups" | "profiles") => void;
  /** Puts the service window's panes back to their first sizes. */
  onResetPanes?: () => void;
}) {
  const [cat, setCat] = useState<Cat>(() => pageOf(initial) ?? "outputs");
  useEffect(() => {
    const p = pageOf(initial);
    if (p) setCat(p);
  }, [initial]);
  const [find, setFind] = useState("");
  const q = find.trim().toLowerCase();
  const found = q ? PAGES.filter((p) => `${p.label} ${p.about} ${p.words}`.toLowerCase().includes(q)) : null;
  const page = PAGES.find((p) => p.id === cat) ?? PAGES[0];
  const [prefs, setPrefs] = usePrefs();
  const [core, setCore] = useState<Record<string, string>>({});
  const [capturing, setCapturing] = useState<Action | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [folder, setFolder] = useState("");

  useEffect(() => {
    api.getSettings().then(setCore).catch(() => {});
    api.backupsFolder().then((f) => setFolder(f.replace(/[\\/]backups$/, ""))).catch(() => {});
  }, []);

  const setCoreKey = async (key: string, value: string) => {
    try {
      await api.setSetting(key, value);
      setCore((c) => ({ ...c, [key]: value }));
      if (key === "lines_per_slide") await api.setLayout(Number(value)).catch(() => {});
      setMsg(null);
    } catch (e) {
      setMsg({ text: String(e), bad: true });
    }
  };

  // key capture for rebinding: one keydown, checked for conflicts before saving
  useEffect(() => {
    if (!capturing) return;
    const f = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape" && capturing !== "blank") return setCapturing(null);
      if (e.ctrlKey || e.altKey || e.metaKey) return setMsg({ text: "Use a key without Ctrl or Alt; those are kept for commands.", bad: true });
      if (RESERVED.includes(e.key)) return setMsg({ text: `${keyName(e.key)} is kept by Worship Presenter (Go live, regions, sections).`, bad: true });
      const other = conflict(prefs, e.key, capturing);
      if (other) return setMsg({ text: `${keyName(e.key)} is already used for ${ACTION_NAMES[other]}. Remove it there first.`, bad: true });
      setPrefs({ ...prefs, keys: { ...prefs.keys, [capturing]: [...prefs.keys[capturing], e.key] } });
      setMsg({ text: `${ACTION_NAMES[capturing]}: added ${keyName(e.key)}.` });
      setCapturing(null);
    };
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, [capturing, prefs, setPrefs]);


  return (
    <div className="wp-page wp-settings">
      <nav className="wp-settings__nav" aria-label="Settings">
        <h1 className="wp-editor-title">Settings</h1>
        <input
          className="wp-input wp-settings__find"
          type="search"
          placeholder="Find a setting…"
          aria-label="Find a setting"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && found?.[0]) (setCat(found[0].id), setFind(""));
            if (e.key === "Escape") (e.stopPropagation(), setFind(""));
          }}
        />
        {found ? (
          <div className="wp-settings__group">
            <div className="wp-settings__groupname">{found.length ? "Found" : "Nothing found"}</div>
            {found.map((c) => (
              <button key={c.id} className={`wp-settings__cat ${cat === c.id ? "is-selected" : ""}`} aria-current={cat === c.id} onClick={() => (setCat(c.id), setFind(""))}>
                <span className="wp-settings__icon" aria-hidden="true"><Icon name={c.icon} /></span>
                {c.label}
              </button>
            ))}
          </div>
        ) : (
          GROUPS.map((g) => (
            <div key={g.name} className="wp-settings__group">
              <div className="wp-settings__groupname">{g.name}</div>
              {g.cats.map((c) => (
                <button key={c.id} className={`wp-settings__cat ${cat === c.id ? "is-selected" : ""}`} aria-current={cat === c.id} onClick={() => setCat(c.id)}>
                  <span className="wp-settings__icon" aria-hidden="true"><Icon name={c.icon} /></span>
                  {c.label}
                </button>
              ))}
            </div>
          ))
        )}
      </nav>
      <main className="wp-settings__main">
        <div className={`wp-settings__col ${cat === "outputs" || cat === "stage" ? "wp-settings__col--wide" : ""}`}>
          <header className="wp-settings__head">
            <h2>{page.label}</h2>
            <p>{page.about}</p>
          </header>
          {msg && <p className={`wp-banner ${msg.bad ? "wp-banner--bad" : ""}`}>{msg.text}</p>}

          {cat === "appearance" && (
            <>
              <Card title="This window">
              <Row name="Pane sizes" hint="Puts Schedule, Preview, Live and the library back to their first sizes">
                <button className="wp-btn" onClick={() => onResetPanes?.()}>
                  Reset pane sizes
                </button>
              </Row>
              <Row name="Theme" hint="Colours of this window only. The screens follow their own themes.">
                <div className="wp-tabs" role="radiogroup" aria-label="Theme">
                  {(["dark", "light", "system"] as const).map((t) => (
                    <button key={t} role="radio" aria-checked={uiTheme === t} aria-selected={uiTheme === t} onClick={() => setUiTheme(t)}>
                      {t === "dark" ? "Dark" : t === "light" ? "Light" : "Follow Windows"}
                    </button>
                  ))}
                </div>
              </Row>
              <Row name="Low-spec interface" hint="Cuts hover and menu animations in this window. For older laptops.">
                <input type="checkbox" checked={prefs.lowSpecUi} onChange={(e) => setPrefs({ ...prefs, lowSpecUi: e.target.checked })} aria-label="Low-spec interface" />
              </Row>
              </Card>
              <BrandKit />
            </>
          )}

          {cat === "sweep" && (
            <>
              <Card title="How it looks">
                <SweepPage />
              </Card>
              <Card title="How to use it" note="Press Shift+F5, or the striped button beside Send, to put what is in Preview on the screens behind the sweep. Right-click that button to come back here. The cameras use the same sweep." >
                {null}
              </Card>
            </>
          )}

          {cat === "keyboard" && (
            <>
              <Card title="Live pane keys" note="These keys change the screens only when the Live pane is focused (it is focused after an item is sent). Typing anywhere else never changes the screens.">
              <Row name="Single-letter shortcuts" hint="L for logo and C for clear. Turn off if letters are pressed by accident.">
                <input type="checkbox" checked={prefs.singleLetter} onChange={(e) => setPrefs({ ...prefs, singleLetter: e.target.checked })} aria-label="Single-letter shortcuts" />
              </Row>
              {(Object.keys(ACTION_NAMES) as Action[]).map((a) => (
                <Row key={a} name={ACTION_NAMES[a]}>
                  {prefs.keys[a].map((k) => (
                    <span key={k} className={`wp-key ${!prefs.singleLetter && isSingleLetter(k) ? "is-off" : ""}`}>
                      {keyName(k)}
                      <button className="wp-key__x" aria-label={`Remove ${keyName(k)}`} onClick={() => setPrefs({ ...prefs, keys: { ...prefs.keys, [a]: prefs.keys[a].filter((x) => x !== k) } })}>
                        <Icon name="close" />
                      </button>
                    </span>
                  ))}
                  <button className="wp-btn wp-btn--quiet" onClick={() => (setMsg({ text: `Press a key for ${ACTION_NAMES[a]}.` }), setCapturing(a))}>
                    {capturing === a ? "Press a key…" : "Add key"}
                  </button>
                </Row>
              ))}
              <div className="wp-actions wp-actions--bare">
                <button className="wp-btn wp-btn--quiet" onClick={() => (setPrefs({ ...prefs, keys: DEFAULT_KEYS }), setMsg({ text: "Keys reset." }))}>
                  Reset keys
                </button>
              </div>
              </Card>
              <Card title="Keys that always work">
              <p className="wp-note">Always: F5 sends Preview to Live (not while typing), Ctrl+K commands, Ctrl+F song search, Ctrl+G quick scripture, F6 next region, 1–9 sections on the Live pane, Ctrl+Z back to the previous live item.</p>
              <p className="wp-note">
                In the lists (songs, media, themes, scripture results; click a list first): Ctrl+A select all, Delete delete the selection (it asks first; a backup is made for songs), ↑ ↓ move, Shift+↑ ↓ select several, Home and End the first and last, Enter
                to Preview (themes: edit), Ctrl+Enter add to the schedule. In the schedule: Delete removes the item, Alt+↑ ↓ moves it. Esc always blanks the screens.
              </p>
              </Card>
            </>
          )}

          {cat === "projection" && (
            <>
              <Card title="Songs">
              <Row name="Lines per slide" hint="Default for songs; each song or the Live pane can change it.">
                <select className="wp-input" value={core.lines_per_slide ?? "2"} onChange={(e) => void setCoreKey("lines_per_slide", e.target.value)}>
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </Row>
              <Row name="Chorus after every verse" hint="For songs without a play order of their own: the chorus is sung after each verse (and after a bridge). A song's own order always wins.">
                <input type="checkbox" checked={core.song_chorus_after_verse === "true"} onChange={(e) => void setCoreKey("song_chorus_after_verse", String(e.target.checked))} aria-label="Chorus after every verse" />
              </Row>
              <Row name="Title slide first" hint="Every song starts with a slide showing its hymn number and title, and the author.">
                <input type="checkbox" checked={core.song_title_slide === "true"} onChange={(e) => void setCoreKey("song_title_slide", String(e.target.checked))} aria-label="Title slide first" />
              </Row>
              </Card>
              <Card title="Changing slides">
              <Row name="Advance the schedule after sending an item" hint="When an item from the schedule goes live, the next item comes into Preview, ready to be sent next.">
                <input type="checkbox" checked={core.advance_after_go_live === "true"} onChange={(e) => void setCoreKey("advance_after_go_live", String(e.target.checked))} />
              </Row>
              <Row name="Fade between videos and pictures" hint="As ProPresenter: the outgoing video keeps playing while it fades into the next (0: a cut)">
                <select className="wp-input" value={core.media_fade_ms ?? "700"} onChange={(e) => void setCoreKey("media_fade_ms", e.target.value)} aria-label="Fade between videos">
                  {[
                    ["0", "No fade (cut)"],
                    ["300", "Quick (0.3 s)"],
                    ["700", "Smooth (0.7 s)"],
                    ["1200", "Slow (1.2 s)"],
                    ["2000", "Very slow (2 s)"],
                  ].map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </Row>
              <Row name="Low-spec projection" hint="Slides change with a cut instead of animations. Use on weak computers or when video stutters.">
                <input type="checkbox" checked={core.low_spec_mode === "true"} onChange={(e) => void setCoreKey("low_spec_mode", String(e.target.checked))} />
              </Row>
              </Card>
              <Card title="Letters and restarts">
              <Row name="Font fallback list" hint="Fonts tried, in order, for any letter a theme's font does not have. Keep Noto Sans in the list: it has ɛ, ɔ, ŋ and the tone marks.">
                <input
                  className="wp-input wp-input--wide"
                  defaultValue={core.font_fallback ?? "Noto Sans, Segoe UI"}
                  onBlur={(e) => void setCoreKey("font_fallback", e.target.value)}
                  aria-label="Font fallback list, separated by commas"
                />
              </Row>
              <Row name="Show the last slide after a restart" hint="Off: after a power cut the slide returns to Preview and the screens stay as they are until you resume.">
                <input type="checkbox" checked={core.project_on_restart === "true"} onChange={(e) => void setCoreKey("project_on_restart", String(e.target.checked))} />
              </Row>
              </Card>
            </>
          )}

          {cat === "outputs" && (
            <>
              <Card wide>
                <OutputOptions views={views} mainLive={mainLive} onEditCanvas={onEditCanvas} />
              </Card>
              <NdiPanel />
            </>
          )}


          {cat === "speech" && <SpeechPanel core={core} setCoreKey={setCoreKey} />}

          {cat === "remote" && (
            <>
              <RemotePanel />
              <ButtonsPanel />
            </>
          )}

          {cat === "stage" && <StageLayoutEditor />}
          {cat === "scripture" && (
            <section>
              <p className="wp-scard__note">These apply the next time a reading goes to Preview or Live.</p>
              <Row name="Verse numbers" hint="Before each verse's words">
                <select className="wp-input" value={core.scripture_verse_numbers ?? ""} onChange={(e) => void setCoreKey("scripture_verse_numbers", e.target.value)} aria-label="Verse numbers">
                  <option value="">Hide</option>
                  <option value="on">Show (16 For God…)</option>
                  <option value="super">Show small and raised (¹⁶ For God…)</option>
                </select>
              </Row>
              <Row name="Verses per slide" hint="One verse per slide, or short verses flowing together">
                <select className="wp-input" value={core.scripture_verses_per_slide || "1"} onChange={(e) => void setCoreKey("scripture_verses_per_slide", e.target.value)} aria-label="Verses per slide">
                  {["1", "2", "3", "4"].map((n) => (
                    <option key={n} value={n}>
                      {n === "1" ? "One verse per slide" : `Up to ${n} verses per slide`}
                    </option>
                  ))}
                </select>
              </Row>
              <Row name="Reference location" hint="Where the reference layer of the theme shows">
                <select className="wp-input" value={core.scripture_ref_where ?? ""} onChange={(e) => void setCoreKey("scripture_ref_where", e.target.value)} aria-label="Reference location">
                  <option value="">Every slide</option>
                  <option value="first">First slide only</option>
                  <option value="last">Last slide only</option>
                  <option value="none">Never</option>
                </select>
              </Row>
              <Row name="Reference shows" hint="The whole reading, or the verses on that slide">
                <select className="wp-input" value={core.scripture_ref_scope ?? ""} onChange={(e) => void setCoreKey("scripture_ref_scope", e.target.value)} aria-label="Reference shows">
                  <option value="">The whole passage (John 3:16-18)</option>
                  <option value="verse">This slide's verses (John 3:17)</option>
                </select>
              </Row>
              <Row name="Abbreviate book names" hint="Jn 3:16 instead of John 3:16">
                <input type="checkbox" checked={core.scripture_abbrev === "true"} onChange={(e) => void setCoreKey("scripture_abbrev", e.target.checked ? "true" : "false")} aria-label="Abbreviate book names" />
              </Row>
              <Row name="Show reference only" hint="Hide the scripture text (e.g. a lower third naming the reading)">
                <input type="checkbox" checked={core.scripture_ref_only === "true"} onChange={(e) => void setCoreKey("scripture_ref_only", e.target.checked ? "true" : "false")} aria-label="Show reference only" />
              </Row>
            </section>
          )}
          {cat === "data" && (
            <>
            <DataFolderPanel />
            <section>
              <h2>Import</h2>
              <p className="wp-note">Bring songs, Bibles and presentations into this profile. A backup is made first, and nothing is added until you have checked the list.</p>
              <Row name="Songs and Bibles" hint="EasyWorship (songs and .ewb Bibles), Bible Show, OpenLyrics, OpenSong, ProPresenter, SongSelect, ChordPro, plain text">
                <button className="wp-btn" onClick={() => onOpen?.("import")}>
                  Import songs or Bibles…
                </button>
              </Row>
              <Row name="Presentations" hint="PowerPoint or PDF: Library → Presentations → right-click → Import">
                <span className="wp-note wp-note--inline">In the library</span>
              </Row>
              <Row name="Themes" hint="Worship Presenter, EasyWorship (.ewtx) or ProPresenter (.proTheme): Library → Themes → right-click → Import a theme">
                <span className="wp-note wp-note--inline">In the library</span>
              </Row>
            </section>
            <section>
              <h2>Backups</h2>
              <p className="wp-note">A backup is made every day you use Worship Presenter and before every import, restore or deletion. Restoring makes a backup of the current state first, so it can be undone.</p>
              <Row name="Backups" hint="See, make, restore and export backups">
                <button className="wp-btn" onClick={() => onOpen?.("backups")}>
                  Open backups…
                </button>
              </Row>
            </section>
            <SyncPanel />
            <section>
              <h2>Profiles</h2>
              <p className="wp-note">Each profile has its own songs, Bibles, media, themes and settings (for example a main church and a youth service).</p>
              <Row name="Profiles" hint="Switch, add, rename or delete profiles">
                <button className="wp-btn" onClick={() => onOpen?.("profiles")}>
                  Open profiles…
                </button>
              </Row>
            </section>
            </>
          )}
          {cat === "library" && (
            <>
              <Card title="Typing and the hymnbook">
              <Row name="Main hymnbook" hint="A number typed alone in the quick box (“555”) opens this hymnbook's song. Other hymnbooks: “NCAN 12”.">
                <HymnalPick value={core.quick_hymnal ?? ""} onChange={(v) => void setCoreKey("quick_hymnal", v)} />
              </Row>
              <Row name="Ghanaian letters" hint="In any text box (songs, announcements, messages, searches). Searches find them typed plainly too: “nyame” finds “Nyamɛ”.">
                <div className="wp-note gh-keys">
                  <span><kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>E</kbd> ɛ · <kbd>O</kbd> ɔ · <kbd>N</kbd> ŋ · <kbd>G</kbd> ɣ · <kbd>Z</kbd> ʒ (add <kbd>Shift</kbd> for Ɛ Ɔ Ŋ)</span>
                  <span>After a letter: <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>&#39;</kbd> high tone é · <kbd>`</kbd> low tone è · <kbd>Shift</kbd>+<kbd>`</kbd> nasal ẽ. <kbd>AltGr</kbd> works as <kbd>Ctrl</kbd>+<kbd>Alt</kbd>.</span>
                </div>
              </Row>
              </Card>
              <Card title="Ready-made items">
              <Row name="Creeds and prayers" hint="The Apostles' and Nicene Creeds, the Lord's Prayer, the Gloria, the Doxology and Psalm 24 as a responsive reading (traditional English, out of copyright), in a “Creeds and prayers” collection. Add your church's Fante, Twi or Ga wording as a second language in the song editor.">
                <button
                  className="wp-btn"
                  onClick={async () => {
                    try {
                      const [added, there] = await api.liturgyAdd();
                      setMsg({ text: added ? `${added} creeds and prayers added to “Creeds and prayers”.` : `All ${there} are already in the library.` });
                    } catch (e) {
                      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
                    }
                  }}
                >
                  Add to the library
                </button>
              </Row>
              </Card>
              <Card title="Repairs" note="Rarely needed. A backup is made before anything is changed.">
              <Row name="Repair two-language songs" hint="Songs from EasyWorship with English and Fante (e.g. “MHB 1, ENG&FANTE”) that came in as one language. Choose the EasyWorship folder holding Songs.db and SongWords.db; those songs are rebuilt with both languages. A backup is made first.">
                <button
                  className="wp-btn"
                  onClick={async () => {
                    const path = await pickPath("ew-songs");
                    if (!path) return;
                    try {
                      const r = await api.songsRepairBilingual(path);
                      setMsg({ text: r.repaired ? `${r.repaired.toLocaleString()} songs now have both languages (of ${r.bilingual.toLocaleString()} two-language songs in EasyWorship).` : `Nothing to repair: ${r.bilingual.toLocaleString()} two-language songs found, all already in two languages${r.not_found ? ` or not in the library (${r.not_found})` : ""}.` });
                    } catch (e) {
                      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
                    }
                  }}
                >
                  Repair…
                </button>
              </Row>
              <Row name="Rebuild search keys" hint="If a song you know is there does not come up when searching, this rewrites every song's search entry. Takes a few seconds.">
                <button className="wp-btn" onClick={async () => { try { const n = await api.rebuildSearch(); setMsg({ text: `Search keys rebuilt for ${n.toLocaleString()} songs.` }); } catch (e) { setMsg({ text: String(e), bad: true }); } }}>
                  Rebuild
                </button>
              </Row>
              <Row name="Reset songs to the theme in use" hint="Removes look and lines-per-slide settings saved on individual songs, so every song follows the theme in use.">
                <button className="wp-btn" onClick={async () => { if (!await askYes("Reset every song to the theme in use?")) return; try { const n = await api.resetSongLooks(); setMsg({ text: n ? `${n} songs reset.` : "Every song already follows the theme in use." }); } catch (e) { setMsg({ text: String(e), bad: true }); } }}>
                  Reset
                </button>
              </Row>
              </Card>
            </>
          )}

          {cat === "planning" && (
            <>
              <Card title="Bringing services in">
              <Row name="Planning Center" hint="To bring service plans in (Ctrl+K → Planning Center). Make a Personal Access Token at api.planningcenteronline.com (Personal Access Tokens) and paste both parts here. They stay on this computer.">
                <PcoKeys />
              </Row>
              <Row name="Lectionary" hint="Your church's readings (e.g. from the Methodist Church Ghana Diary), saved from Excel as CSV. First row: “date” (or “sunday” and “year”), optionally “occasion”, then the readings in order. Ctrl+K → Lectionary readings then adds them to a service.">
                <button
                  className="wp-btn"
                  onClick={async () => {
                    const path = await pickLectionaryFile();
                    if (!path) return;
                    try {
                      const r = await api.lectionaryImport(path);
                      setMsg({ text: `Lectionary imported: ${r.by_date + r.by_sunday} days${r.skipped ? ` (${r.skipped} rows without a date or Sunday left out)` : ""}.` });
                    } catch (e) {
                      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
                    }
                  }}
                >
                  Import…
                </button>
              </Row>
              </Card>
              <IntervalsPanel />
            </>
          )}

          {cat === "about" && (
            <>
              <div className="wp-brand">
                <img className="wp-brand__dark" src="/brand/wordmark-dark.png" alt="Worship Presenter" />
                <img className="wp-brand__light" src="/brand/wordmark-light.png" alt="Worship Presenter" />
              </div>
              <Card title="Updates">
              <Row name="New versions" hint="New versions come from the church's GitHub releases; only installers signed with the church's key are accepted.">
                <button
                  className="wp-btn"
                  onClick={async () => {
                    try {
                      const u = await api.updateCheck();
                      if (!u) return setMsg({ text: "Worship Presenter is up to date." });
                      if (await askYes(`Worship Presenter ${u.version} is available.${u.notes ? "\n\n" + u.notes : ""}\n\nInstall it and restart now?`)) await api.updateInstall();
                    } catch (e) {
                      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
                    }
                  }}
                >
                  Check for updates
                </button>
              </Row>
              </Card>
              <Card title="Help">
              <Row name="When something goes wrong" hint="The app keeps a log of crashes and errors (no song words or notes). Send the report with a description of what happened.">
                <button className="wp-btn" onClick={() => void api.openLogs().catch((e) => setMsg({ text: String(e), bad: true }))}>
                  Open the logs folder
                </button>
                <button
                  className="wp-btn"
                  onClick={async () => {
                    const r = await api.diagnosticReport();
                    try {
                      await navigator.clipboard.writeText(r);
                      setMsg({ text: "The report is copied: paste it into your message." });
                    } catch {
                      setMsg({ text: r });
                    }
                  }}
                >
                  Copy a diagnostic report
                </button>
              </Row>
              </Card>
              <Card title="This copy">
              <Row name="Worship Presenter" hint="Version 0.1.0">
                <span />
              </Row>
              {folder && (
                <Row name="This profile's folder" hint={folder}>
                  <span />
                </Row>
              )}
              </Card>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

/** Where everything is, to open, move or send. */
function DataFolderPanel() {
  const [at, setAt] = useState<DataFolder | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void api.dataFolder(true).then(setAt).catch(() => {}), []);
  const fail = (e: unknown) => setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
  const move = async () => {
    setMsg(null);
    const chosen = await pickAnyFolder("Choose where Worship Presenter keeps everything");
    if (!chosen) return;
    try {
      const to = await api.dataFolderCheck(chosen);
      const cloud = to.synced ? "\n\nThis folder is copied by a cloud service (OneDrive, Google Drive…). It can damage a library that is in use. A folder outside it is safer." : "";
      const ok = to.has_library
        ? await askYes(`There is a Worship Presenter library in ${to.folder} already. Use that one? The library you have now stays where it is.${cloud}\n\nThe app starts again.`, { yes: "Use that library" })
        : await askYes(`Copy everything to ${to.folder} and keep it there from now on?${cloud}\n\nThe app starts again when it is done. The old folder stays as a spare until you delete it.`, { yes: "Copy and use it" });
      if (!ok) return;
      setBusy(true);
      await api.dataFolderUse(to.folder, !to.has_library);
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };
  return (
    <section>
      <h2>Where everything is kept</h2>
      <p className="wp-note">Songs, Bibles, service orders, themes, titles, media, settings and backups are all in one folder. Keys and PINs in it are locked to this computer.</p>
      <Row name="Data folder" hint={at ? at.folder : "Looking…"}>
        <button className="wp-btn" onClick={() => void api.dataFolderOpen().catch(fail)}>
          Open the folder
        </button>
        <button className="wp-btn wp-btn--quiet" disabled={busy} onClick={() => void move()}>
          {busy ? "Copying…" : "Keep it somewhere else…"}
        </button>
      </Row>
      <Row name="Send your library to someone" hint={`Close the app, then copy this profile's folder${at?.bytes ? ` (${sizeText(at.bytes)})` : ""} to a USB stick or zip it. They add it under Profiles, “Add a library someone sent”.`}>
        <button className="wp-btn" onClick={() => void api.dataFolderOpen(true).catch(fail)}>
          Show this profile's folder
        </button>
      </Row>
      {msg && <p className={msg.bad ? "form-error" : "wp-note"}>{msg.text}</p>}
    </section>
  );
}
const sizeText = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

/** Is NDI on this computer, and does it work. What is sent is chosen on each screen. */
function NdiPanel() {
  const [st, setSt] = useState<NdiStatus | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => {
    api.ndiStatus().then(setSt).catch(() => {});
  }, []);
  return (
    <section className="ndi">
      <h2>NDI</h2>
      <p className="wp-note">
        To send a screen over NDI, choose the screen above (or add one) and set its Output monitor to NDI Stream. A Lower third screen goes out see-through; a Full screen goes out like the projector.
      </p>
      {st && !st.runtime && (
        <Row name="NDI Runtime" hint="Not found on this computer. It is free from NDI: install it, then restart Worship Presenter.">
          <button
            className="wp-btn"
            onClick={() =>
              api
                .openNdiRuntimePage()
                .then(() => setMsg({ text: "The NDI download page is open in your browser." }))
                .catch((e) => setMsg({ text: String(e instanceof Error ? e.message : e), bad: true }))
            }
          >
            Get the NDI Runtime
          </button>
        </Row>
      )}
      <div className="wp-setting ndi-test">
        <div className="wp-setting__name">Test NDI</div>
        <div className="wp-setting__hint">Sends a test picture, finds it on the network and receives it back, then says what works. To see what is being sent: Tools, Stream monitor.</div>
        <NdiTest />
      </div>
      {msg && <p className={`wp-banner ${msg.bad ? "wp-banner--bad" : ""}`}>{msg.text}</p>}
      <p className="wp-note">NDI® is a registered trademark of Vizrt NDI AB.</p>
    </section>
  );
}

const ROLE_LABEL = { operator: "Controls the screens", stage: "Stage display", viewer: "Watch only" } as const;
const ago = (s: number) => (s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`);

function RemotePanel() {
  const [st, setSt] = useState<RemoteStatus | null>(null);
  const [everywhere, setEverywhere] = useState(false);
  const [port, setPort] = useState(7300);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => {
    const load = () => api.remoteStatus().then(setSt).catch(() => {});
    load();
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, []);
  const go = async (f: () => Promise<unknown>, ok?: string) => {
    try {
      await f();
      setMsg(ok ? { text: ok } : null);
      setSt(await api.remoteStatus());
    } catch (e) {
      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
    }
  };
  return (
    <section>
      <h2>Phone remote</h2>
      <p className="wp-note">
        Phones and tablets on the church Wi-Fi can drive the screens, or show the stage display, after entering a PIN. Start it once: after that it starts with the app, with the same PIN, until you stop it. Phones that joined stay joined when the app restarts (up to six hours). Every press from a phone goes through the same checks as the desk, and is logged.
      </p>
      {st?.waiting && (
        <div className="wp-banner wp-banner--warn" role="status">
          <span>The remote is on and will start by itself. Waiting: {st.waiting}</span>
          <button className="wp-btn" onClick={() => go(() => api.remoteStop(), "The remote is off.")}>
            Turn it off
          </button>
        </div>
      )}
      {!st?.running ? (
        <>
          <Row name="Listen on" hint={st?.lan_ip ? `This computer's address on the network: ${st.lan_ip}` : "This computer does not seem to be on a network."}>
            <select className="wp-input" value={everywhere ? "all" : "lan"} onChange={(e) => setEverywhere(e.target.value === "all")}>
              <option value="lan">The church network only</option>
              <option value="all">Every network on this computer</option>
            </select>
          </Row>
          <Row name="Port" hint="Change only if another program already uses it.">
            <input className="wp-input wp-input--short" type="number" value={port} min={1024} max={65535} onChange={(e) => setPort(Number(e.target.value))} />
          </Row>
          <div className="wp-actions wp-actions--bare">
            <button className="wp-btn" onClick={() => go(() => api.remoteStart(everywhere, port), "The remote is on. Phones join with the PIN or the QR code.")}>
              Start the remote
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="follow-box">
            <label className="wp-check">
              <input type="checkbox" checked={!!st.follow} onChange={(e) => go(() => api.remoteFollow(e.target.checked), e.target.checked ? "Following along is open: phones on the church Wi-Fi can scan the code." : "Following along is closed.")} />{" "}
              <strong>Follow along on phones</strong>: the congregation sees the words on the screens on their own phones (English, Fante or both, large print). Read-only; no PIN.
            </label>
            {st.follow && st.follow_qr_svg && (
              <div className="remote-join">
                <div className="remote-qr" aria-label={`QR code for ${st.follow_url}`} dangerouslySetInnerHTML={{ __html: st.follow_qr_svg }} />
                <div>
                  <div className="wp-setting__hint">Scan, or open: {st.follow_url}</div>
                  <div className="wp-setting__hint">Phones must be on the same Wi-Fi as this computer.</div>
                  <button className="wp-btn" onClick={() => go(() => followSlide(st.follow_url!, st.follow_qr_svg!), "A slide with the code is in Presentations: put it up before the service.")}>
                    Make a slide with this code
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="remote-join">
            {st.qr_svg && <div className="remote-qr" aria-label={`QR code for ${st.url}`} dangerouslySetInnerHTML={{ __html: st.qr_svg }} />}
            <div>
              <div className="wp-setting__hint">PIN</div>
              <div className="remote-pin wp-num">{st.pin}</div>
              <div className="wp-setting__hint">Phones: {st.url}</div>
              <div className="wp-setting__hint">Stage tablet: {st.stage_url}</div>
              <div className="wp-setting__hint" title="Open it in the browser of another computer on this network: titles and cameras, songs and the Bible, or everything">Second person's computer: {st.desk_url}</div>
              <div className="wp-actions wp-actions--bare">
                <button className="wp-btn wp-btn--quiet" onClick={() => go(() => api.remoteNewPin(), "New PIN. Phones already joined stay joined.")}>
                  New PIN
                </button>
                <button className="wp-btn wp-btn--quiet" onClick={() => go(() => api.remoteStop(), "The remote is off and every phone was signed out.")}>
                  Stop the remote
                </button>
              </div>
            </div>
          </div>
          <h2>Joined ({st.sessions.length})</h2>
          {st.sessions.map((x) => (
            <Row key={x.id} name={x.device} hint={`${ROLE_LABEL[x.role]} · ${x.ip} · joined ${ago(x.joined_secs_ago)}, last seen ${ago(x.idle_secs)}`}>
              <button className="wp-btn wp-btn--quiet" onClick={() => go(() => api.remoteRevoke(x.id), `${x.device} was signed out.`)}>
                Sign out
              </button>
            </Row>
          ))}
          {st.sessions.length > 0 && (
            <div className="wp-actions wp-actions--bare">
              <button className="wp-btn" onClick={() => go(() => api.remoteEndAll(), "Every phone was signed out. They join again with the PIN.")}>
                End of service: sign everyone out
              </button>
            </div>
          )}
          <h2>Recent presses</h2>
          <ul className="remote-log">
            {st.log.map((l, i) => (
              <li key={i} className={l.ok ? "" : "is-bad"}>
                <span className="wp-num">{new Date(l.at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span> {l.device}: {l.action}
              </li>
            ))}
            {!st.log.length && <li className="wp-note">Nothing yet.</li>}
          </ul>
        </>
      )}
      {msg && <p className={`wp-banner ${msg.bad ? "wp-banner--bad" : ""}`}>{msg.text}</p>}
    </section>
  );
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function IntervalsPanel() {
  const [list, setList] = useState<ServiceInterval[]>([]);
  const [now, setNow] = useState<string | null>(null);
  const [draft, setDraft] = useState<ServiceInterval>({ id: null, name: "First service", weekday: 0, start: "07:00", end: "09:30" });
  const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 30 * 864e5)));
  const [to, setTo] = useState(() => isoDay());
  const [rows, setRows] = useState<UsageRow[] | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const load = () => {
    api.serviceIntervals().then(setList).catch(() => {});
    api.currentServiceInterval().then(setNow).catch(() => {});
  };
  useEffect(load, []);
  const go = async (f: () => Promise<unknown>, ok?: string) => {
    try {
      await f();
      setMsg(ok ? { text: ok } : null);
      load();
    } catch (e) {
      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
    }
  };
  return (
    <section>
      <h2>Service intervals</h2>
      <p className="wp-note">Your service times. Every song that goes live is recorded with the service it was in, for your CCLI report. {now ? `Now: ${now}.` : "No service is on right now."}</p>
      {list.map((i) => (
        <Row key={i.id} name={i.name} hint={`${i.weekday < 0 ? "Every day" : DAYS[i.weekday]}, ${i.start} to ${i.end}`}>
          <button className="wp-btn wp-btn--quiet" onClick={() => setDraft(i)}>
            Edit
          </button>
          <button className="wp-btn wp-btn--quiet" onClick={() => i.id != null && go(() => api.deleteServiceInterval(i.id!), "Removed.")}>
            Remove
          </button>
        </Row>
      ))}
      <div className="interval-form">
        <input className="wp-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-label="Service name" />
        <select className="wp-input" value={draft.weekday} onChange={(e) => setDraft({ ...draft, weekday: Number(e.target.value) })} aria-label="Day">
          <option value={-1}>Every day</option>
          {DAYS.map((d, i) => (
            <option key={d} value={i}>
              {d}
            </option>
          ))}
        </select>
        <input className="wp-input wp-input--short" type="time" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} aria-label="Starts" />
        <span>to</span>
        <input className="wp-input wp-input--short" type="time" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} aria-label="Ends" />
        <button className="wp-btn" onClick={() => go(() => api.saveServiceInterval(draft), draft.id ? "Saved." : "Added.").then(() => setDraft({ id: null, name: "", weekday: 0, start: "10:00", end: "12:00" }))}>
          {draft.id ? "Save" : "Add"}
        </button>
      </div>
      <h2>Song usage report</h2>
      <p className="wp-note">Songs shown between two dates, by service; a song shown several times in one service counts once. Save it for a spreadsheet or CCLI's website.</p>
      <div className="interval-form">
        <input className="wp-input wp-input--short" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
        <span>to</span>
        <input className="wp-input wp-input--short" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
        <button className="wp-btn wp-btn--quiet" onClick={() => go(() => api.usageReport(from, to).then(setRows))}>
          Show
        </button>
        <button
          className="wp-btn"
          onClick={async () => {
            const path = await pickCsvSave(`song-usage-${from}-to-${to}.csv`);
            if (path) await go(async () => setMsg({ text: `Saved ${await api.saveUsageReport(from, to, path)} rows.` }));
          }}
        >
          Save as CSV…
        </button>
        <button
          className="wp-btn"
          disabled={!rows?.length}
          onClick={() => rows && printUsage(`Song usage ${from} to ${to}`, rows.map((r) => ({ title: r.title, author: r.author, ccli: r.ccli, count: r.uses })))}
        >
          Print…
        </button>
      </div>
      {rows && (
        <table className="usage">
          <thead>
            <tr>
              <th>Service</th>
              <th>Song</th>
              <th>Numbers</th>
              <th>CCLI</th>
              <th>Times</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{r.interval}</td>
                <td>{r.title}</td>
                <td>{r.numbers}</td>
                <td>{r.ccli}</td>
                <td className="wp-num">{r.uses}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={5}>No songs were shown in those dates.</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {msg && <p className={`wp-banner ${msg.bad ? "wp-banner--bad" : ""}`}>{msg.text}</p>}
    </section>
  );
}

function SpeechPanel({ core, setCoreKey }: { core: Record<string, string>; setCoreKey: (k: string, v: string) => Promise<void> | void }) {
  const [test, setTest] = useState<{ transcript: [number, string][]; found: [number, string, string][]; model: string; seconds: number; took_seconds: number } | null>(null);
  const [testProblem, setTestProblem] = useState<string | null>(null);
  const [st, setSt] = useState<SpeechStatus | null>(null);
  const [mics, setMics] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const engine = core.speech_engine || "whisper";
  const refsOnly = core.speech_refs_only !== "false";
  useEffect(() => {
    api.speechMics().then(setMics).catch(() => {});
    const t = setInterval(() => api.speechStatus().then(setSt).catch(() => {}), 600);
    api.speechStatus().then(setSt).catch(() => {});
    return () => clearInterval(t);
  }, []);
  const go = async (f: () => Promise<unknown>, ok?: string) => {
    try {
      await f();
      setMsg(ok ? { text: ok } : null);
    } catch (e) {
      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
    }
  };
  const engines: [string, string, string, boolean][] = [
    ["whisper", "Whisper (recommended)", "OpenAI's Whisper, run on this computer: by far the best with accents and a live room. Downloaded once; then works without internet.", true],
    ["deepgram", "Deepgram (online)", "Fast and accurate with accents, streamed live. Needs internet and a Deepgram account (paid per minute of audio); Whisper takes over if the internet drops.", true],
    ["vosk", "Vosk", "Light and offline (about 60 MB). Struggles with accents and noisy rooms.", true],
    ["windows", "Windows Speech", "Built into Windows; nothing to download. Least accurate in a church.", !!st?.windows_speech],
    ["cloud", "A cloud service with your own key", "Not available yet.", false],
  ];
  return (
    <section>
      <h2>Scripture recognition (experimental)</h2>
      <p className="wp-note">
        Listens to the preacher and suggests the scriptures it hears, above the Live pane. It never puts anything on the screens by itself: you choose Preview or Go live.</p>
      <Row name="Speech engine" hint="Which program turns speech into words.">
        <div className="speech-engines" role="radiogroup" aria-label="Speech engine">
          {engines.map(([id, name, hint, ok]) => (
            <label key={id} className={`speech-engine ${ok ? "" : "is-off"}`}>
              <input
                type="radio"
                name="engine"
                disabled={!ok}
                checked={engine === id}
                onChange={async () => {
                  await setCoreKey("speech_engine", id);
                  // already listening: switch at once (same session, microphone and gain)
                  if (st?.listening) {
                    try {
                      await api.speechStart(id, core.speech_mic || null, refsOnly);
                      window.dispatchEvent(new CustomEvent("wp-toast", { detail: `Switched to ${name}.` }));
                    } catch (e) {
                      window.dispatchEvent(new CustomEvent("wp-toast", { detail: String(e instanceof Error ? e.message : e) }));
                    }
                  }
                }}
              />
              <span>
                <strong>{name}</strong>
                <small>{hint}</small>
              </span>
            </label>
          ))}
        </div>
      </Row>
      {engine === "whisper" && (
        <Row
          name="Whisper model"
          hint={
            st?.whisper_models?.length
              ? `Downloaded: ${st.whisper_models.join(", ")}. Small is more accurate; Base is lighter on older computers.`
              : "Needs internet once. Base (about 150 MB) suits most computers; Small (about 490 MB) is more accurate on a recent one."
          }
        >
          <select className="wp-input" value={core.speech_whisper_model || "small.en"} onChange={(e) => void setCoreKey("speech_whisper_model", e.target.value)} aria-label="Whisper model">
            <option value="base.en">Base (lighter)</option>
            <option value="small.en">Small (more accurate)</option>
          </select>
          {st?.installing ? (
            <span className="wp-note wp-note--inline">{st.installing}</span>
          ) : (
            <button className="wp-btn" onClick={() => go(() => api.speechInstallWhisper(core.speech_whisper_model || "small.en"), "Downloaded. Choose Listen in the service bar to start.")}>
              {st?.whisper_models?.includes(core.speech_whisper_model || "small.en") ? "Download again" : "Download"}
            </button>
          )}
        </Row>
      )}
      {engine === "deepgram" && (
        <>
          <Row name="Deepgram API key" hint="From your account at deepgram.com (API Keys). Kept on this computer only, never synced or written to the log.">
            <input
              className="wp-input"
              type="password"
              autoComplete="off"
              placeholder="Paste the API key"
              defaultValue={core.deepgram_key ?? ""}
              onBlur={(e) => e.target.value !== (core.deepgram_key ?? "") && void setCoreKey("deepgram_key", e.target.value.trim())}
              aria-label="Deepgram API key"
            />
          </Row>
          <Row name="Deepgram model" hint="Nova-3 is the most accurate; Nova-2 is the older model.">
            <select className="wp-input" value={core.deepgram_model || "nova-3"} onChange={(e) => void setCoreKey("deepgram_model", e.target.value)} aria-label="Deepgram model">
              <option value="nova-3">Nova-3 (recommended)</option>
              <option value="nova-2">Nova-2</option>
            </select>
          </Row>
          <p className="wp-note">The preacher's microphone is sent to Deepgram over the internet while listening. Check Deepgram's pricing for your account.</p>
        </>
      )}
      {engine === "vosk" && (
        <Row name="Vosk engine and English model" hint={st?.vosk_ready ? "Downloaded and ready." : "Needs internet once, about 60 MB."}>
          {st?.installing ? (
            <span className="wp-note wp-note--inline">{st.installing}</span>
          ) : (
            <button className="wp-btn" onClick={() => go(api.speechInstallVosk, "Downloaded. Choose Listen in the service bar to start.")}>
              {st?.vosk_ready ? "Download again" : "Download"}
            </button>
          )}
        </Row>
      )}
      <Row name="Sermon transcript" hint="Everything heard since Listen was pressed, with times and the scriptures read: a start for sermon notes or social media posts.">
        <button
          className="wp-btn"
          onClick={async () => {
            const d = new Date();
            const path = await pickTextSave(`Sermon ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.txt`);
            if (path) go(() => api.speechSaveNotes(path), "Saved the sermon transcript.");
          }}
        >
          Save the sermon transcript…
        </button>
      </Row>
      {engine === "whisper" && (
        <Row name="Test with a recording" hint="Runs a sermon recording through Whisper and shows what would have been suggested, so accuracy can be checked and tuned.">
          <button
            className="wp-btn"
            disabled={!!st?.installing}
            onClick={async () => {
              const path = await pickRecording();
              if (!path) return;
              setTest(null);
              try {
                setTest(await api.speechTestRecording(path));
              } catch (e) {
                setTestProblem(String(e instanceof Error ? e.message : e));
              }
            }}
          >
            Choose a recording…
          </button>
        </Row>
      )}
      {test && (
        <div className="speech-test">
          <p className="wp-note">
            {test.found.length} reference{test.found.length === 1 ? "" : "s"} found in {Math.floor(test.seconds / 60)}:{String(test.seconds % 60).padStart(2, "0")} of speech (Whisper {test.model}, took {test.took_seconds} s).
          </p>
          <ul className="speech-test__found">
            {test.found.map(([t, r, how], i) => (
              <li key={i}>
                <span className="wp-num">{Math.floor(t / 60)}:{String(t % 60).padStart(2, "0")}</span> <strong>{r}</strong> <span className="wp-note wp-note--inline">{how}</span>
              </li>
            ))}
          </ul>
          <details>
            <summary>What Whisper heard</summary>
            {test.transcript.map(([t, s], i) => (
              <p key={i} className="speech-test__line">
                <span className="wp-num">{Math.floor(t / 60)}:{String(t % 60).padStart(2, "0")}</span> {s}
              </p>
            ))}
          </details>
        </div>
      )}
      {testProblem && <p className="form-error">{testProblem}</p>}
      {(engine === "vosk" || engine === "whisper" || engine === "deepgram") && (
        <Row name="Microphone" hint="The preacher's microphone, usually through the mixer's line or USB output.">
          <select className="wp-input" value={core.speech_mic ?? ""} onChange={(e) => void setCoreKey("speech_mic", e.target.value)}>
            <option value="">Windows' default microphone</option>
            {mics.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </Row>
      )}
      {engine === "vosk" && (
        <Row name="Listen for" hint="References only is far more accurate: Vosk listens only for book names, numbers and words like verse and chapter.">
          <select className="wp-input" value={refsOnly ? "refs" : "all"} onChange={(e) => void setCoreKey("speech_refs_only", e.target.value === "refs" ? "true" : "false")}>
            <option value="refs">Bible references only</option>
            <option value="all">Everything said</option>
          </select>
        </Row>
      )}
      {engine === "windows" && <p className="wp-note">Windows Speech uses Windows' default microphone (Windows sound settings, Recording).</p>}
      <Row name="Try it" hint="Read out a reference, e.g. “John three sixteen” or “first Corinthians thirteen verses four to seven”.">
        {st?.listening ? (
          <button className="wp-btn" onClick={() => go(api.speechStop)}>
            Stop
          </button>
        ) : (
          <button className="wp-btn" onClick={() => go(() => api.speechStart(engine, core.speech_mic || null, refsOnly))}>
            Start listening
          </button>
        )}
      </Row>
      {st?.listening && <p className="speech-caption">{st.caption ? `Hearing: ${st.caption}` : "Listening…"}</p>}
      {!!st?.recent.length && (
        <ul className="remote-log">
          {st.recent.slice(0, 8).map((r) => (
            <li key={r.reference + r.at}>
              <strong>{r.reference}</strong> from “{r.heard}”
            </li>
          ))}
        </ul>
      )}
      {(msg || st?.problem) && <p className={`wp-banner ${msg?.bad || (!msg && st?.problem) ? "wp-banner--bad" : ""}`}>{msg?.text ?? st?.problem}</p>}
    </section>
  );
}

/** The church's colours and fonts, used by every theme linked to them. */
function BrandKit() {
  const [b, setB] = useState<Brand>(BRAND_DEFAULT);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    api.getSettings().then((x) => setB(parseBrand(x))).catch(() => {});
  }, []);
  const save = async (n: Brand) => {
    setB(n);
    try {
      await api.setSetting("brand_colors", JSON.stringify(n.colors));
      await api.setSetting("brand_font", n.font);
      await api.setSetting("brand_heading_font", n.heading);
      redrawBrandPictures();
      setNote("Saved. Themes linked to the brand show the change everywhere.");
    } catch (e) {
      setNote(String(e instanceof Error ? e.message : e));
    }
  };
  return (
    <section>
      <h2>Brand kit</h2>
      <p className="wp-note">
        Your church’s colours and fonts. In the theme editor, click a brand swatch next to any colour (or choose “Brand font”) to link it; changing the brand here then changes every
        linked theme. Themes → right-click → “Re-colour to Brand” links a whole theme (handy for imported EasyWorship or ProPresenter themes).
      </p>
      {b.colors.map((c, i) => (
        <Row key={i} name={`${BRAND_NAMES[i]} colour`} hint={["Bars, boxes and highlights", "Accents, lines, choruses and second language", "The words", "Dark areas and backgrounds"][i]}>
          <input type="color" value={c} aria-label={`${BRAND_NAMES[i]} colour`} onChange={(e) => void save({ ...b, colors: b.colors.map((x, j) => (j === i ? e.target.value : x)) })} />
        </Row>
      ))}
      <Row name="Text font" hint="For lyrics and scripture">
        <FontPicker value={b.font} onChange={(font) => void save({ ...b, font })} />
      </Row>
      <Row name="Heading font" hint="For titles and section labels">
        <FontPicker value={b.heading} onChange={(heading) => void save({ ...b, heading })} />
      </Row>
      <div className="brand-sample" style={{ background: b.colors[3], color: b.colors[2], borderLeft: `6px solid ${b.colors[1]}` }}>
        <strong style={{ fontFamily: b.heading, color: b.colors[1] }}>MHB 1</strong>
        <span style={{ fontFamily: b.font }}>O for a thousand tongues to sing</span>
        <span style={{ background: b.colors[0], padding: "2px 8px", fontFamily: b.font }}>Meyi mo Pomfò ayɛw</span>
      </div>
      {note && <p className="wp-note">{note}</p>}
    </section>
  );
}

function HymnalPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [codes, setCodes] = useState<{ code: string; count: number }[]>([]);
  useEffect(() => {
    api.songTree().then((t) => setCodes(t.collections.map((c) => ({ code: c.key.split(":").pop() ?? c.name, count: c.count })))).catch(() => {});
  }, []);
  return (
    <select className="wp-input" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Main hymnbook">
      <option value="">The biggest hymnbook{codes[0] ? ` (${[...codes].sort((a, b) => b.count - a.count)[0].code})` : ""}</option>
      {codes.map((c) => (
        <option key={c.code} value={c.code}>
          {c.code} ({c.count.toLocaleString()} songs)
        </option>
      ))}
    </select>
  );
}

/** A slide inviting the congregation to follow along: the QR code and the address. */
async function followSlide(url: string, svg: string) {
  const c = document.createElement("canvas");
  c.width = 1920;
  c.height = 1080;
  const g = c.getContext("2d")!;
  g.fillStyle = "#0d1424";
  g.fillRect(0, 0, 1920, 1080);
  g.fillStyle = "#ffffff";
  g.font = '800 88px "Noto Sans", sans-serif';
  g.fillText("Follow the words on your phone", 120, 200);
  g.font = '500 48px "Noto Sans", sans-serif';
  g.fillStyle = "#f2b705";
  g.fillText("English, Fante or both, in large print", 120, 290);
  g.fillStyle = "#dddddd";
  g.font = '500 44px "Noto Sans", sans-serif';
  g.fillText("1. Join the church Wi-Fi", 120, 470);
  g.fillText("2. Scan the code", 120, 550);
  g.font = '500 36px "Noto Sans", sans-serif';
  g.fillText(url, 120, 660);
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  g.fillStyle = "#ffffff";
  g.fillRect(1180, 260, 620, 620);
  g.drawImage(img, 1210, 290, 560, 560);
  const blob: Blob = await new Promise((ok) => c.toBlob((b) => ok(b!), "image/png"));
  const token = Date.now().toString(16);
  await api.presentationPage(token, 1, new Uint8Array(await blob.arrayBuffer()), "png");
  await api.presentationFinish(token, "Follow along on your phone");
}

const BUTTON_ACTIONS: Record<string, string> = {
  "go-live": "Go live",
  next: "Next slide",
  previous: "Previous slide",
  "next-item": "Next item",
  "previous-item": "Previous item",
  blank: "Blank",
  logo: "Logo",
  clear: "Clear text",
  resume: "Resume",
};

/** Stream Deck (through Bitfocus Companion) and MIDI pads as buttons. */
function ButtonsPanel() {
  const squeezes = useSqueezes();
  const cameras = useCameraSetup();
  const titles = useTitles() ?? [];
  const [key, setKey] = useState<string | null>(null);
  const [ppApi, setPpApi] = useState(false);
  const [remote, setRemote] = useState<RemoteStatus | null>(null);
  const [ports, setPorts] = useState<string[]>([]);
  const [midi, setMidi] = useState<{ port: string | null; learning: string | null; map: Record<string, string> } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const loadMidi = () => api.midiStatus().then(setMidi).catch(() => {});
  useEffect(() => {
    api.remoteControlKeyGet().then(setKey).catch(() => {});
    api.getSettings().then((x) => setPpApi(x.pp_api === "1")).catch(() => {});
    api.remoteStatus().then(setRemote).catch(() => {});
    api.midiPorts().then(setPorts).catch((e) => setMsg(String(e)));
    void loadMidi();
    const t = setInterval(loadMidi, 700);
    return () => clearInterval(t);
  }, []);
  const base = remote?.url ?? "http://THIS-COMPUTER:7300/";
  return (
    <section>
      <h2>Buttons and MIDI</h2>
      <h3>Stream Deck and Bitfocus Companion</h3>
      <p className="wp-note">
        Companion drives a Stream Deck (and many other button boxes). In Companion add a “Generic HTTP” connection and give each button one of the addresses below. The phone remote must be on (Settings → Phone remote).
      </p>
      <Row name="Control key" hint="Keeps other people on the network from pressing your buttons. Making a new key stops the old one.">
        <button className="wp-btn" onClick={async () => setKey(await api.remoteControlKey(true))}>
          {key ? "Make a new key" : "Make a key"}
        </button>
        {key && (
          <button className="wp-btn wp-btn--quiet" onClick={async () => setKey(await api.remoteControlKey(false))}>
            Switch off
          </button>
        )}
      </Row>
      {key && (
        <div className="btn-urls">
          {Object.entries(BUTTON_ACTIONS).map(([a, n]) => (
            <div key={a} className="btn-url">
              <span>{n}</span>
              <code>{`${base}api/v1/${a}?key=${key}`}</code>
            </div>
          ))}
          <div className="btn-url">
            <span>Service item 3</span>
            <code>{`${base}api/v1/item/3?key=${key}`}</code>
          </div>
          {[...(cameras?.cameras ?? []).map((c, i) => [`camera/${i + 1}`, `Camera: ${c.name}`]), ...(cameras?.layouts ?? []).map((l, i) => [`layout/${i + 1}`, `Camera layout: ${l.name}`]), ...(cameras?.cameras.length ? [["camera-off", "Take the camera off"]] : [])].map(([a, n]) => (
            <div key={a} className="btn-url">
              <span>{n}</span>
              <code>{`${base}api/v1/${a}?key=${key}`}</code>
            </div>
          ))}
          {squeezes.map((q) => (
            <div key={q.id} className="btn-url">
              <span>Squeeze back: {q.name}</span>
              <code>{`${base}api/v1/squeeze/${q.id}?key=${key}`}</code>
            </div>
          ))}
          {!!titles.length && (
            <div className="btn-url">
              <span>Send the title out</span>
              <code>{`${base}api/v1/title-off?key=${key}`}</code>
            </div>
          )}
          {/* the first lines of each list; the last number of the address is the line */}
          {titles.flatMap((t) =>
            (t.rows.length || t.fields.length ? t.rows.slice(0, 5) : [[]]).flatMap((r, i) => [
              <div key={`${t.id}-${i}`} className="btn-url">
                <span>Title: {[t.name, lineName(t, r)].filter(Boolean).join(", ")}</span>
                <code>{`${base}api/v1/title/${t.id}/${i + 1}?key=${key}`}</code>
              </div>,
              ...(t.numbers ?? []).map((f) => (
                <div key={`${t.id}-${i}-${f}`} className="btn-url">
                  <span>{t.fields[f]} up (or down, reset)</span>
                  <code>{`${base}api/v1/score/${t.id}/${i + 1}/${f + 1}/up?key=${key}`}</code>
                </div>
              )),
            ]),
          )}
        </div>
      )}
      <h3>Button boxes set up for ProPresenter</h3>
      <p className="wp-note">
        Stream Deck and Companion buttons made for ProPresenter can drive this app as they are: point Companion's ProPresenter connection at this computer and the remote's port ({remote?.url ?? "port 7300"}). Next and previous slide, a slide by number, clearing a layer, clear groups and looks (by name or number), and macros (by number) work; the rest of ProPresenter's API does not.
      </p>
      <Row name="ProPresenter-compatible control" hint="ProPresenter's API has no key, so only devices on this computer's own network are answered.">
        <label className="wp-check">
          <input
            type="checkbox"
            checked={ppApi}
            onChange={async (e) => {
              const on = e.target.checked;
              await api.remotePpApi(on).then(() => setPpApi(on), (er) => setMsg(String(er)));
            }}
          />{" "}
          Answer ProPresenter's commands (/v1/…)
        </label>
      </Row>
      <h3>MIDI pads and keyboards</h3>
      <Row name="MIDI device" hint="A pad controller, keyboard or mixer plugged into this computer.">
        <select className="wp-input" value={midi?.port ?? ""} onChange={(e) => void api.midiUse(e.target.value || null).then(loadMidi, (er) => setMsg(String(er)))} aria-label="MIDI device">
          <option value="">Off</option>
          {ports.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </Row>
      {midi?.port && (
        <div className="btn-urls">
          {Object.entries(BUTTON_ACTIONS).map(([a, n]) => (
            <div key={a} className="btn-url">
              <span>{n}</span>
              <span className="wp-num">{midi.learning === a ? "Press a pad…" : midi.map[a] ?? "Not set"}</span>
              <button className="btn-quiet" onClick={() => void api.midiLearn(a).then(loadMidi)}>
                Learn
              </button>
              {midi.map[a] && (
                <button className="btn-quiet" onClick={() => void api.midiForget(a).then(loadMidi)}>
                  Forget
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {msg && <p className="form-error">{msg}</p>}
    </section>
  );
}

/** Keeping church computers alike through a shared folder. */
function SyncPanel() {
  type S = Awaited<ReturnType<typeof api.syncStatus>>;
  const [st, setSt] = useState<S | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const load = () => api.syncStatus().then(setSt).catch(() => {});
  useEffect(() => void load(), []);
  const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString() : "never");
  const act = async (f: () => Promise<unknown>, ok: string) => {
    try {
      await f();
      setMsg({ text: ok });
    } catch (e) {
      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
    }
    void load();
  };
  return (
    <section>
      <h2>Sync</h2>
      <p className="wp-note">
        Keeps church computers alike through a shared folder (OneDrive, Google Drive, a network folder or a USB drive). One computer shares its library; the others follow it. Shared:
        songs, Bibles, themes, media, presentations, services and collections. Each computer keeps its own settings and outputs (projectors, NDI, MIDI, microphone).
      </p>
      <Row name="Shared folder" hint={st?.folder ?? "Not chosen"}>
        <button className="wp-btn" onClick={async () => { const f = await pickFolder(); if (f) await act(() => api.syncSet(f, st?.role ?? null), "Folder chosen."); }}>
          Choose…
        </button>
      </Row>
      <Row name={`This computer (${st?.computer ?? ""})`} hint="Only one computer should share; the rest follow.">
        <select className="wp-input" value={st?.role ?? ""} onChange={(e) => void act(() => api.syncSet(st?.folder ?? null, e.target.value || null), "Saved.")} aria-label="This computer">
          <option value="">Does not sync</option>
          <option value="share">Shares its library (the main computer)</option>
          <option value="follow">Follows the main computer</option>
        </select>
      </Row>
      {st?.role === "share" && (
        <Row name="Share" hint={`Last shared: ${when(st.shared_ms)}. Also at every start and every 30 minutes.`}>
          <button className="wp-btn" disabled={!st.folder} onClick={() => void act(async () => setMsg({ text: `Shared (${await api.syncShareNow()} new media files).` }), "Shared.")}>
            Share now
          </button>
        </Row>
      )}
      {st?.role === "follow" && (
        <Row name="Update" hint={st.waiting ? `An update from ${st.waiting[0]} is ready (${when(st.waiting[1])}).` : `Up to date (last update: ${when(st.taken_ms)}). Updates are also taken at every start.`}>
          <button className="wp-btn wp-btn--primary" disabled={!st.waiting} onClick={() => void act(async () => setMsg({ text: `Updated from ${await api.syncTakeNow()}. A backup was made first.` }), "Updated.")}>
            Update now
          </button>
        </Row>
      )}
      {msg && <p className={msg.bad ? "form-error" : "wp-note"}>{msg.text}</p>}
    </section>
  );
}

/** Planning Center's Personal Access Token: kept in this computer's settings only. */
function PcoKeys() {
  const [id, setId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    api
      .getSettings()
      .then((x) => setId(x.pco_app_id ?? ""))
      .catch(() => setId(""));
    api.pcoSecretSaved().then(setSaved).catch(() => {});
  }, []);
  if (id == null) return null;
  return (
    <span className="pco-keys">
      <input className="wp-input" placeholder="Application ID" defaultValue={id} onBlur={(e) => void api.setSetting("pco_app_id", e.target.value.trim())} aria-label="Planning Center Application ID" autoComplete="off" spellCheck={false} />
      <input
        className="wp-input"
        type="password"
        placeholder={saved ? "Secret saved (type to replace)" : "Secret"}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (!v) return;
          void api.pcoSecretSet(v).then(() => (setSaved(true), (e.target.value = "")));
        }}
        aria-label="Planning Center Secret"
        autoComplete="off"
      />
    </span>
  );
}
