//! Worship Presenter desktop shell.
//!
//! Thin layer over wp-core: it owns the database connection and the live state,
//! turns control-window commands into new states, and broadcasts each state (with
//! the slide to draw) to every window. Output windows render only what they are
//! sent, acknowledge the revision they drew, and fall back to a safe image when the
//! heartbeat stops (see ui/src/output).

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
mod ndi;
mod ndi_video;
mod vcam;
mod web_page;
mod progress;
mod applog;
mod midi;
mod check;
mod calm;
mod only_one;
mod data_home;
mod online;
mod secrets;
mod stream;
mod whisper_worker;
mod deepgram;
mod remote;
mod music;
mod fonts;
mod speech;
mod pco;
use wp_core::cues::{self, TimerShow};
use wp_core::library;
use wp_core::live::{Command, LiveState, Mode};
use wp_core::splitter::{self, LangMode, Options, Slide};

/// What is loaded in the Live pane.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ProgramItem {
    Song {
        song_id: i64,
        title: String,
        /// A look for this item only; None uses the theme in use.
        #[serde(default)]
        theme_id: Option<i64>,
        /// Lyrics changed for this service only; None uses the library.
        #[serde(default)]
        lyrics: Option<Vec<wp_core::songs::Lyric>>,
        /// The languages shown for this item, in order (chosen in Preview or Live): one, two
        /// or more. None: the song's first two, as the Live language switch says.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        langs: Option<Vec<String>>,
    },
    Scripture {
        reference: String,
        versions: Vec<String>,
        #[serde(default)]
        theme_id: Option<i64>,
    },
    Media { media_id: i64, title: String },
    Announcement { presentation_id: i64, title: String },
    /// A divider in the service order ("Praise & Worship", "Sermon"): never on screen.
    Header { title: String },
    /// A web page, shown in its own window over the main screen while live.
    Web { url: String, title: String },
}

/// Payload every window receives on "live-state".
#[derive(Debug, Clone, Serialize)]
pub struct Broadcast {
    pub state: LiveState,
    pub item: Option<ProgramItem>,
    pub slides: Vec<Slide>,
    pub caption: Option<String>,
    /// Bumped whenever a theme or default changes; windows refetch themes then.
    pub theme_rev: u64,
    /// The picture or video when a media item is live.
    pub media: Option<wp_core::media::MediaItem>,
    /// Outputs that came back after being lost: they stay black until the operator
    /// chooses Resume for them (design brief §6).
    pub held: Vec<String>,
    /// The live song's key, for the musicians' stage view.
    pub song_key: Option<String>,
    /// The theme the theme rules chose for the live item (after its own and the output's).
    pub rule_theme_id: Option<i64>,
    /// The live song's copyright line (for a theme's copyright layer).
    pub song_copyright: Option<String>,
}

pub struct AppState {
    db: Mutex<Connection>,
    live: Mutex<LiveState>,
    item: Mutex<Option<ProgramItem>>,
    slides: Mutex<Vec<Slide>>,
    caption: Mutex<Option<String>>,
    /// Outputs the operator wants open: role → display index (None = window on control screen).
    outputs: Mutex<HashMap<String, Option<usize>>>,
    /// Screens switched off (EasyWorship's Live button): what was open, to reopen.
    screens_off: Mutex<Option<(Vec<(String, Option<usize>)>, Vec<String>)>>,
    /// Last time each output acknowledged; a silent output is rebuilt.
    acks: Mutex<HashMap<String, (Instant, u64)>>,
    /// Schedule currently open, for auto-save and usage logging.
    schedule_id: Mutex<Option<i64>>,
    /// Folder holding every profile, and the active one.
    profiles_root: PathBuf,
    profile: Mutex<(String, PathBuf)>,
    theme_rev: Mutex<u64>,
    held: Mutex<std::collections::HashSet<String>>,
    lines_before_lining: Mutex<u8>,
    ndi: ndi::Ndi,
    vcam: vcam::Vcam,
    remote: Mutex<Option<remote::Running>>,
    music: Mutex<Option<wp_audio::Music>>,
    speech: speech::Speech,
    pulpit: Mutex<std::collections::VecDeque<PulpitNote>>,
    /// The latest live subtitle words and when they came (for the NDI renderer).
    caption_now: Mutex<(String, Option<Instant>)>,
    ndi_inputs: ndi::Inputs,
    midi: midi::Midi,
    stream: stream::Stream,
    /// Output windows being built now (one build at a time per output).
    building: Mutex<std::collections::HashSet<String>>,
    /// When each output window was (re)built: the watchdog waits 15 s for it to load.
    born: Mutex<HashMap<String, Instant>>,
    /// Outputs that have drawn at least once since they were built.
    seen: Mutex<std::collections::HashSet<String>>,
}

/// A point sent from the pulpit phone: kept as a slide in today's "Sermon notes" deck,
/// waiting for the operator to preview or show it.
#[derive(Serialize, Clone)]
pub struct PulpitNote {
    id: u64,
    device: String,
    text: String,
    deck_id: i64,
    deck_title: String,
    slide_idx: usize,
}

pub(crate) fn add_pulpit_note(st: &AppState, device: &str, text: &str) -> Res<PulpitNote> {
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let day: String = conn.query_row("SELECT strftime('%d %m %Y', 'now', 'localtime')", [], |r| r.get(0)).map_err(err)?;
    let title = format!("Sermon notes {day}");
    let existing = wp_core::announcements::list(&conn).map_err(err)?.into_iter().find(|d| d.title == title);
    let mut deck = match existing {
        Some(d) => wp_core::announcements::get(&conn, d.id).map_err(err)?,
        None => wp_core::announcements::Deck { id: None, title: title.clone(), looping: false, seconds: 0, slides: vec![] },
    };
    deck.slides.push(wp_core::announcements::DeckSlide { objects: None, kind: "text".into(), title: String::new(), body: text.to_string(), image: None, seconds: None });
    let slide_idx = deck.slides.len() - 1;
    let deck_id = wp_core::announcements::save(&conn, &deck).map_err(err)?;
    drop(conn);
    let id = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    let n = PulpitNote { id, device: device.to_string(), text: text.to_string(), deck_id, deck_title: title, slide_idx };
    let mut q = st.pulpit.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    q.push_front(n.clone());
    q.truncate(30);
    Ok(n)
}

#[tauri::command(async)]
fn pulpit_notes(st: State<'_, AppState>) -> Vec<PulpitNote> {
    st.pulpit.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().cloned().collect()
}

#[tauri::command(async)]
fn pulpit_dismiss(st: State<'_, AppState>, id: Option<u64>) {
    let mut q = st.pulpit.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    match id {
        Some(i) => q.retain(|n| n.id != i),
        None => q.clear(),
    }
}

impl AppState {
    fn profile_dir(&self) -> PathBuf {
        self.profile.lock().unwrap_or_else(std::sync::PoisonError::into_inner).1.clone()
    }
    fn backups(&self) -> PathBuf {
        wp_core::backup::default_dir(&self.profile_dir())
    }
}

/// Re-splits whatever is live (after a song edit or restore), keeping the same line on screen.
fn refresh_live(app: &AppHandle, st: &AppState) {
    let item = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    if let Some(item) = item {
        let mut next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
        match build_slides(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &item, &next) {
            Ok((slides, caption)) => {
                if let Some(pos) = next.position {
                    next.slide_idx = wp_core::splitter::find(&slides, pos);
                }
                *st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = slides;
                *st.caption.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = caption;
            }
            // the live song no longer exists: take it off air
            Err(_) => {
                *st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
                st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
                next = next.apply(Command::SetMode { mode: Mode::Blank });
            }
        }
        next.revision += 1;
        *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next;
        broadcast(app, st);
    }
}

type Res<T> = Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String {
    // every failure the app reports is also written to the log
    let text = e.to_string();
    applog::write("FAIL", &text);
    text
}

fn build_slides(conn: &Connection, item: &ProgramItem, live: &LiveState) -> Res<(Vec<Slide>, Option<String>)> {
    match item {
        // a divider in the service order has nothing to show
        ProgramItem::Header { title } => Err(format!("“{title}” is a heading in the service order; it has nothing to show.")),
        // one slide: the page itself is shown in its own window (see web_page)
        ProgramItem::Web { url, title } => Ok((
            vec![Slide { canvas: None, reference: None, label: "Web page".into(), occurrence: 0, first_key: 0, last_key: 0, primary: vec![title.clone()], second: vec![url.clone()], image: None, chords: vec![] }],
            Some(title.clone()),
        )),
        ProgramItem::Song { song_id, title, lyrics, langs: chosen, .. } => {
            let (sections, langs) = match lyrics {
                // "Apply to this service": this item's own lyrics
                Some(l) if !l.is_empty() => (wp_core::songs::compile(l).map_err(err)?, l.iter().map(|x| x.lang.clone()).collect::<Vec<_>>()),
                _ => (library::song_sections(conn, *song_id).map_err(err)?, library::song_langs(conn, *song_id).map_err(err)?),
            };
            let primary = langs.first().cloned().unwrap_or_else(|| "en".into());
            let set = |k: &str| conn.query_row("SELECT value FROM setting WHERE key = ?1", [k], |r| r.get::<_, String>(0)).ok().unwrap_or_default();
            let row: Option<(Option<String>, Option<String>)> = conn.query_row("SELECT default_sequence, author FROM song WHERE id = ?1", [song_id], |r| Ok((r.get(0)?, r.get(1)?))).ok();
            let (saved_order, author) = row.unwrap_or((None, None));
            // the song's own play order; else, if chosen in Settings, the chorus after every verse
            let labels: Vec<String> = sections.iter().map(|x| x.label.clone()).filter(|l| l != "TITLE").collect();
            let mut sequence: Vec<String> = saved_order.unwrap_or_default().split(|c: char| c.is_whitespace() || c == ',').filter(|x| !x.is_empty() && labels.iter().any(|l| l == x)).map(String::from).collect();
            if sequence.is_empty() && set("song_chorus_after_verse") == "true" {
                sequence = wp_core::songs::chorus_after_each(&labels);
            }
            // a song in three or more languages: the item's own choice (Preview or Live), else
            // the choice last made, when this song has all of those languages. A song in two
            // shows both in its own order (the Live switch can show one).
            let pick: Vec<String> = if langs.len() < 2 {
                vec![]
            } else if langs.len() == 2 {
                // two languages: only a choice made for this item (Preview's switch) changes
                // them; with none, the Live switch decides as before
                // (one language alone, or both, always in the song's own order)
                let own: Vec<&String> = chosen.as_ref().map(|c| c.iter().filter(|l| langs.contains(l)).collect()).unwrap_or_default();
                match own.len() {
                    0 => vec![],
                    1 => vec![own[0].clone()],
                    _ => langs.clone(),
                }
            } else {
                let own: Vec<String> = chosen.as_ref().map(|c| c.iter().filter(|l| langs.contains(l)).cloned().collect()).unwrap_or_default();
                if !own.is_empty() {
                    own
                } else {
                    let last: Vec<String> = serde_json::from_str(&set("song_lang_pick")).unwrap_or_default();
                    if !last.is_empty() && last.iter().all(|l| langs.contains(l)) { last } else { vec![] }
                }
            };
            let opts = if !pick.is_empty() {
                Options {
                    lines_per_slide: live.lines_per_slide,
                    lang_mode: if pick.len() > 1 { LangMode::Both } else { LangMode::Primary },
                    primary: pick[0].clone(),
                    second: pick.get(1).cloned(),
                    sequence,
                    include_title: false,
                    extra: pick.iter().skip(2).cloned().collect(),
                }
            } else {
                Options {
                    lines_per_slide: live.lines_per_slide,
                    lang_mode: if langs.len() > 1 { live.lang_mode } else { LangMode::Primary },
                    primary,
                    second: langs.get(1).cloned(),
                    sequence,
                    include_title: false,
                    extra: vec![],
                }
            };
            let mut slides = splitter::split(&sections, &opts);
            // a first slide with the hymn number, the title and the author (Settings)
            if set("song_title_slide") == "true" {
                // the theme's own layout for it (Theme editor → Title slide), else the usual
                let number: Option<(String, String)> = conn
                    .query_row("SELECT h.code, n.number FROM song_number n JOIN hymnal h ON h.id = n.hymnal_id WHERE n.song_id = ?1 ORDER BY n.rowid LIMIT 1", [song_id], |r| Ok((r.get(0)?, r.get(1)?)))
                    .ok();
                let extra: Option<(Option<String>, Option<String>, Option<String>)> = conn.query_row("SELECT copyright, ccli, song_key FROM song WHERE id = ?1", [song_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).ok();
                let (copyright, ccli, key) = extra.unwrap_or((None, None, None));
                let theme_id = match item {
                    ProgramItem::Song { theme_id: Some(t), .. } => Some(*t),
                    _ => None,
                }
                .or_else(|| rule_theme(conn, item))
                .or_else(|| wp_core::themes::default_id(conn, "song"));
                let pattern = theme_id
                    .and_then(|id| conn.query_row("SELECT json FROM theme WHERE id = ?1", [id], |r| r.get::<_, String>(0)).ok())
                    .and_then(|j| serde_json::from_str::<serde_json::Value>(&j).ok())
                    .and_then(|v| v.get("titleSlide").and_then(|t| t.as_str()).map(String::from))
                    .filter(|t| !t.trim().is_empty())
                    .unwrap_or_else(|| "{number} · {title}\n{author}".into());
                // no number stored (songs from EasyWorship keep it in the title): "MHB 1, …"
                let number = number.or_else(|| wp_core::songs::number_in_title(&title));
                let full = number.as_ref().map(|(h, n)| format!("{h} {n}")).unwrap_or_default();
                let mut fields: std::collections::HashMap<&str, String> = std::collections::HashMap::new();
                fields.insert("number", full.clone());
                fields.insert("hymnal", number.as_ref().map(|x| x.0.clone()).unwrap_or_default());
                fields.insert("no", number.as_ref().map(|x| x.1.clone()).unwrap_or_default());
                // the number is always shown; a title that starts with it, on a slide that shows
                // the number too, gives the rest ("MHB 1 · ENG&FANTE", not "MHB 1 · MHB 1, …")
                let shows_number = pattern_has(&pattern, &["number", "no"]);
                fields.insert("title", if shows_number { wp_core::songs::title_after_number(&title, &full) } else { title.clone() });
                fields.insert("author", author.clone().unwrap_or_default());
                fields.insert("copyright", copyright.unwrap_or_default());
                fields.insert("ccli", ccli.unwrap_or_default());
                fields.insert("key", key.unwrap_or_default());
                let lines = wp_core::songs::fill_title(&pattern, &fields);
                slides.insert(0, Slide { canvas: None, reference: None, label: "Title".into(), occurrence: 0, first_key: 0, last_key: 0, primary: lines, second: vec![], image: None, chords: vec![] });
            }
            Ok((slides, Some(title.clone())))
        }
        ProgramItem::Announcement { presentation_id, title } => {
            let d = wp_core::announcements::get(conn, *presentation_id).map_err(err)?;
            Ok((wp_core::announcements::to_slides(&d), Some(title.clone())))
        }
        ProgramItem::Media { title, .. } => Ok((
            vec![Slide { canvas: None, reference: None, label: "Media".into(), occurrence: 0, first_key: 0, last_key: 0, primary: vec![], second: vec![], image: None, chords: vec![] }],
            Some(title.clone()),
        )),
        ProgramItem::Scripture { reference, versions, .. } => {
            let codes: Vec<&str> = versions.iter().map(String::as_str).collect();
            let p = library::lookup(conn, reference, &codes).map_err(err)?;
            let first = codes.first().copied().unwrap_or_default();
            // EasyWorship's scripture options (Settings → Scripture display)
            let set = |k: &str| conn.query_row("SELECT value FROM setting WHERE key = ?1", [k], |r| r.get::<_, String>(0)).ok().unwrap_or_default();
            let numbers = set("scripture_verse_numbers"); // "", "on" or "super"
            let per: usize = set("scripture_verses_per_slide").parse().unwrap_or(1).clamp(1, 4);
            let where_ = set("scripture_ref_where"); // "", "first", "last" or "none"
            let each_verse = set("scripture_ref_scope") == "verse";
            let only_ref = set("scripture_ref_only") == "true";
            let display = if set("scripture_abbrev") == "true" { wp_core::reference::abbreviated(&p.display, p.reference.book_no) } else { p.display.clone() };
            let book = display.rsplit_once(' ').map(|(b, _)| b.to_string()).unwrap_or_default();
            let mark = |v: u16, t: &str| -> String {
                match numbers.as_str() {
                    "on" => format!("{v} {t}"),
                    "super" => format!("{}\u{2009}{t}", v.to_string().chars().map(|c| "⁰¹²³⁴⁵⁶⁷⁸⁹".chars().nth(c.to_digit(10).unwrap_or(0) as usize).unwrap_or(c)).collect::<String>()),
                    _ => t.to_string(),
                }
            };
            let verses: Vec<&library::VerseOut> = p.verses.iter().filter(|v| v.version == first).collect();
            let groups: Vec<&[&library::VerseOut]> = verses.chunks(per).collect();
            let n = groups.len();
            let mut slides = Vec::new();
            for (i, g) in groups.iter().enumerate() {
                let (a, z) = (g[0], g[g.len() - 1]);
                let primary: Vec<String> = g.iter().map(|v| mark(v.verse, &v.text)).collect();
                let second: Vec<String> = g
                    .iter()
                    // the other Bibles ticked, in the order they were ticked
                    .flat_map(|v| {
                        let all = &p.verses;
                        codes.iter().skip(1).filter_map(move |c| all.iter().find(|o| o.version == *c && o.chapter == v.chapter && o.verse == v.verse)).map(move |o| mark(v.verse, &o.text))
                    })
                    .collect();
                let show = only_ref || match where_.as_str() { "first" => i == 0, "last" => i + 1 == n, "none" => false, _ => true };
                let here = if each_verse {
                    if a.chapter == z.chapter && a.verse != z.verse { format!("{book} {}:{}-{}", a.chapter, a.verse, z.verse) } else { format!("{book} {}:{}", a.chapter, a.verse) }
                } else {
                    display.clone()
                };
                slides.push(Slide { canvas: None,
                    reference: Some(if show { here } else { String::new() }),
                    label: format!("{}:{}", a.chapter, a.verse),
                    occurrence: 0,
                    first_key: (a.chapter as i64) * 1000 + a.verse as i64,
                    last_key: (z.chapter as i64) * 1000 + z.verse as i64,
                    primary: if only_ref { vec![] } else { primary },
                    second: if only_ref { vec![] } else { second },
                    image: None,
                    chords: vec![],
                });
            }
            Ok((slides, Some(display)))
        }
    }
}

fn broadcast(app: &AppHandle, s: &AppState) {
    web_page::follow(app, s);
    let payload = Broadcast {
        state: s.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone(),
        item: s.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone(),
        slides: s.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone(),
        caption: s.caption.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone(),
        theme_rev: *s.theme_rev.lock().unwrap_or_else(std::sync::PoisonError::into_inner),
        media: None,
        held: s.held.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().cloned().collect(),
        song_key: None,
        rule_theme_id: None,
        song_copyright: None,
    };
    let mut payload = payload;
    payload.rule_theme_id = payload.item.as_ref().and_then(|it| rule_theme(&s.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), it));
    if let Some(ProgramItem::Song { song_id, .. }) = &payload.item {
        let row = s.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT song_key, copyright FROM song WHERE id = ?1", [song_id], |r| Ok((r.get::<_, Option<String>>(0)?, r.get::<_, Option<String>>(1)?))).ok();
        if let Some((key, copyright)) = row {
            payload.song_key = key;
            payload.song_copyright = copyright.filter(|c| !c.trim().is_empty());
        }
    }
    if let Some(ProgramItem::Media { media_id, .. }) = &payload.item {
        payload.media = wp_core::media::get(&s.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &s.profile_dir().join("media"), *media_id).ok();
    }
    let _ = payload.state.save(&s.profile_dir().join("state.json"));
    // the live item itself, for picking up after a crash (its place in the service may move)
    if let Ok(j) = serde_json::to_vec(&payload.item) {
        let _ = std::fs::write(s.profile_dir().join("live_item.json"), j);
    }
    let _ = app.emit("live-state", payload);
    // phones and the browser stage display get the same change
    let r = s.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().map(|x| x.remote.clone());
    if let Some(r) = r {
        r.publish();
    }
}

#[tauri::command(async)]
fn search_songs(st: State<'_, AppState>, query: String) -> Res<Vec<library::SongHit>> {
    library::search_songs(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &query, 60).map_err(err)
}

#[tauri::command(async)]
fn preview_song(st: State<'_, AppState>, song_id: i64, title: String, langs: Option<Vec<String>>) -> Res<Vec<Slide>> {
    let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    build_slides(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &ProgramItem::Song { song_id, title, theme_id: None, lyrics: None, langs }, &live).map(|r| r.0)
}

/// Any item's slides as Go live would make them (a song with its own words and languages).
#[tauri::command(async)]
fn preview_item(st: State<'_, AppState>, item: ProgramItem) -> Res<Vec<Slide>> {
    let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    build_slides(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &item, &live).map(|r| r.0)
}

/// A choice of languages for a song in three or more is kept: the next such songs with
/// those languages go up the same way.
fn remember_lang_pick(conn: &rusqlite::Connection, song_id: i64, lyrics: Option<&[wp_core::songs::Lyric]>, langs: Option<&[String]>) {
    let Some(langs) = langs.filter(|l| !l.is_empty()) else { return };
    let have = match lyrics {
        Some(l) if !l.is_empty() => l.iter().map(|x| x.lang.clone()).collect(),
        _ => library::song_langs(conn, song_id).unwrap_or_default(),
    };
    if have.len() >= 3 {
        let _ = conn.execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('song_lang_pick', ?1)", [serde_json::to_string(langs).unwrap_or_default()]);
    }
}

/// Preview's choice of languages for a song: kept for the next songs (see above).
#[tauri::command(async)]
fn remember_song_langs(st: State<'_, AppState>, song_id: i64, langs: Vec<String>) {
    remember_lang_pick(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), song_id, None, Some(&langs));
}

/// The live song's languages, in order (the Live switch): the words stay where they are.
#[tauri::command(async)]
fn set_live_langs(app: AppHandle, st: State<'_, AppState>, langs: Option<Vec<String>>) -> Res<LiveState> {
    let mut next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let item = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let Some(ProgramItem::Song { song_id, title, theme_id, lyrics, .. }) = item else { return Ok(next) };
    let langs = langs.filter(|l| !l.is_empty());
    remember_lang_pick(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), song_id, lyrics.as_deref(), langs.as_deref());
    let item = ProgramItem::Song { song_id, title, theme_id, lyrics, langs };
    let (slides, caption) = build_slides(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &item, &next)?;
    if let Some(pos) = next.position {
        next.slide_idx = splitter::find(&slides, pos);
    }
    *st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = slides;
    *st.caption.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = caption;
    *st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(item);
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

#[tauri::command(async)]
fn bible_versions(st: State<'_, AppState>) -> Res<Vec<library::Version>> {
    library::versions(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn preview_scripture(st: State<'_, AppState>, reference: String, versions: Vec<String>) -> Res<(Vec<Slide>, Option<String>)> {
    let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    build_slides(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &ProgramItem::Scripture { reference, versions, theme_id: None }, &live)
}

/// The chapter before or after a passage (Preview's flow from chapter to chapter).
#[tauri::command(async)]
fn scripture_neighbour(st: State<'_, AppState>, reference: String, version: String, delta: i64) -> Res<Option<String>> {
    wp_core::library::neighbour_chapter(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &reference, &version, delta).map_err(err)
}

/// Sends an item to air at a slide.
#[tauri::command(async)]
fn go_live(app: AppHandle, st: State<'_, AppState>, item: ProgramItem, slide_idx: usize) -> Res<LiveState> {
    // from Blank, Logo, Clear or a restart, Go live shows the new item (as EasyWorship does)
    let live0 = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let (slides, caption) = build_slides(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &item, &live0)?;
    // a song's languages, in the log: where a second language goes missing is then plain
    if let ProgramItem::Song { song_id, title, .. } = &item {
        let langs = library::song_langs(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), *song_id).unwrap_or_default();
        let with_second = slides.iter().filter(|s| !s.second.is_empty()).count();
        applog::write("LIVE", &format!("song \"{title}\": languages {:?}, showing {:?}, second-language lines on {with_second} of {} slides", langs, live0.lang_mode, slides.len()));
    }
    let idx = slide_idx.min(slides.len().saturating_sub(1));
    let pos = slides.get(idx).map(splitter::position_of);
    let mut next = live0.apply(Command::GoLive { item_idx: 0, slide_idx: idx, position: pos });
    // the live video's clock starts now (the Live bar's time runs from here)
    next.media_since_ms = unix_ms();
    next.slide_since_ms = cues::now_ms();
    // Go live is the operator's deliberate "show this": outputs held black after being
    // rebuilt come back with it
    st.held.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
    // a different song starts in its written key on the stage view
    let same = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().map_or(false, |cur| serde_json::to_value(cur).ok() == serde_json::to_value(&item).ok());
    if !same {
        next.transpose = 0;
        // the operator's quick text change was for the previous item only
        next.text_scale = 1.0;
        next.text_shift = 0.0;
    }
    if let ProgramItem::Announcement { presentation_id, .. } = &item {
        if let Ok(d) = wp_core::announcements::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), *presentation_id) {
            let durations_ms = wp_core::announcements::durations_ms(&d);
            if !durations_ms.is_empty() {
                next.auto = Some(wp_core::live::AutoAdvance { durations_ms, looping: d.looping, paused: false });
            }
        }
    }
    if let ProgramItem::Song { song_id, .. } = &item {
        let sid = *st.schedule_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let _ = wp_core::options::log_song_use(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), sid, *song_id);
    }
    let kind = serde_json::to_value(&item).ok().and_then(|v| v.get("kind").and_then(|k| k.as_str()).map(str::to_string)).unwrap_or_default();
    // release the music lock before possibly starting the player (which takes it)
    let told = {
        let g = st.music.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        g.as_ref().map(|m| m.send(wp_audio::rodio_backend::Cmd::GoLive(kind.clone()))).is_some()
    };
    if !told && kind == "announcement" {
        music::autostart_for_announcements(&st);
    }
    *st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(item);
    *st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = slides;
    *st.caption.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = caption;
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// Moves within the live item: absolute index, or +1 / -1 via `delta`.
#[tauri::command(async)]
fn show_slide(app: AppHandle, st: State<'_, AppState>, slide_idx: Option<usize>, delta: Option<i64>) -> Res<LiveState> {
    let n = st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner).len();
    if n == 0 {
        return Err("Nothing is live. Send an item to Live first.".into());
    }
    // behind Blank or Logo the slide still changes; the screens show it on Resume
    let cur = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    // EasyWorship: past the last verse of a chapter the next chapter follows (and back)
    if let (None, Some(d)) = (slide_idx, delta) {
        let at_edge = (d > 0 && cur.slide_idx + 1 >= n) || (d < 0 && cur.slide_idx == 0);
        let item = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
        if let (true, Some(ProgramItem::Scripture { reference, versions, theme_id })) = (at_edge, item) {
            let first = versions.first().cloned().unwrap_or_default();
            let near = wp_core::library::neighbour_chapter(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &reference, &first, d).unwrap_or(None);
            if let Some(reference) = near {
                let item = ProgramItem::Scripture { reference, versions, theme_id };
                let (slides, caption) = build_slides(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &item, &cur)?;
                if !slides.is_empty() {
                    let idx = if d > 0 { 0 } else { slides.len() - 1 };
                    *st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = slides;
                    *st.caption.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = caption;
                    *st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(item);
                    let next = show_at(&st, &cur, idx);
                    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
                    broadcast(&app, &st);
                    return Ok(next);
                }
            }
        }
    }
    let idx = match (slide_idx, delta) {
        (Some(i), _) => i.min(n - 1),
        (None, Some(d)) => (cur.slide_idx as i64 + d).clamp(0, n as i64 - 1) as usize,
        _ => cur.slide_idx,
    };
    let next = show_at(&st, &cur, idx);
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// Moves to a slide: restarts its timer and counts a return to the repeated section.
fn show_at(st: &AppState, cur: &LiveState, idx: usize) -> LiveState {
    let slides = st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let pos = slides.get(idx).map(splitter::position_of);
    let mut next = cur.apply(Command::Show { slide_idx: idx, position: pos });
    next.slide_since_ms = cues::now_ms();
    if let (Some(r), Some(new), old) = (next.repeat.as_mut(), slides.get(idx), slides.get(cur.slide_idx)) {
        // entering the section's first slide from elsewhere (or jumping back into it)
        let entering = new.label == r.label && old.map_or(true, |o| o.label != r.label || o.occurrence != new.occurrence || idx < cur.slide_idx);
        let first_of_section = idx == 0 || slides.get(idx - 1).map_or(true, |p| p.label != new.label || p.occurrence != new.occurrence);
        if entering && first_of_section {
            r.done += 1;
        }
    }
    next
}

#[tauri::command(async)]
fn set_mode(app: AppHandle, st: State<'_, AppState>, mode: Mode) -> Res<LiveState> {
    let next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).apply(Command::SetMode { mode });
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// Changes lines per slide or language mode and re-splits the live item,
/// keeping the same words on screen.
#[tauri::command(async)]
fn set_layout(app: AppHandle, st: State<'_, AppState>, lines: Option<u8>, lang_mode: Option<LangMode>) -> Res<LiveState> {
    let mut next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    if let Some(l) = lines {
        next = next.apply(Command::SetLinesPerSlide { lines: l });
    }
    if let Some(m) = lang_mode {
        next = next.apply(Command::SetLangMode { lang_mode: m });
    }
    let item = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    if let Some(item) = item {
        let (slides, caption) = build_slides(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &item, &next)?;
        if let Some(pos) = next.position {
            next.slide_idx = splitter::find(&slides, pos);
        }
        *st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = slides;
        *st.caption.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = caption;
    }
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

#[tauri::command(async)]
fn undo_go_live(app: AppHandle, st: State<'_, AppState>) -> Res<LiveState> {
    let next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).apply(Command::UndoGoLive);
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// Re-sends the current state; used by an output window when it (re)connects.
#[tauri::command(async)]
fn resync(app: AppHandle, st: State<'_, AppState>) {
    broadcast(&app, &st);
}

#[derive(Serialize)]
struct Display {
    index: usize,
    name: String,
    width: u32,
    height: u32,
    x: i32,
    y: i32,
    primary: bool,
}

/// Async on purpose: asking Windows for the monitors from the main thread can freeze the app.
#[tauri::command]
async fn list_displays(app: AppHandle) -> Res<Vec<Display>> {
    let primary = app.primary_monitor().map_err(err)?.and_then(|m| m.name().cloned());
    Ok(app
        .available_monitors()
        .map_err(err)?
        .iter()
        .enumerate()
        .map(|(i, m)| Display {
            index: i,
            name: m.name().cloned().unwrap_or_else(|| format!("Display {}", i + 1)),
            width: m.size().width,
            height: m.size().height,
            x: m.position().x,
            y: m.position().y,
            primary: m.name().cloned() == primary,
        })
        .collect())
}

/// Opens (or moves) an output window full-screen on a display. Async on purpose:
/// building a window inside a synchronous command deadlocks on Windows. With no display
/// it opens in a normal window on the control screen, so there is always a picture.
#[tauri::command]
async fn open_output(app: AppHandle, st: State<'_, AppState>, role: String, display_index: Option<usize>) -> Res<()> {
    // read the settings in their own statements: inside an `if let`, the database would
    // stay locked for the whole block (and saving below would wait for it forever)
    let ndi = wp_core::options::output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &role).ok().and_then(|c| c.ndi);
    if let Some(f) = ndi {
        // already being sent: opening it again must not interrupt whoever receives it
        if st.ndi.name_of(&format!("out-{role}")).is_none() {
            start_ndi_output(&app, &role, f)?;
        }
        return Ok(());
    }
    // remember the monitor by index and name, so it is found again next time
    let cfg = wp_core::options::output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &role);
    if let Ok(mut c) = cfg {
        let name = display_index.and_then(|i| app.available_monitors().ok().and_then(|m| m.get(i).and_then(|m| m.name().cloned())));
        c.display_index = display_index;
        c.display_name = name;
        let _ = wp_core::options::save_output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &c);
    }
    st.outputs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role.clone(), display_index);
    st.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role.clone(), (Instant::now(), 0));
    build_output(&app, &role, display_index)
}

fn build_output(app: &AppHandle, role: &str, display_index: Option<usize>) -> Res<()> {
    let st = app.state::<AppState>();
    // one build at a time per output: startup, Output setup, Identify and the watchdog
    // could otherwise race and collide on the window's name
    if !st.building.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role.to_string()) {
        return Ok(());
    }
    let r = build_output_now(app, role, display_index);
    st.born.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role.to_string(), Instant::now());
    st.seen.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(role);
    st.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role.to_string(), (Instant::now(), 0));
    st.building.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(role);
    r
}

fn build_output_now(app: &AppHandle, role: &str, display_index: Option<usize>) -> Res<()> {
    let label = format!("output-{role}");
    // the output's saved options: custom position and size, alpha channel
    let cfg = app.try_state::<AppState>().and_then(|st| wp_core::options::output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), role).ok());
    let alpha_wanted = cfg.as_ref().map_or(false, |c| c.alpha);
    if let Some(w) = app.get_webview_window(&label) {
        // a window that is still there is moved and redrawn rather than replaced
        // (transparency is fixed when a window is made, so changing it needs a new one)
        let made_alpha = OUTPUT_ALPHA.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(role).copied().unwrap_or(false);
        if made_alpha == alpha_wanted && w.is_visible().is_ok() {
            if let Some(m) = display_index.and_then(|i| app.available_monitors().ok()?.into_iter().nth(i)) {
                let p = m.position();
                let custom = cfg.as_ref().and_then(|c| c.custom);
                let want = custom.map_or((p.x, p.y, m.size().width, m.size().height), |r| (p.x + r.x, p.y + r.y, r.w, r.h));
                // where it belongs already: leaving full screen and coming back is a flash
                if !calm::is_at(&w, want) {
                    let _ = w.set_fullscreen(false);
                    let _ = w.set_position(tauri::PhysicalPosition::new(want.0, want.1));
                    let _ = w.set_size(tauri::PhysicalSize::new(want.2, want.3));
                    if custom.is_none() {
                        let _ = w.set_fullscreen(true);
                    }
                }
            }
            let _ = w.eval("location.reload()");
            return Ok(());
        }
        let _ = w.destroy();
        // destroying finishes a moment later on Windows; wait until the name is free
        let t = Instant::now();
        while app.get_webview_window(&label).is_some() && t.elapsed() < Duration::from_secs(5) {
            std::thread::sleep(Duration::from_millis(50));
        }
        if app.get_webview_window(&label).is_some() {
            return Err("The previous output window did not close. Try again in a moment.".into());
        }
    }
    OUTPUT_ALPHA.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role.to_string(), alpha_wanted);
    let alpha = cfg.as_ref().map_or(false, |c| c.alpha);
    let custom = cfg.as_ref().and_then(|c| c.custom);
    let monitors = app.available_monitors().map_err(err)?;
    let mut b = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(format!("index.html#/output/{role}").into()))
            .additional_browser_args(BROWSER_ARGS)
        .title(format!("Worship Presenter – {role} output"))
        .decorations(false)
        .resizable(true)
        .focused(false)
        .transparent(alpha)
        .skip_taskbar(true);
    // black from its first moment (it was white until its page had loaded)
    if !alpha {
        b = b.background_color(calm::BLACK);
    }
    // A chosen display that is not there is not replaced by the operator's screen.
    if let Some(i) = display_index {
        if monitors.get(i).is_none() {
            return Err(format!("Display {} is not connected.", i + 1));
        }
    }
    match display_index.and_then(|i| monitors.get(i)) {
        Some(m) => {
            let scale = m.scale_factor();
            let pos = m.position().to_logical::<f64>(scale);
            let size = m.size().to_logical::<f64>(scale);
            // on the operator's own display it opens behind the app, not over it
            let desk = app.get_webview_window("main");
            let shared = desk.as_ref().filter(|d| d.is_visible().unwrap_or(false) && !d.is_minimized().unwrap_or(false)).filter(|d| d.current_monitor().ok().flatten().is_some_and(|d| d.position() == m.position()));
            let typing = desk.as_ref().filter(|d| d.is_focused().unwrap_or(false));
            if let Some(d) = shared {
                let _ = d.set_always_on_top(true);
            }
            b = b.position(pos.x, pos.y).inner_size(size.width, size.height).always_on_top(shared.is_none());
            let built = b.build().map_err(err);
            let w = match built {
                Ok(w) => w,
                Err(e) => {
                    if let Some(d) = shared {
                        let _ = d.set_always_on_top(false);
                    }
                    return Err(e);
                }
            };
            // exactly there, whatever the scales of the monitors
            let _ = w.set_position(*m.position());
            let _ = w.set_size(*m.size());
            let placed = match custom {
                // EasyWorship's Output Position: pixels from the monitor's top-left corner
                Some(r) => {
                    let p = m.position();
                    w.set_position(tauri::PhysicalPosition::new(p.x + r.x, p.y + r.y)).and_then(|()| w.set_size(tauri::PhysicalSize::new(r.w, r.h)))
                }
                None => w.set_fullscreen(true),
            };
            // going full screen takes the keyboard: it goes back to the operator at once
            if let Some(d) = typing {
                let _ = d.set_focus();
            }
            if let Some(d) = shared {
                let _ = d.set_always_on_top(false);
            }
            placed.map_err(err)?;
        }
        // The operator chose "window on this screen".
        None => {
            b.inner_size(960.0, 540.0).decorations(true).skip_taskbar(false).build().map_err(err)?;
        }
    }
    stack_outputs(app);
    Ok(())
}

/// Outputs stay above other programs, except where the operator's own window is on the
/// same display: there the operator's window can go above them (a laptop with one screen,
/// or the app dragged onto the projector), and is not hidden under a full-screen output.
pub(crate) fn stack_outputs(app: &AppHandle) {
    let Some(main) = app.get_webview_window("main") else { return };
    let here = |w: &tauri::WebviewWindow| w.current_monitor().ok().flatten().map(|m| (m.position().x, m.position().y));
    let operator = if main.is_minimized().unwrap_or(false) { None } else { here(&main) };
    // from the bottom up: each window put on top goes above those before it
    let height = |l: &str| if l == web_page::OVER { 2 } else { u8::from(l == web_page::LABEL) };
    let mut all: Vec<_> = app.webview_windows().into_iter().collect();
    all.sort_by_key(|(l, _)| height(l));
    for (label, w) in all {
        // outputs, a web page over the main screen, and Identify; not the NDI senders
        let shown = (label.starts_with("output-") && !label.starts_with("output-ndi-")) || label == web_page::LABEL;
        if !shown {
            continue;
        }
        let shared = operator.is_some() && here(&w) == operator;
        let _ = w.set_always_on_top(!shared);
    }
}

/// Whether each output window was made transparent (fixed when the window is made).
static OUTPUT_ALPHA: std::sync::LazyLock<Mutex<HashMap<String, bool>>> = std::sync::LazyLock::new(|| Mutex::new(HashMap::new()));

/// The operator's Resume for one output that came back after being lost.
#[tauri::command(async)]
fn release_output(app: AppHandle, st: State<'_, AppState>, role: String) {
    st.held.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(&role);
    broadcast(&app, &st);
}

/// Called by each output on every state and heartbeat it renders.
#[tauri::command(async)]
fn output_ack(st: State<'_, AppState>, role: String, revision: u64) {
    st.seen.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role.clone());
    st.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role, (Instant::now(), revision));
}

#[derive(Serialize)]
struct OutputStatus {
    role: String,
    display_index: Option<usize>,
    /// Revision the output last drew, and seconds since it last answered.
    revision: u64,
    silent_secs: f32,
}

#[tauri::command(async)]
fn output_status(st: State<'_, AppState>) -> Vec<OutputStatus> {
    let acks = st.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    st.outputs
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .iter()
        .map(|(role, d)| {
            let (t, rev) = acks.get(role).copied().unwrap_or((Instant::now(), 0));
            OutputStatus { role: role.clone(), display_index: *d, revision: rev, silent_secs: t.elapsed().as_secs_f32() }
        })
        .collect()
}

/// Everything the service window keeps an eye on, in one request (it used to ask four
/// times a second or more, separately).
#[derive(Serialize)]
struct StatusAll {
    outputs: Vec<OutputStatus>,
    speech: speech::SpeechStatus,
    stream: stream::StreamStatus,
    notes: Vec<PulpitNote>,
}

#[tauri::command(async)]
fn status_all(app: AppHandle, st: State<'_, AppState>, known_lines: Option<usize>) -> StatusAll {
    static FIRST: std::sync::Once = std::sync::Once::new();
    FIRST.call_once(|| applog::write("START", "the service window is following the outputs (one status request)"));
    StatusAll { outputs: output_status(st.clone()), speech: speech::speech_status(st.clone(), known_lines), stream: stream::stream_status(app, st.clone()), notes: pulpit_notes(st) }
}

#[tauri::command(async)]
fn close_output(app: AppHandle, st: State<'_, AppState>, role: String) {
    st.outputs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(&role);
    st.held.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(&role);
    st.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(&role);
    if let Some(w) = app.get_webview_window(&format!("output-{role}")) {
        let _ = w.destroy();
    }
    stop_ndi_output(&app, &role);
}

/// All screens off (projector, alternate, stage windows and NDI streams), remembering
/// which were on; or back on, exactly those.
#[tauri::command(async)]
fn screens_power(app: AppHandle, st: State<'_, AppState>, on: bool) -> Res<bool> {
    if !on {
        if st.screens_off.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some() {
            return Ok(false);
        }
        let windows: Vec<(String, Option<usize>)> = st.outputs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().map(|(r, d)| (r.clone(), *d)).collect();
        let ndi: Vec<String> = st.ndi.wanted.lock().unwrap_or_else(std::sync::PoisonError::into_inner).keys().cloned().collect();
        for (role, _) in &windows {
            close_output(app.clone(), st.clone(), role.clone());
        }
        for role in &ndi {
            stop_ndi_output(&app, role);
        }
        applog::write("SCREENS", &format!("off ({} windows, {} NDI)", windows.len(), ndi.len()));
        *st.screens_off.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some((windows, ndi));
        web_page::follow(&app, &st);
        return Ok(false);
    }
    let Some((windows, ndi)) = st.screens_off.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take() else { return Ok(true) };
    for (role, display) in windows {
        // back on the list of open screens first: without this the window projected but
        // the app said no screen was connected, and the watchdog never looked after it
        st.outputs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role.clone(), display);
        st.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role.clone(), (Instant::now(), 0));
        st.held.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(&role);
        let _ = build_output(&app, &role, display);
    }
    // the screens draw what is live now, not what was live when they went off
    broadcast(&app, &st);
    for role in ndi {
        let f = wp_core::options::output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &role).ok().and_then(|c| c.ndi);
        if let Some(f) = f {
            let _ = start_ndi_output(&app, &role, f);
        }
    }
    applog::write("SCREENS", "on");
    web_page::follow(&app, &st);
    Ok(true)
}

/// The screen canvas's starting arrangements.
#[tauri::command(async)]
fn canvas_templates() -> Vec<wp_core::canvas::Template> {
    wp_core::canvas::templates()
}

#[tauri::command(async)]
fn screens_are_on(st: State<'_, AppState>) -> bool {
    st.screens_off.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_none()
}

// ---------- service orders ----------

#[tauri::command(async)]
fn list_schedules(st: State<'_, AppState>) -> Res<Vec<wp_core::schedule::Summary>> {
    wp_core::schedule::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn open_schedule(st: State<'_, AppState>, id: i64) -> Res<wp_core::schedule::Schedule> {
    let s = wp_core::schedule::load(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)?;
    *st.schedule_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(id);
    let _ = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('last_schedule', ?1)", [id.to_string()]);
    Ok(s)
}

/// Creates a service order, optionally filled from a template, and opens it.
#[tauri::command(async)]
fn new_schedule(st: State<'_, AppState>, name: String, service_date: Option<String>, template: bool, from_template: Option<i64>) -> Res<wp_core::schedule::Schedule> {
    let id = {
        let c = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        match from_template {
            Some(t) => wp_core::schedule::from_template(&c, t, &name, service_date.as_deref()),
            None => wp_core::schedule::create(&c, &name, service_date.as_deref(), template),
        }
        .map_err(err)?
    };
    open_schedule(st, id)
}

/// Auto-save: the control window calls this on every change to the order.
#[tauri::command(async)]
fn save_schedule(st: State<'_, AppState>, id: i64, items: Vec<wp_core::schedule::Item>, plan: Option<Vec<Option<u32>>>, autos: Option<Vec<Option<wp_core::schedule::Auto>>>) -> Res<()> {
    wp_core::schedule::save_items_noted(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, &items, plan.as_deref().unwrap_or(&[]), autos.as_deref().unwrap_or(&[])).map_err(err)
}

#[tauri::command(async)]
fn rename_schedule(st: State<'_, AppState>, id: i64, name: String, service_date: Option<String>, template: bool) -> Res<()> {
    wp_core::schedule::rename(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, &name, service_date.as_deref(), template).map_err(err)
}

#[tauri::command(async)]
fn delete_schedule(st: State<'_, AppState>, id: i64) -> Res<()> {
    let mut cur = st.schedule_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if *cur == Some(id) {
        *cur = None;
    }
    wp_core::schedule::delete(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)
}

/// The schedule that was open when the app last closed (power-cut recovery).
#[tauri::command(async)]
fn last_schedule(st: State<'_, AppState>) -> Option<i64> {
    st.db
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .query_row("SELECT value FROM setting WHERE key = 'last_schedule'", [], |r| r.get::<_, String>(0))
        .ok()
        .and_then(|v| v.parse().ok())
}

/// Imports into a scratch library and reports what would happen; writes nothing.
#[tauri::command]
async fn import_review(app: AppHandle, kind: String, path: String, code: Option<String>) -> Res<wp_core::import::review::Review> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        guard(|| wp_core::import::review::review(&conn, &kind, std::path::Path::new(&path), code.as_deref()))?.map_err(err)
    })
    .await
    .map_err(err)?
}

/// Song files (OpenLyrics, OpenSong, ProPresenter, SongSelect, ChordPro, text): review.
#[tauri::command]
async fn song_files_review(app: AppHandle, paths: Vec<String>) -> Res<wp_core::import::review::Review> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        guard(|| wp_core::import::songfiles::review(&conn, &paths))?.map_err(err)
    })
    .await
    .map_err(err)?
}

#[tauri::command]
async fn song_files_import(app: AppHandle, paths: Vec<String>, skip: Option<Vec<String>>) -> Res<wp_core::import::Report> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let job = progress::Job::new("Making a backup first…");
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        wp_core::backup::create(&conn, &st.backups(), "before-import").map_err(err)?;
        job.says(&format!("Importing {} song files…", paths.len()));
        let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
        let skip: Option<std::collections::HashSet<String>> = skip.map(|v| v.iter().map(|t| t.trim().to_lowercase()).collect());
        guard(|| wp_core::import::songfiles::import(&conn, &paths, skip.as_ref()))?.map_err(err)
    })
    .await
    .map_err(err)?
}

/// Imports a library file chosen in the Import screen and returns the counts.
/// Runs a file parser so that a damaged or hostile file that makes it panic is
/// reported, not a crash. Locks must be taken outside `f` (so they are not poisoned).
fn guard<T>(f: impl FnOnce() -> T) -> Res<T> {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)).map_err(|_| "The file could not be read: it is damaged or not what it seems to be. Nothing was changed.".to_string())
}

/// Runs off the main thread so outputs keep drawing during a long import.
#[tauri::command]
async fn import_file(app: AppHandle, kind: String, path: String, code: Option<String>, skip: Option<Vec<String>>) -> Res<wp_core::import::Report> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let job = progress::Job::new("Making a backup first…");
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        wp_core::backup::create(&conn, &st.backups(), "before-import").map_err(err)?;
        job.says(if kind == "ew-songs" { "Importing the songs…" } else { "Importing the Bible…" });
        let p = PathBuf::from(&path);
        if !["ewb", "bibleshow", "ew-songs"].contains(&kind.as_str()) {
            return Err(format!("Unknown import type {kind}"));
        }
        let r = guard(|| match kind.as_str() {
            "ewb" => wp_core::import::ewb::import(&conn, &p, code.as_deref()),
            "bibleshow" => wp_core::import::bibleshow::import_file(&conn, &p, code.as_deref()),
            "ew-songs" => {
                // `path` is the EasyWorship folder holding Songs.db and SongWords.db
                let name = p.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_else(|| "EasyWorship songs".into());
                let skip: Option<std::collections::HashSet<String>> = skip.map(|v| v.iter().map(|t| t.trim().to_lowercase()).collect());
                wp_core::import::ew_songs::import_filtered(&conn, &p.join("Songs.db"), &p.join("SongWords.db"), &name, skip.as_ref())
            }
            _ => unreachable!(),
        })?;
        r.map_err(|e| match e {
            // two Bibles with the same short code: tell the operator what to do
            wp_core::Error::Db(ref d) if d.to_string().contains("UNIQUE") => {
                "A Bible with this short code is already in the library. Give this one a different code.".to_string()
            }
            e => e.to_string(),
        })
    })
    .await
    .map_err(err)?
}

// ---------- song editor ----------

#[tauri::command(async)]
fn get_song(st: State<'_, AppState>, id: i64) -> Res<wp_core::songs::SongDoc> {
    wp_core::songs::load(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)
}

/// Slides for the editor's live preview, without saving.
#[tauri::command(async)]
fn preview_song_doc(st: State<'_, AppState>, doc: wp_core::songs::SongDoc) -> Res<Vec<Slide>> {
    let lines = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).lines_per_slide;
    wp_core::songs::preview(&doc, lines).map_err(err)
}

/// Saves to the library. Never changes the screens: if this song is live, the
/// result says so and the operator chooses "Update the screens" (brief §5).
#[derive(Serialize)]
struct SongSaved {
    id: i64,
    live: bool,
}

#[tauri::command(async)]
fn save_song(st: State<'_, AppState>, doc: wp_core::songs::SongDoc) -> Res<SongSaved> {
    let id = wp_core::songs::save(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &doc).map_err(err)?;
    let live = matches!(&*st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner), Some(ProgramItem::Song { song_id, .. }) if *song_id == id);
    Ok(SongSaved { id, live })
}

/// The operator's explicit "Update the screens" after editing the live song.
#[tauri::command(async)]
fn refresh_live_item(app: AppHandle, st: State<'_, AppState>, title: Option<String>) -> Res<()> {
    if let Some(ProgramItem::Song { title: shown, lyrics, .. }) = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_mut() {
        if let Some(t) = title {
            *shown = t;
        }
        // the library's words, now saved, in place of words kept for the service only
        *lyrics = None;
    }
    refresh_live(&app, &st);
    Ok(())
}

#[tauri::command(async)]
fn delete_song(st: State<'_, AppState>, id: i64) -> Res<()> {
    let live_is_this = matches!(&*st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner), Some(ProgramItem::Song { song_id, .. }) if *song_id == id);
    if live_is_this {
        return Err("This song is on the screens. Send something else live first, then delete it.".into());
    }
    wp_core::songs::delete(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)
}

// ---------- backups ----------

#[tauri::command(async)]
fn list_backups(st: State<'_, AppState>) -> Res<Vec<wp_core::backup::BackupInfo>> {
    wp_core::backup::list(&st.backups()).map_err(err)
}

#[tauri::command(async)]
fn backup_now(st: State<'_, AppState>) -> Res<wp_core::backup::BackupInfo> {
    let _job = progress::Job::new("Making a backup…");
    wp_core::backup::create(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.backups(), "manual").map_err(err)
}

/// What a backup file holds, shown before the operator confirms a restore.
#[tauri::command(async)]
fn inspect_backup(path: String) -> Res<wp_core::backup::Contents> {
    wp_core::backup::verify(std::path::Path::new(&path)).map_err(err)
}

/// Restores a backup. Returns the safety copy of the library it replaced.
#[tauri::command(async)]
fn restore_backup(app: AppHandle, st: State<'_, AppState>, path: String) -> Res<wp_core::backup::BackupInfo> {
    let _job = progress::Job::new("Restoring the backup…");
    let safety = {
        let mut conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        wp_core::backup::restore(&mut conn, std::path::Path::new(&path), &st.backups()).map_err(err)?
    };
    *st.schedule_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    *st.theme_rev.lock().unwrap_or_else(std::sync::PoisonError::into_inner) += 1;
    refresh_live(&app, &st);
    broadcast(&app, &st);
    let _ = app.emit("library-restored", ());
    Ok(safety)
}

/// Opens the backups folder in Explorer so backups can be copied to a USB stick.
#[tauri::command(async)]
fn backups_folder(st: State<'_, AppState>) -> Res<String> {
    let dir = st.backups();
    std::fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.to_string_lossy().into_owned())
}

// ---------- themes ----------

#[derive(Serialize)]
struct ActiveThemes {
    rev: u64,
    song: serde_json::Value,
    scripture: serde_json::Value,
    lower_third: serde_json::Value,
    /// the lower third's scripture layout, when it has one
    lower_reading: Option<serde_json::Value>,
    announcement: serde_json::Value,
}

/// The default theme of each kind, for outputs, Preview, Live and thumbnails.
#[tauri::command(async)]
fn active_themes(st: State<'_, AppState>) -> Res<ActiveThemes> {
    let c = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let k = |kind: &str| wp_core::themes::for_kind(&c, kind).map(wp_core::themes::light).map_err(err);
    // read the counter on its own: holding it while the database is used could
    // deadlock against code that holds the database and then reads the counter
    let rev = *st.theme_rev.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    Ok(ActiveThemes { rev, song: k("song")?, scripture: k("scripture")?, lower_third: k("lower_third")?, lower_reading: wp_core::themes::lower_reading(&c).map(wp_core::themes::light), announcement: k("announcement")? })
}

#[tauri::command(async)]
fn list_themes(st: State<'_, AppState>) -> Res<Vec<wp_core::themes::ThemeRow>> {
    let all = wp_core::themes::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)?;
    Ok(all.into_iter().map(|r| wp_core::themes::ThemeRow { theme: wp_core::themes::light(r.theme), ..r }).collect())
}

fn themes_changed(app: &AppHandle, st: &AppState) {
    *st.theme_rev.lock().unwrap_or_else(std::sync::PoisonError::into_inner) += 1;
    broadcast(app, st);
}

/// Saves a theme (new when id is None); outputs pick up the change at once.
// ---------- sync between church computers ----------

fn setting_of(st: &AppState, key: &str) -> Option<String> {
    st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT value FROM setting WHERE key = ?1", [key], |r| r.get::<_, String>(0)).ok().filter(|v| !v.is_empty())
}

fn computer_name() -> String {
    std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_else(|_| "this computer".into())
}

fn profile_name(st: &AppState) -> String {
    st.profile.lock().unwrap_or_else(std::sync::PoisonError::into_inner).0.clone()
}

/// Shares this computer's library into the shared folder.
fn sync_share(st: &AppState) -> Res<usize> {
    let folder = setting_of(st, "sync_folder").ok_or("Choose the shared folder first.")?;
    let n = wp_core::sync::share(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), std::path::Path::new(&folder), &profile_name(st), &computer_name()).map_err(err)?;
    let now = cues::now_ms().to_string();
    st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('sync_shared_ms', ?1)", [&now]).map_err(err)?;
    Ok(n)
}

/// Takes the shared library (a backup first; this computer's settings and outputs kept).
fn sync_take(app: &AppHandle, st: &AppState) -> Res<String> {
    let folder = setting_of(st, "sync_folder").ok_or("Choose the shared folder first.")?;
    let db_path = st.profile_dir().join("library.db");
    let mut g = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    wp_core::backup::create(&g, &st.backups(), "before-sync").map_err(err)?;
    let keep = wp_core::sync::local_rows(&g).map_err(err)?;
    // close the library file before it is replaced, then open the new one
    *g = rusqlite::Connection::open_in_memory().map_err(err)?;
    let taken = wp_core::sync::take(std::path::Path::new(&folder), &profile_name(st), &st.profile_dir().join("media"), &db_path);
    *g = wp_core::db::open(&db_path).map_err(err)?;
    let m = taken.map_err(err)?;
    wp_core::sync::restore_local_rows(&g, &keep).map_err(err)?;
    g.execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('sync_taken_ms', ?1)", [m.shared_ms.to_string()]).map_err(err)?;
    drop(g);
    let _ = app.emit("library-updated", &m.computer);
    Ok(m.computer)
}

#[derive(Serialize)]
struct SyncStatus {
    folder: Option<String>,
    role: Option<String>,
    shared_ms: Option<i64>,
    taken_ms: Option<i64>,
    /// An update waiting from another computer: (its name, when).
    waiting: Option<(String, i64)>,
    computer: String,
}

#[tauri::command(async)]
fn sync_status(st: State<'_, AppState>) -> SyncStatus {
    let folder = setting_of(&st, "sync_folder");
    let taken = setting_of(&st, "sync_taken_ms").and_then(|v| v.parse().ok());
    let waiting = folder.as_deref().and_then(|f| wp_core::sync::waiting(std::path::Path::new(f), &profile_name(&st), taken.unwrap_or(0))).filter(|m| m.computer != computer_name()).map(|m| (m.computer, m.shared_ms));
    SyncStatus { folder, role: setting_of(&st, "sync_role"), shared_ms: setting_of(&st, "sync_shared_ms").and_then(|v| v.parse().ok()), taken_ms: taken, waiting, computer: computer_name() }
}

#[tauri::command(async)]
fn sync_set(st: State<'_, AppState>, folder: Option<String>, role: Option<String>) -> Res<()> {
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    for (k, v) in [("sync_folder", folder), ("sync_role", role.filter(|r| r == "share" || r == "follow"))] {
        match v {
            Some(v) => conn.execute("INSERT OR REPLACE INTO setting (key, value) VALUES (?1, ?2)", [k, &v]).map_err(err)?,
            None => conn.execute("DELETE FROM setting WHERE key = ?1", [k]).map_err(err)?,
        };
    }
    Ok(())
}

#[tauri::command]
async fn sync_share_now(app: AppHandle) -> Res<usize> {
    tauri::async_runtime::spawn_blocking(move || sync_share(&app.state::<AppState>())).await.map_err(err)?
}

#[tauri::command]
async fn sync_take_now(app: AppHandle) -> Res<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        if st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some() && st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).mode == Mode::Live {
            return Err("Something is live: update after the service (or press Blank first).".into());
        }
        sync_take(&app, &st)
    })
    .await
    .map_err(err)?
}

/// Set when this build carries the update key (the updater is switched on); without it,
/// asking the updater crashes, so the update commands check this first.
static UPDATER_ON: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Adds a screen (as ProPresenter): a name and a look; returns its id.
#[tauri::command(async)]
fn output_add(app: AppHandle, st: State<'_, AppState>, name: String, look: String) -> Res<String> {
    let role = wp_core::options::add_output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &name, &look).map_err(err)?;
    use tauri::Emitter;
    let _ = app.emit("output-config-changed", role.clone());
    Ok(role)
}

/// Removes an added screen (closing it first).
#[tauri::command(async)]
fn output_remove(app: AppHandle, st: State<'_, AppState>, role: String) -> Res<()> {
    close_output(app.clone(), st.clone(), role.clone());
    wp_core::options::remove_output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &role).map_err(err)
}

/// Creeds and prayers into the library (a "Creeds and prayers" collection): (added, already there).
#[tauri::command(async)]
fn liturgy_add(app: AppHandle, st: State<'_, AppState>) -> Res<(usize, usize)> {
    let r = wp_core::liturgy::add(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)?;
    use tauri::Emitter;
    let _ = app.emit("library-restored", ());
    Ok(r)
}

/// What was on the screens when the last session ended abnormally (a power cut).
#[derive(Debug, Clone, PartialEq, Serialize)]
struct Recovery {
    schedule_id: Option<i64>,
    item_idx: usize,
    slide_idx: usize,
    /// live, logo or clear: as it was on the screens
    mode: Mode,
    /// Seconds between the last change on the screens and this start: a crash in the
    /// middle of a service comes back on its own; the next morning, the operator is asked.
    age_secs: u64,
    /// What was live (saved with each change); None from an older version.
    item: Option<ProgramItem>,
}
static RECOVERY: Mutex<Option<Recovery>> = Mutex::new(None);
static RUNNING_FLAG: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

/// Something to pick up again: the last session did not close normally and the screens were
/// showing an item (not blank).
fn recovery_from(marker_left: bool, saved_state: Option<&[u8]>, age_secs: u64) -> Option<Recovery> {
    if !marker_left {
        return None;
    }
    let prev: LiveState = serde_json::from_slice(saved_state?).ok()?;
    let item_idx = prev.item_idx?;
    if prev.mode == Mode::Blank {
        return None;
    }
    Some(Recovery { schedule_id: prev.schedule_id, item_idx, slide_idx: prev.slide_idx, mode: prev.mode, age_secs, item: None })
}

/// The screens the running marker lists as open ("open:main,stage").
fn open_screens_in(marker: &str) -> Vec<String> {
    marker.lines().find_map(|l| l.strip_prefix("open:")).map(|l| l.split(',').filter(|r| !r.trim().is_empty()).map(|r| r.trim().to_string()).collect()).unwrap_or_default()
}

/// After a power cut: where the service was (once), for "Pick up where you were".
#[tauri::command]
fn recovery_info() -> Option<Recovery> {
    RECOVERY.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()
}

#[tauri::command]
fn recovery_dismiss() {
    *RECOVERY.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
}

/// Whether this build can update itself (it carries the update key).
#[tauri::command]
fn updates_on() -> bool {
    UPDATER_ON.load(std::sync::atomic::Ordering::Relaxed)
}

#[derive(Serialize)]
struct UpdateInfo {
    version: String,
    notes: Option<String>,
}

/// Why looking for an update failed, in the operator's words (the exact error goes to the log).
fn update_problem(e: &tauri_plugin_updater::Error) -> String {
    use tauri_plugin_updater::Error as E;
    match e {
        // the newest release has no update file: its installer is still being built
        E::ReleaseNotFound | E::TargetNotFound(_) | E::TargetsNotFound(_) => "The newest version is not ready to install yet. Try again in an hour or two.".into(),
        E::Reqwest(r) if r.is_connect() || r.is_timeout() => "No answer from the internet. Check this computer's connection, then try again.".into(),
        _ => format!("Could not check for updates ({e})."),
    }
}

/// Is a newer Worship Presenter published? (None: up to date.)
#[tauri::command]
async fn update_check(app: AppHandle) -> Res<Option<UpdateInfo>> {
    use tauri_plugin_updater::UpdaterExt;
    if !UPDATER_ON.load(std::sync::atomic::Ordering::Relaxed) {
        return Err("Automatic updates are not set up in this build.".into());
    }
    let updater = app.updater().map_err(|_| "Automatic updates are not set up in this build.".to_string())?;
    let u = updater.check().await.map_err(|e| {
        applog::write("UPDATE", &format!("the check failed: {e}"));
        update_problem(&e)
    })?;
    applog::write("UPDATE", &u.as_ref().map_or("up to date".to_string(), |u| format!("{} is available (this is {})", u.version, u.current_version)));
    Ok(u.map(|u| UpdateInfo { version: u.version.clone(), notes: u.body.clone() }))
}

/// Downloads the update, checks its signature, installs it and restarts.
#[tauri::command]
async fn update_install(app: AppHandle, st: State<'_, AppState>) -> Res<()> {
    use tauri_plugin_updater::UpdaterExt;
    if !UPDATER_ON.load(std::sync::atomic::Ordering::Relaxed) {
        return Err("Automatic updates are not set up in this build.".into());
    }
    if st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some() && st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).mode == Mode::Live {
        return Err("Something is live: install the update after the service.".into());
    }
    // Windows closes the app at once to install, without its normal goodbye: take the
    // "still running" marker away first, or the new version thinks the old one crashed
    let h = app.clone();
    let updater = app
        .updater_builder()
        .on_before_exit(move || {
            remote::save_phones(&h.state::<AppState>());
            if let Some(f) = RUNNING_FLAG.get() {
                let _ = std::fs::remove_file(f);
            }
        })
        .build()
        .map_err(err)?;
    let u = updater.check().await.map_err(|e| update_problem(&e))?.ok_or("Already up to date.")?;
    applog::write("UPDATE", &format!("installing {}", u.version));
    let job = progress::Job::new(&format!("Downloading Worship Presenter {}", u.version));
    let got = std::sync::atomic::AtomicU64::new(0);
    u.download_and_install(
        |n, total| {
            let g = got.fetch_add(n as u64, std::sync::atomic::Ordering::Relaxed) + n as u64;
            job.at(g, total.unwrap_or(0));
        },
        || job.says("Installing the update…"),
    )
    .await
    .map_err(|e| {
        applog::write("UPDATE", &format!("not installed: {e}"));
        // still running after all (e.g. "No" to Windows' question): the marker comes back
        if let Some(f) = RUNNING_FLAG.get().filter(|f| !f.exists()) {
            let _ = std::fs::write(f, format!("{:?}", std::time::SystemTime::now()));
        }
        format!("The update could not be installed ({e}).")
    })?;
    only_one::leave();
    app.restart();
}

/// An error from a window (the interface), for the log.
#[tauri::command(async)]
fn log_error(window: String, text: String) {
    applog::write("ERROR", &format!("[{window}] {text}"));
}

/// Opens the folder with the log files.
#[tauri::command(async)]
fn open_logs() -> Res<()> {
    let dir = applog::dir().ok_or("No log folder yet.")?;
    let r = if cfg!(windows) {
        std::process::Command::new("explorer").arg(&dir).spawn()
    } else if cfg!(target_os = "macos") {
        std::process::Command::new("open").arg(&dir).spawn()
    } else {
        std::process::Command::new("xdg-open").arg(&dir).spawn()
    };
    r.map(drop).map_err(|e| format!("The folder could not be opened ({e})."))
}

/// A report to paste into a message: version, system, outputs and the recent log.
#[tauri::command(async)]
fn diagnostic_report(app: AppHandle, st: State<'_, AppState>) -> String {
    let outputs: Vec<String> = wp_core::options::outputs(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner))
        .unwrap_or_default()
        .iter()
        .map(|c| format!("{}: {}", c.role, if c.ndi.is_some() { "NDI stream".to_string() } else { c.display_name.clone().unwrap_or_else(|| "no monitor".into()) }))
        .collect();
    let monitors = app.available_monitors().map(|m| m.len()).unwrap_or(0);
    format!(
        "Worship Presenter {}\nSystem: {} {}\nMonitors: {monitors}\nOutputs: {}\nNDI: {}\n\nRecent log:\n{}",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        outputs.join("; "),
        st.ndi.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).keys().cloned().collect::<Vec<_>>().join(", "),
        applog::recent(150)
    )
}

// ---------- finding lyrics online (Hymnary.org, LRCLIB) ----------

fn web_text(url: &str) -> Result<String, String> {
    // 20 s to connect, 30 s with no answer (not 12 s for everything: slow lines)
    let agent = ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(20)).timeout_read(Duration::from_secs(30)).user_agent(concat!("Worship Presenter/", env!("CARGO_PKG_VERSION"), " (github.com/charleswesleybotchwey/Worship-Presenter)")).build();
    let r = agent.get(url).call().map_err(|e| format!("No answer from the website ({e}). Check the internet connection."))?;
    r.into_string().map_err(err)
}

fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Songs matching a title (and artist) on Hymnary.org and LRCLIB, hymns first.
#[tauri::command]
async fn lyrics_search(title: String, artist: String) -> Res<Vec<wp_core::lyrics_online::Found>> {
    tauri::async_runtime::spawn_blocking(move || {
        if title.trim().is_empty() {
            return Err("Type the song's title.".into());
        }
        let hymns = web_text(&format!("https://hymnary.org/search?qu=%20tuneTitle%3A{}%20media%3Atext%20in%3Atexts&export=csv", enc(title.trim())))
            .map(|csv| wp_core::lyrics_online::hymnary_results(&csv))
            .unwrap_or_default();
        let mut url = format!("https://lrclib.net/api/search?track_name={}", enc(title.trim()));
        if !artist.trim().is_empty() {
            url.push_str(&format!("&artist_name={}", enc(artist.trim())));
        }
        let songs = web_text(&url).map(|j| wp_core::lyrics_online::lrclib_results(&j));
        if hymns.is_empty() {
            if let Err(e) = &songs {
                return Err(e.clone());
            }
        }
        let mut all = hymns;
        all.extend(songs.unwrap_or_default());
        Ok(all)
    })
    .await
    .map_err(err)?
}

/// The words of one result (Hymnary gives them on the hymn's page).
#[tauri::command]
async fn lyrics_words(source: String, key: String) -> Res<String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
            return Err("Unknown song.".into());
        }
        match source.as_str() {
            "Hymnary" => {
                let html = web_text(&format!("https://hymnary.org/text/{key}"))?;
                wp_core::lyrics_online::hymnary_words(&html).ok_or_else(|| "Hymnary does not show the full words of this hymn (it may still be under copyright).".into())
            }
            "LRCLIB" => {
                let json = web_text(&format!("https://lrclib.net/api/get/{key}"))?;
                let v: serde_json::Value = serde_json::from_str(&json).map_err(err)?;
                v["plainLyrics"].as_str().map(str::to_string).ok_or_else(|| "No words for this song.".into())
            }
            _ => Err("Unknown source.".into()),
        }
    })
    .await
    .map_err(err)?
}

/// Adds the words as a new song (verses and chorus marked), ready to check in the editor.
#[tauri::command(async)]
fn lyrics_add(st: State<'_, AppState>, title: String, author: String, words: String, source: String) -> Res<i64> {
    let body = wp_core::lyrics_online::to_song_body(&words);
    if body.is_empty() {
        return Err("There are no words to add.".into());
    }
    let doc = wp_core::songs::SongDoc {
        id: None,
        title: title.trim().to_string(),
        author: Some(author.trim().to_string()).filter(|a| !a.is_empty()),
        copyright: Some(format!("Words from {source}")),
        ccli: None,
        numbers: vec![],
        lyrics: vec![wp_core::songs::Lyric { lang: "en".into(), body }],
        sequence: String::new(),
        lines_per_slide: None,
        key: None,
    };
    wp_core::songs::save(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &doc).map_err(err)
}

/// eBible.org's freely shareable Bibles (needs internet).
#[tauri::command]
async fn bible_catalogue() -> Res<Vec<wp_core::import::vpl::Offer>> {
    tauri::async_runtime::spawn_blocking(|| {
        let bytes = speech::download("https://ebible.org/Scriptures/translations.csv", &|_| {}, "the list of Bibles")?;
        let list = wp_core::import::vpl::catalogue(&String::from_utf8_lossy(&bytes));
        if list.is_empty() {
            return Err("The list of Bibles could not be read. Try again later.".into());
        }
        Ok(list)
    })
    .await
    .map_err(err)?
}

/// Downloads one Bible from eBible.org and adds it to the library (a backup first).
#[tauri::command]
async fn bible_download(app: AppHandle, id: String, code: String, title: String, lang: String) -> Res<usize> {
    tauri::async_runtime::spawn_blocking(move || {
        if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') || id.is_empty() {
            return Err("Unknown Bible.".to_string());
        }
        let st = app.state::<AppState>();
        let progress = |m: String| *st.speech.install.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(m);
        let result = (|| -> Result<usize, String> {
            let bytes = speech::download(&format!("https://ebible.org/Scriptures/{id}_vpl.zip"), &progress, &title)?;
            let job = progress::Job::new(&format!("Adding {title} to your Bibles…"));
            let text = wp_core::import::vpl::text_of(&bytes).map_err(err)?;
            let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            let _ = &job;
            wp_core::backup::create(&conn, &st.backups(), "before-import").map_err(err)?;
            let r = wp_core::import::vpl::import(&conn, &text, &code, &title, &lang, &format!("{id}_vpl.zip")).map_err(err)?;
            Ok(r.read)
        })();
        *st.speech.install.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
        result
    })
    .await
    .map_err(err)?
}

/// Find and replace across the songs: what would change (nothing changes).
#[tauri::command(async)]
fn songs_replace_plan(st: State<'_, AppState>, find: String, with: String, options: wp_core::find_replace::Options) -> Res<Vec<wp_core::find_replace::Change>> {
    wp_core::find_replace::plan(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &find, &with, &options).map_err(err)
}

/// Find and replace across the songs (a backup first). Returns how many songs changed.
#[tauri::command(async)]
fn songs_replace_apply(st: State<'_, AppState>, find: String, with: String, options: wp_core::find_replace::Options) -> Res<usize> {
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    wp_core::backup::create(&conn, &st.backups(), "before-replace").map_err(err)?;
    wp_core::find_replace::apply(&conn, &find, &with, &options).map_err(err)
}

/// An EasyWorship schedule's song slides as lyrics: each named slide ("V1", "C") starts a
/// section; a slide with no name continues the one before it.
fn ews_body(slides: &[(Option<String>, Vec<String>)]) -> String {
    let mut body = String::new();
    let mut verses = 0;
    for (label, lines) in slides {
        match label {
            Some(l) => {
                let l = if l == "V" { verses += 1; format!("V{verses}") } else { if l.starts_with('V') { verses += 1 } l.clone() };
                body.push_str(&format!("\n[{l}]\n"));
            }
            None if body.is_empty() => {
                verses += 1;
                body.push_str("[V1]\n");
            }
            None => {}
        }
        body.push_str(&lines.join("\n"));
        body.push('\n');
    }
    body.trim().to_string()
}

#[derive(Serialize)]
struct EwsImport {
    title: String,
    items: Vec<ProgramItem>,
    notes: Vec<String>,
    /// Songs kept in this service only, with the schedule's words.
    not_in_library: Vec<String>,
}

/// Opens an EasyWorship 7 schedule (.ewsx): songs found in the library (by title, then
/// by hymn number) or kept in the service with the schedule's own words (not added to the
/// library), readings in that Bible (or the
/// main one), media copied into the library; anything else kept as a heading.
#[tauri::command]
async fn import_ews(app: AppHandle, path: String) -> Res<EwsImport> {
    tauri::async_runtime::spawn_blocking(move || {
        use wp_core::import::ews::{read, EwsItem};
        let st = app.state::<AppState>();
        let p = std::path::Path::new(&path);
        let job = progress::Job::new("Reading the EasyWorship schedule…");
        let sched = guard(|| read(p))?.map_err(err)?;
        job.says("Matching the schedule's songs with your library…");
        let total = sched.items.len() as u64;
        let mut items = vec![];
        let mut notes = vec![];
        let mut not_in_library: Vec<String> = vec![];
        let fold = wp_core::text::fold;
        // the library's titles, read once (not again for every song of a long schedule)
        let titles: std::collections::HashMap<String, (i64, String)> = {
            let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            let mut map = std::collections::HashMap::new();
            if let Ok(mut q) = conn.prepare("SELECT id, title FROM song ORDER BY id") {
                if let Ok(rows) = q.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))) {
                    for (id, t) in rows.flatten() {
                        map.entry(fold(&t)).or_insert((id, t));
                    }
                }
            }
            map
        };
        for (n, it) in sched.items.iter().enumerate() {
            job.at(n as u64, total);
            match it {
                EwsItem::Song { title, slides, .. } => {
                    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                    // the same song in the library: by title, then by hymn number ("MHB 1")
                    let by_title: Option<(i64, String)> = titles.get(&fold(title)).cloned();
                    let found = by_title.or_else(|| wp_core::library::quick_song(&conn, title).ok().and_then(|h| h.into_iter().next()).map(|h| (h.id, h.title)));
                    if let Some((id, t)) = found {
                        items.push(ProgramItem::Song { song_id: id, title: t, theme_id: None, lyrics: None, langs: None });
                        continue;
                    }
                    // not in the library: kept in this service with the schedule's own words
                    // (a slide with no section name continues the one before it). Opening a
                    // schedule does not add to the library; "Add to the library" does.
                    let body = ews_body(slides);
                    let fante = body.contains(['ɛ', 'ɔ', 'Ɛ', 'Ɔ']);
                    not_in_library.push(title.clone());
                    items.push(ProgramItem::Song {
                        song_id: wp_core::schedule::SERVICE_ONLY,
                        title: title.clone(),
                        theme_id: None,
                        lyrics: Some(vec![wp_core::songs::Lyric { lang: if fante { "fat".into() } else { "en".into() }, body: body.trim().to_string() }]),
                        langs: None,
                    });
                }
                EwsItem::Scripture { reference, version } => {
                    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                    let have = version.as_ref().filter(|v| conn.query_row("SELECT 1 FROM bible_version WHERE upper(code) = upper(?1)", [v], |_| Ok(())).is_ok());
                    let code = match have {
                        Some(v) => conn.query_row("SELECT code FROM bible_version WHERE upper(code) = upper(?1)", [v], |r| r.get::<_, String>(0)).unwrap_or(v.clone()),
                        None => {
                            let main = crate::speech::recognition_bible(&conn).unwrap_or_default();
                            notes.push(format!("{reference}: {} is not installed here, so it uses {main}.", version.as_deref().unwrap_or("its Bible")));
                            main
                        }
                    };
                    items.push(ProgramItem::Scripture { reference: reference.clone(), versions: vec![code], theme_id: None });
                }
                EwsItem::Media { title, file, .. } => {
                    let Some(f) = file else {
                        notes.push(format!("“{title}”: its file is not in the schedule, so it was left out."));
                        continue;
                    };
                    let tmp = std::env::temp_dir().join(format!("wp-ews-media-{}", std::process::id()));
                    std::fs::create_dir_all(&tmp).map_err(err)?;
                    let ext = std::path::Path::new(f).extension().and_then(|e| e.to_str()).unwrap_or("mp4");
                    let named = tmp.join(format!("{}.{ext}", title.chars().filter(|c| !"\\/:*?\"<>|".contains(*c)).collect::<String>()));
                    let out = sched.extract_media(f, &tmp).map_err(err)?;
                    let _ = std::fs::rename(&out, &named);
                    let m = wp_core::media::import(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), &named).map_err(err)?;
                    let _ = std::fs::remove_dir_all(&tmp);
                    items.push(ProgramItem::Media { media_id: m.id, title: m.title });
                }
                EwsItem::Other { title, .. } => {
                    notes.push(format!("“{title}” is a kind of EasyWorship item not opened here: kept as a heading."));
                    items.push(ProgramItem::Header { title: format!("{title} (from EasyWorship)") });
                }
            }
        }
        let title = p.file_stem().and_then(|s| s.to_str()).unwrap_or("EasyWorship schedule").to_string();
        applog::write("IMPORT", &format!("EasyWorship schedule: {} items, {} songs not in the library, {} notes", items.len(), not_in_library.len(), notes.len()));
        Ok(EwsImport { title, items, notes, not_in_library })
    })
    .await
    .map_err(err)?
}

/// Adds songs kept in a service only (from an EasyWorship schedule) to the library, as
/// EasyWorship's "Update Local Computer": returns the items with their library songs.
#[tauri::command(async)]
fn songs_to_library(st: State<'_, AppState>, items: Vec<ProgramItem>) -> Res<Vec<ProgramItem>> {
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let mut out = Vec::with_capacity(items.len());
    for it in items {
        match it {
            ProgramItem::Song { song_id: wp_core::schedule::SERVICE_ONLY, title, theme_id, lyrics: Some(lyrics), langs } if !lyrics.is_empty() => {
                // a song added since (the same title): that one
                let have: Option<i64> = conn.query_row("SELECT id FROM song WHERE title = ?1 COLLATE NOCASE", [&title], |r| r.get(0)).ok();
                let id = match have {
                    Some(id) => id,
                    None => {
                        let numbers = title
                            .rsplit_once(' ')
                            .filter(|(h, n)| !h.is_empty() && !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()))
                            .map(|(h, n)| vec![wp_core::songs::Number { hymnal: h.trim().to_string(), number: n.to_string() }])
                            .unwrap_or_default();
                        let doc = wp_core::songs::SongDoc { id: None, title: title.clone(), author: None, copyright: None, ccli: None, numbers, lyrics: lyrics.clone(), sequence: String::new(), lines_per_slide: None, key: None };
                        wp_core::songs::save(&conn, &doc).map_err(err)?
                    }
                };
                out.push(ProgramItem::Song { song_id: id, title, theme_id, lyrics: None, langs });
            }
            other => out.push(other),
        }
    }
    Ok(out)
}

/// A smart song collection's rules (None: songs put in by hand).
#[tauri::command(async)]
fn smart_rules(st: State<'_, AppState>, id: i64) -> Res<Option<wp_core::smart::Rules>> {
    wp_core::smart::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)
}
#[tauri::command(async)]
fn smart_rules_set(st: State<'_, AppState>, id: i64, rules: Option<wp_core::smart::Rules>) -> Res<()> {
    wp_core::smart::set(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, rules.as_ref()).map_err(err)
}

/// "My collections" for scripture readings and media.
#[tauri::command(async)]
fn item_collections(st: State<'_, AppState>, kind: String) -> Res<Vec<wp_core::item_collections::ItemCollection>> {
    wp_core::item_collections::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &kind).map_err(err)
}
#[tauri::command(async)]
fn item_collection_create(st: State<'_, AppState>, kind: String, name: String) -> Res<i64> {
    wp_core::item_collections::create(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &kind, &name).map_err(err)
}
#[tauri::command(async)]
fn item_collection_rename(st: State<'_, AppState>, id: i64, name: String) -> Res<()> {
    wp_core::item_collections::rename(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, &name).map_err(err)
}
#[tauri::command(async)]
fn item_collection_delete(st: State<'_, AppState>, id: i64) -> Res<()> {
    wp_core::item_collections::delete(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)
}
#[tauri::command(async)]
fn item_collection_add(st: State<'_, AppState>, id: i64, item: serde_json::Value) -> Res<()> {
    wp_core::item_collections::add(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, &item).map_err(err)
}
#[tauri::command(async)]
fn item_collection_remove(st: State<'_, AppState>, id: i64, item: serde_json::Value) -> Res<()> {
    wp_core::item_collections::remove(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, &item).map_err(err)
}
#[tauri::command(async)]
fn item_collection_items(st: State<'_, AppState>, id: i64) -> Res<Vec<serde_json::Value>> {
    wp_core::item_collections::items(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)
}

/// A sermon outline turned into slides (not saved: the operator checks them first).
#[tauri::command(async)]
fn outline_deck(st: State<'_, AppState>, text: String, version: String) -> Res<wp_core::announcements::Deck> {
    wp_core::outline::to_deck(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &text, &version).map_err(err)
}

/// The quick box's hymn numbers ("555", "MHB 555").
#[tauri::command(async)]
fn quick_song(st: State<'_, AppState>, typed: String) -> Res<Vec<wp_core::library::SongHit>> {
    wp_core::library::quick_song(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &typed).map_err(err)
}

/// The books of the Bible by every name they have here, to complete what is being typed.
#[tauri::command(async)]
fn book_names(st: State<'_, AppState>) -> Res<Vec<wp_core::library::BookName>> {
    wp_core::library::book_names(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

/// The starter gallery of ready-made themes.
#[tauri::command(async)]
fn theme_gallery() -> Vec<serde_json::Value> {
    wp_core::themes::gallery()
}

#[tauri::command(async)]
fn save_theme(app: AppHandle, st: State<'_, AppState>, id: Option<i64>, theme: serde_json::Value) -> Res<i64> {
    let id = {
        let c = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let id = wp_core::themes::save(&c, id, &theme).map_err(err)?;
        wp_core::themes::follow_edit(&c, id).map_err(err)?;
        id
    };
    themes_changed(&app, &st);
    Ok(id)
}

/// A theme's scripture layout (made from the service's scripture theme, with this theme's
/// background, when it has none yet), for the theme editor's Scripture page.
#[tauri::command(async)]
fn theme_scripture(app: AppHandle, st: State<'_, AppState>, id: i64) -> Res<i64> {
    let c = wp_core::themes::layout_to_edit(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)?;
    themes_changed(&app, &st);
    Ok(c)
}

/// Themes whose readings still use the old full-screen layout (asked about once).
#[tauri::command(async)]
fn old_scripture_layouts(st: State<'_, AppState>) -> Res<Vec<wp_core::themes::OldScripture>> {
    wp_core::themes::old_scripture_layouts(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

/// The answer: rebuilds the chosen themes' scripture layouts (after a backup), or none.
#[tauri::command(async)]
fn rebuild_scripture_layouts(app: AppHandle, st: State<'_, AppState>, ids: Vec<i64>) -> Res<usize> {
    let n = {
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if !ids.is_empty() {
            wp_core::backup::create(&conn, &st.backups(), "before-themes").map_err(err)?;
        }
        wp_core::themes::rebuild_scripture_layouts(&conn, &ids).map_err(err)?
    };
    if n > 0 {
        themes_changed(&app, &st);
    }
    Ok(n)
}

/// A theme's layout as a scripture layout, for the editor to apply (nothing is saved).
#[tauri::command(async)]
fn theme_as_scripture(st: State<'_, AppState>, id: i64) -> Res<serde_json::Value> {
    wp_core::themes::as_scripture(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)
}

#[tauri::command(async)]
fn duplicate_theme(app: AppHandle, st: State<'_, AppState>, id: i64) -> Res<i64> {
    let n = wp_core::themes::duplicate(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)?;
    themes_changed(&app, &st);
    Ok(n)
}

#[tauri::command(async)]
fn delete_theme(app: AppHandle, st: State<'_, AppState>, id: i64) -> Res<()> {
    wp_core::themes::delete(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)?;
    themes_changed(&app, &st);
    Ok(())
}

#[tauri::command(async)]
fn set_default_theme(app: AppHandle, st: State<'_, AppState>, kind: String, id: i64) -> Res<()> {
    {
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        wp_core::themes::set_default(&conn, &kind, id).map_err(err)?;
        // the service's theme brings its scripture layout with it
        if kind == "song" {
            if let Ok(c) = wp_core::themes::ensure_companion(&conn, id) {
                wp_core::themes::set_default(&conn, "scripture", c).map_err(err)?;
            }
        }
    }
    themes_changed(&app, &st);
    Ok(())
}

// ---------- media ----------

#[tauri::command(async)]
fn media_root(st: State<'_, AppState>) -> String {
    st.profile_dir().join("media").to_string_lossy().into_owned()
}

#[tauri::command(async)]
fn list_media(st: State<'_, AppState>, kind: Option<String>, query: String) -> Res<Vec<wp_core::media::MediaItem>> {
    wp_core::media::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), kind.as_deref(), &query).map_err(err)
}

#[derive(Serialize)]
struct MediaImport {
    file: String,
    item: Option<wp_core::media::MediaItem>,
    error: Option<String>,
}

/// Copies files into the library. Videos can be large, so this runs off the main thread.
#[tauri::command]
async fn import_media(app: AppHandle, paths: Vec<String>) -> Res<Vec<MediaImport>> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let dir = st.profile_dir().join("media");
        let job = progress::Job::new(if paths.len() == 1 { "Adding the media" } else { "Adding the media files" });
        let total = paths.len() as u64;
        paths
            .into_iter()
            .enumerate()
            .map(|(i, p)| {
                job.at(i as u64, total);
                let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                match wp_core::media::import(&conn, &dir, std::path::Path::new(&p)) {
                    Ok(item) => MediaImport { file: p, item: Some(item), error: None },
                    Err(e) => MediaImport { file: p, item: None, error: Some(e.to_string()) },
                }
            })
            .collect()
    })
    .await
    .map_err(err)
}

#[tauri::command(async)]
fn relink_media(st: State<'_, AppState>, id: i64, path: String) -> Res<wp_core::media::MediaItem> {
    wp_core::media::relink(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), id, std::path::Path::new(&path)).map_err(err)
}

/// EasyWorship's "Identify": a large number and the monitor's name on every connected
/// monitor for 4 seconds, so the operator knows which is Monitor 1, 2, 3. Built off the
/// main thread; the windows close themselves.
#[tauri::command]
async fn identify_monitors(app: AppHandle) -> Res<usize> {
    let monitors = app.available_monitors().map_err(err)?;
    let mut labels = vec![];
    for (i, m) in monitors.iter().enumerate() {
        let label = format!("identify-{i}");
        if let Some(w) = app.get_webview_window(&label) {
            let _ = w.destroy();
        }
        let name: String = m.name().cloned().unwrap_or_default().chars().filter(|c| c.is_alphanumeric() || *c == ' ').collect();
        let url = format!("index.html#/identify/{}/{}x{}/{}", i + 1, m.size().width, m.size().height, name.replace(' ', "%20"));
        let scale = m.scale_factor();
        let pos = m.position().to_logical::<f64>(scale);
        let size = m.size().to_logical::<f64>(scale);
        let w = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
            .additional_browser_args(BROWSER_ARGS)
            .title("Identify")
            .background_color(calm::BLACK)
            .decorations(false)
            .skip_taskbar(true)
            .focused(false)
            .always_on_top(true)
            .position(pos.x, pos.y)
            .inner_size(size.width, size.height)
            .build()
            .map_err(err)?;
        let _ = w.set_position(tauri::PhysicalPosition::new(m.position().x, m.position().y));
        let _ = w.set_size(tauri::PhysicalSize::new(m.size().width, m.size().height));
        labels.push(label);
    }
    let h = app.clone();
    let n = labels.len();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(4)).await;
        for l in labels {
            if let Some(w) = h.get_webview_window(&l) {
                let _ = w.destroy();
            }
        }
    });
    Ok(n)
}

/// Shows a test pattern on one output for a few seconds. The UI asks first when it is Main.
#[tauri::command(async)]
fn identify_output(app: AppHandle, role: String) {
    let _ = app.emit("identify", role);
}

/// Settings the core uses; only these keys can be written.
const SETTINGS: &[&str] = &["project_on_restart", "low_spec_mode", "lines_per_slide", "advance_after_go_live", "font_fallback", "speech_engine", "speech_mic", "speech_refs_only", "speech_whisper_model", "scripture_verse_numbers", "stage_layout", "media_fade_ms", "song_chorus_after_verse", "song_title_slide", "languages_custom", "scripture_verses_per_slide", "scripture_ref_where", "scripture_ref_scope", "scripture_ref_only", "scripture_abbrev", "deepgram_key", "deepgram_model", "quick_hymnal", "logo_media_id", "brand_colors", "brand_font", "brand_heading_font", "screen_looks", "active_look", "clear_groups", "audio_playlists", "pco_app_id", "pp_api", "sound_inputs", "song_lang_pick", "ui_theme"];

#[tauri::command(async)]
fn get_settings(st: State<'_, AppState>) -> Res<std::collections::HashMap<String, String>> {
    let c = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let mut out = std::collections::HashMap::new();
    if let Some(v) = secrets::get(&c, "deepgram_key") {
        out.insert("deepgram_key".to_string(), v);
    }
    for k in SETTINGS {
        if let Ok(v) = c.query_row("SELECT value FROM setting WHERE key = ?1", [k], |r| r.get::<_, String>(0)) {
            out.insert(k.to_string(), v);
        }
    }
    Ok(out)
}

#[tauri::command(async)]
fn set_setting(app: AppHandle, st: State<'_, AppState>, key: String, value: String) -> Res<()> {
    if !SETTINGS.contains(&key.as_str()) {
        return Err(format!("Unknown setting {key}"));
    }
    // a key: locked, and not told to the other windows
    if key == "deepgram_key" {
        secrets::set(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &key, &value)?;
        let _ = app.emit("settings-changed", (key, ""));
        return Ok(());
    }
    st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).execute("INSERT OR REPLACE INTO setting (key, value) VALUES (?1, ?2)", [&key, &value]).map_err(err)?;
    // the phones follow the desk's colours at once
    if key == "ui_theme" {
        let r = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().map(|x| x.remote.clone());
        if let Some(r) = r {
            r.publish();
        }
    }
    let _ = app.emit("settings-changed", (key, value));
    Ok(())
}

/// EasyWorship's Repeating and Aspect Ratio for a picture or video.
#[tauri::command(async)]
fn set_media_options(app: AppHandle, st: State<'_, AppState>, id: i64, repeat: Option<String>, fit: Option<String>) -> Res<()> {
    wp_core::media::set_options(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, repeat.as_deref(), fit.as_deref()).map_err(err)?;
    // a live picture or video takes the new choice at once
    if matches!(&*st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner), Some(ProgramItem::Media { media_id, .. }) if *media_id == id) {
        broadcast(&app, &st);
    }
    let _ = app.emit("settings-changed", ("media", id.to_string()));
    Ok(())
}

/// A video's cue: where it starts and stops, and its colour effects (None: as filmed).
#[tauri::command(async)]
fn set_media_cue(app: AppHandle, st: State<'_, AppState>, id: i64, cue: Option<wp_core::media::Cue>) -> Res<()> {
    wp_core::media::set_cue(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, cue.as_ref()).map_err(err)?;
    if matches!(&*st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner), Some(ProgramItem::Media { media_id, .. }) if *media_id == id) {
        broadcast(&app, &st);
    }
    use tauri::Emitter;
    let _ = app.emit("settings-changed", ("media", id.to_string()));
    Ok(())
}

/// EasyWorship's Open File Location: Explorer with the file selected.
#[tauri::command(async)]
fn reveal_media(st: State<'_, AppState>, id: i64) -> Res<()> {
    let item = wp_core::media::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), id).map_err(err)?;
    let path = st.profile_dir().join("media").join(&item.path);
    if !path.exists() {
        return Err(format!("“{}” is missing from the media folder.", item.title));
    }
    let r = if cfg!(windows) {
        data_home::chosen_in_explorer(&path).spawn()
    } else if cfg!(target_os = "macos") {
        std::process::Command::new("open").arg("-R").arg(&path).spawn()
    } else {
        std::process::Command::new("xdg-open").arg(path.parent().unwrap_or(&path)).spawn()
    };
    r.map(drop).map_err(|e| format!("The folder could not be opened ({e})."))
}

#[tauri::command(async)]
fn set_media_meta(st: State<'_, AppState>, id: i64, duration_ms: Option<i64>, width: Option<i64>, height: Option<i64>) -> Res<()> {
    wp_core::media::set_meta(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, duration_ms, width, height).map_err(err)
}

#[tauri::command(async)]
fn save_media_thumb(st: State<'_, AppState>, id: i64, jpeg: Vec<u8>) -> Res<String> {
    wp_core::media::save_thumb(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), id, &jpeg).map_err(err)
}

#[tauri::command(async)]
fn rename_media(st: State<'_, AppState>, id: i64, title: String, tags: Option<String>) -> Res<()> {
    wp_core::media::rename(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, &title, tags.as_deref()).map_err(err)
}

#[tauri::command(async)]
fn media_used_by(st: State<'_, AppState>, id: i64) -> Res<Vec<String>> {
    wp_core::media::used_by(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), id).map_err(err)
}

#[tauri::command(async)]
fn delete_media(st: State<'_, AppState>, id: i64) -> Res<()> {
    let live_is_this = matches!(&*st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner), Some(ProgramItem::Media { media_id, .. }) if *media_id == id);
    if live_is_this {
        return Err("This is on the screens. Send something else live first, then delete it.".into());
    }
    wp_core::media::delete(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), id).map_err(err)
}

/// Play/pause or restart the live video.
#[tauri::command(async)]
fn media_control(app: AppHandle, st: State<'_, AppState>, playing: Option<bool>, restart: Option<bool>) -> Res<LiveState> {
    let mut next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    if restart == Some(true) {
        next = next.apply(Command::RestartMedia);
        next.media_since_ms = unix_ms();
    }
    if let Some(p) = playing {
        next = next.apply(Command::MediaSet { now_ms: unix_ms(), playing: Some(p), seek_ms: None, volume: None, muted: None, looped: None });
    }
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// Whether a title-slide pattern uses any of these details ("{number}").
fn pattern_has(pattern: &str, names: &[&str]) -> bool {
    names.iter().any(|n| pattern.to_lowercase().contains(&format!("{{{n}}}")))
}

fn unix_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// The live media from the Live bar: play/pause, go to a position, volume, mute, loop.
#[tauri::command(async)]
fn media_set(app: AppHandle, st: State<'_, AppState>, playing: Option<bool>, seek_ms: Option<u64>, volume: Option<f32>, muted: Option<bool>, looped: Option<bool>) -> Res<LiveState> {
    let next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).apply(Command::MediaSet { now_ms: unix_ms(), playing, seek_ms, volume, muted, looped });
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// One theme by id (a per-item look), for windows that need more than the defaults.
#[tauri::command(async)]
fn get_theme(st: State<'_, AppState>, id: i64) -> Res<serde_json::Value> {
    wp_core::themes::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map(wp_core::themes::light).map_err(err)
}

/// Saves a theme and its library files as one .wptheme file.
#[tauri::command]
async fn export_theme(app: AppHandle, id: i64, path: String) -> Res<u64> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let bytes = wp_core::themes::export(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), id).map_err(err)?;
        std::fs::write(&path, &bytes).map_err(err)?;
        Ok(bytes.len() as u64)
    })
    .await
    .map_err(err)?
}

#[derive(Serialize)]
struct ImportedTheme {
    id: i64,
    name: String,
}

#[tauri::command]
async fn import_theme(app: AppHandle, path: String) -> Res<ImportedTheme> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let bytes = std::fs::read(&path).map_err(err)?;
        if bytes.len() > 400_000_000 {
            return Err("This theme file is over 400 MB.".to_string());
        }
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let (id, name) = guard(|| wp_core::themes::import(&conn, &st.profile_dir().join("media"), &bytes))?.map_err(err)?;
        drop(conn);
        themes_changed(&app, &st);
        Ok(ImportedTheme { id, name })
    })
    .await
    .map_err(err)?
}

/// EasyWorship (.ewtx) or ProPresenter (.proTheme) themes: every design, with a preview.
#[tauri::command]
async fn foreign_theme_review(path: String) -> Res<Vec<wp_core::import::foreign_themes::Design>> {
    tauri::async_runtime::spawn_blocking(move || {
        if std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0) > 400_000_000 {
            return Err("This theme file is over 400 MB.".to_string());
        }
        guard(|| wp_core::import::foreign_themes::review(std::path::Path::new(&path)))?.map_err(err)
    })
    .await
    .map_err(err)?
}

/// Imports the chosen designs as themes.
#[tauri::command]
async fn foreign_theme_import(app: AppHandle, path: String, chosen: Vec<usize>) -> Res<Vec<ImportedTheme>> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let out = guard(|| wp_core::import::foreign_themes::import(&conn, &st.profile_dir().join("media"), std::path::Path::new(&path), &chosen))?.map_err(err)?;
        drop(conn);
        themes_changed(&app, &st);
        Ok(out.into_iter().map(|(id, name)| ImportedTheme { id, name }).collect())
    })
    .await
    .map_err(err)?
}

/// A note for the stage display only. Empty clears it.
/// The media layer on or off (as ProPresenter's Clear Media): the words stay.
#[tauri::command(async)]
fn set_media_off(app: AppHandle, st: State<'_, AppState>, off: bool) -> Res<LiveState> {
    let next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).apply(Command::SetMediaOff { off });
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// A background from the Backgrounds panel on the screens set to take it (None: the
/// themes' own backgrounds again).
#[tauri::command(async)]
fn set_background(app: AppHandle, st: State<'_, AppState>, media_id: Option<i64>) -> Res<LiveState> {
    let background = match media_id {
        None => None,
        Some(id) => {
            let m = wp_core::media::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), id).map_err(err)?;
            if m.kind != "image" && m.kind != "video" {
                return Err("Only a picture or a video can be a background.".into());
            }
            Some(wp_core::live::Background { media_id: id, kind: m.kind.clone(), src: format!("media:{}", m.path), poster: m.thumb.as_ref().map(|t| if t.starts_with("data:") { t.clone() } else { format!("media:{t}") }), title: m.title.clone() })
        }
    };
    let next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).apply(Command::SetBackground { background });
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// The props showing (empty: Clear Props).
#[tauri::command(async)]
fn set_props(app: AppHandle, st: State<'_, AppState>, props: Vec<i64>) -> Res<LiveState> {
    let next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).apply(Command::SetProps { props });
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// Squeeze back on (its id) or off (None): the screens shrink into its box and its panels
/// come in, or the other way round.
#[tauri::command(async)]
fn set_squeeze(app: AppHandle, st: State<'_, AppState>, id: Option<i64>) -> Res<LiveState> {
    let squeeze = match id {
        None => None,
        Some(id) => {
            let s = wp_core::squeeze::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)?.ok_or("That squeeze back was deleted.")?;
            applog::write("LIVE", &format!("squeeze back: {}", s.name));
            Some(wp_core::live::SqueezeOn { id, until_ms: s.seconds.map(|n| cues::now_ms() + n as i64 * 1000 + s.ms as i64) })
        }
    };
    Ok(apply(&app, &st, Command::SetSqueeze { squeeze }))
}

#[tauri::command(async)]
fn squeezes_list(st: State<'_, AppState>) -> Res<Vec<wp_core::squeeze::Squeeze>> {
    wp_core::squeeze::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn squeeze_templates() -> Vec<wp_core::canvas::Template> {
    wp_core::squeeze::templates()
}

#[tauri::command(async)]
fn squeeze_save(app: AppHandle, st: State<'_, AppState>, squeeze: wp_core::squeeze::Squeeze) -> Res<i64> {
    let id = wp_core::squeeze::save(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &squeeze).map_err(err)?;
    use tauri::Emitter;
    let _ = app.emit("squeezes-changed", id);
    Ok(id)
}

#[tauri::command(async)]
fn squeeze_delete(app: AppHandle, st: State<'_, AppState>, id: i64) -> Res<()> {
    // off the screens first, so that it goes with its movement
    let on = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).squeeze.as_ref().is_some_and(|s| s.id == id);
    if on {
        apply(&app, &st, Command::SetSqueeze { squeeze: None });
    }
    wp_core::squeeze::delete(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)?;
    use tauri::Emitter;
    let _ = app.emit("squeezes-changed", id);
    Ok(())
}

/// A title on (its id and the words for its fields) or off (None). Another one, or other
/// words, takes the place of the one showing; the screens play the movement.
#[tauri::command(async)]
fn set_title(app: AppHandle, st: State<'_, AppState>, id: Option<i64>, row: Option<Vec<String>>) -> Res<LiveState> {
    let title = match id {
        None => None,
        Some(id) => {
            let (t, screens, offset) = {
                let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                let t = wp_core::titles::get(&conn, id).map_err(err)?.ok_or("That title was deleted.")?;
                let all = wp_core::options::outputs(&conn).map_err(err)?;
                let screens = wp_core::titles::plays_on(&t, &all);
                (t, screens, wp_core::cues::utc_offset_ms(&conn))
            };
            let row = row.unwrap_or_default();
            // what is on, by name: useful afterwards, when making captions of a recording
            applog::write("LIVE", &format!("title: {} ({})", t.name, row.join(", ")));
            let comes = t.layers.iter().map(|l| l.comes.start + l.comes.len).max().unwrap_or(0) as i64;
            let now = cues::now_ms();
            // only the words change: the countdown goes on
            let was = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).title.clone().filter(|w| w.id == id && t.swap);
            let count_to_ms = was.and_then(|w| w.count_to_ms).filter(|c| *c > now).or_else(|| wp_core::titles::counts_to(&t, now, offset));
            let stays = t.stay.map(|n| now + n as i64 * 1000 + comes);
            // a second at 0:00, then it goes
            let until_ms = if t.ends { count_to_ms.map(|c| c.max(now) + 1000).or(stays) } else { stays };
            Some(wp_core::live::TitleOn { id, row, until_ms, screens, aside: t.aside, count_to_ms })
        }
    };
    Ok(apply(&app, &st, Command::SetTitle { title }))
}

/// The cells of a spreadsheet: a file on this computer, or a Google Sheets (or CSV) link.
#[tauri::command]
async fn table_read(at: String) -> Res<Vec<Vec<String>>> {
    tauri::async_runtime::spawn_blocking(move || {
        const MOST: u64 = 20 << 20;
        let bytes = if at.trim().starts_with("https://") || at.trim().starts_with("http://") {
            let url = wp_core::table::address(&at).map_err(err)?;
            let agent = ureq::AgentBuilder::new().https_only(true).timeout_connect(Duration::from_secs(20)).timeout_read(Duration::from_secs(30)).build();
            let r = agent.get(&url).call().map_err(|e| match e {
                ureq::Error::Status(401 | 403 | 404 | 410, _) => "The sheet is not shared. In Google Sheets press Share, choose “Anyone with the link”, and copy the link again.".to_string(),
                e => format!("No answer from the sheet ({e}). Check the internet connection."),
            })?;
            let mut b = vec![];
            std::io::Read::read_to_end(&mut std::io::Read::take(r.into_reader(), MOST), &mut b).map_err(err)?;
            b
        } else {
            let p = std::path::Path::new(&at);
            if !p.extension().and_then(|e| e.to_str()).is_some_and(|e| ["xlsx", "xlsm", "csv", "tsv", "txt", "xls"].contains(&e.to_ascii_lowercase().as_str())) {
                return Err("Choose an Excel (.xlsx) or CSV file.".into());
            }
            let size = std::fs::metadata(p).map_err(|_| "That file is not there any more. Choose it again.".to_string())?.len();
            if size > MOST {
                return Err("That file is very large. Keep the names in a sheet of their own.".into());
            }
            std::fs::read(p).map_err(|e| format!("The file could not be opened ({e}). Close it in Excel and try again."))?
        };
        wp_core::table::read(&bytes).map_err(err)
    })
    .await
    .map_err(err)?
}

/// The windows and the phones fetch the titles again.
fn titles_changed(app: &AppHandle, id: i64) {
    use tauri::Emitter;
    let _ = app.emit("titles-changed", id);
    let r = app.state::<AppState>().remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().map(|x| x.remote.clone());
    if let Some(r) = r {
        r.publish();
    }
}

/// A line of a title's list, by its place (from 0): on; the same one again: off. (The
/// phone, Stream Deck.)
fn title_row(app: AppHandle, st: State<'_, AppState>, id: i64, row: usize) -> Res<LiveState> {
    let t = wp_core::titles::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)?.ok_or("That title was deleted.")?;
    // a title without changing words has no list: its one press shows it
    let words = match t.rows.get(row) {
        Some(r) => r.clone(),
        None if t.fields.is_empty() => vec![],
        None => return Err("That line is not in the title's list.".into()),
    };
    let on = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).title.as_ref().is_some_and(|o| o.id == id && o.row == words);
    if on { set_title(app, st, None, None) } else { set_title(app, st, Some(id), Some(words)) }
}

/// A score up or down, or to a number: in the list, and on the screens when it shows.
#[tauri::command(async)]
fn title_score(app: AppHandle, st: State<'_, AppState>, id: i64, row: usize, field: usize, by: Option<i64>, to: Option<i64>) -> Res<()> {
    let (was, now) = wp_core::titles::score(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, row, field, by, to).map_err(err)?;
    let on = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).title.clone().filter(|t| t.id == id && t.row == was);
    if let Some(t) = on {
        apply(&app, &st, Command::SetTitle { title: Some(wp_core::live::TitleOn { row: now, ..t }) });
    }
    titles_changed(&app, id);
    Ok(())
}

/// Saves a title's design (and its names, if asked) as one .wptitle file.
#[tauri::command(async)]
fn title_export(st: State<'_, AppState>, id: i64, names: bool, path: String) -> Res<()> {
    let bytes = wp_core::titles::export(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), id, names).map_err(err)?;
    std::fs::write(&path, bytes).map_err(err)
}

#[tauri::command(async)]
fn title_import(app: AppHandle, st: State<'_, AppState>, path: String) -> Res<ImportedTheme> {
    if std::fs::metadata(&path).map_err(err)?.len() > 200_000_000 {
        return Err("This title file is over 200 MB.".into());
    }
    let bytes = std::fs::read(&path).map_err(err)?;
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let (id, name) = guard(|| wp_core::titles::import(&conn, &st.profile_dir().join("media"), &bytes))?.map_err(err)?;
    drop(conn);
    titles_changed(&app, id);
    Ok(ImportedTheme { id, name })
}

#[tauri::command(async)]
fn titles_list(st: State<'_, AppState>) -> Res<Vec<wp_core::titles::Title>> {
    wp_core::titles::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn title_save(app: AppHandle, st: State<'_, AppState>, title: wp_core::titles::Title) -> Res<i64> {
    let id = wp_core::titles::save(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &title).map_err(err)?;
    titles_changed(&app, id);
    Ok(id)
}

#[tauri::command(async)]
fn title_delete(app: AppHandle, st: State<'_, AppState>, id: i64) -> Res<()> {
    // off the screens first, so that it goes with its movement
    let on = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).title.as_ref().is_some_and(|t| t.id == id);
    if on {
        apply(&app, &st, Command::SetTitle { title: None });
    }
    wp_core::titles::delete(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)?;
    titles_changed(&app, id);
    Ok(())
}

/// The title on this screen for the built-in NDI renderer: a picture to lay over the frame
/// (at rest: that renderer does not move things), what it shows, and whether the lower
/// third's own words step aside for it.
pub(crate) fn title_frame(st: &AppState, role: &str, r: &mut wp_render::Renderer, width: u32, height: u32, last: &str) -> Option<(String, Option<Vec<u8>>, bool)> {
    let on = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).title.clone().filter(|t| t.screens.iter().any(|s| s == role))?;
    let t = wp_core::titles::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), on.id).ok().flatten()?;
    let timer = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).timer.clone();
    let at = cues::now_ms();
    let offset = wp_core::cues::utc_offset_ms(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner));
    let ticks = |k: &wp_core::titles::Ticking| match k {
        wp_core::titles::Ticking::Countdown { to, .. } if to == "timer" => timer.as_ref().map(|t| time_left(t.left_ms(at))).unwrap_or_default(),
        wp_core::titles::Ticking::Countdown { .. } => on.count_to_ms.map(|c| time_left((c - at).max(0))).unwrap_or_default(),
        wp_core::titles::Ticking::Clock { seconds } => {
            let s = (at + offset).rem_euclid(86_400_000) / 1000;
            if *seconds { format!("{:02}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60) } else { format!("{:02}:{:02}", s / 3600, s / 60 % 60) }
        }
    };
    let ticking: Vec<String> = t.layers.iter().filter_map(|l| l.live.as_ref()).map(&ticks).collect();
    let brand = {
        let db = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let get = |k: &str| db.query_row("SELECT value FROM setting WHERE key = ?1", [k], |r| r.get::<_, String>(0)).ok();
        wp_render::Brand::from_settings(get("brand_colors").as_deref(), get("brand_font").as_deref(), get("brand_heading_font").as_deref())
    };
    let sig = format!("{}|{:?}|{ticking:?}|{}|{}", on.id, on.row, brand.key(), serde_json::to_string(&t.layers).unwrap_or_default());
    if sig == last {
        return Some((sig, None, t.aside));
    }
    let theme = wp_core::titles::at_rest(&t, &on.row, &ticks, width as f32, height as f32, &mut |s, font, weight, italic, size| r.line_width(s, font, weight, italic, size));
    let theme = brand.resolve(&theme);
    let bgra = r.render(&theme, &wp_render::Content::default(), width, height, &st.profile_dir().join("media"));
    Some((sig, Some(bgra), t.aside))
}

/// Clear All (as ProPresenter): every layer off — words and media (blank), props, the
/// alert, and the background music.
#[tauri::command(async)]
fn clear_all(app: AppHandle, st: State<'_, AppState>) -> Res<LiveState> {
    let next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).apply(Command::SetMode { mode: Mode::Blank }).apply(Command::SetProps { props: vec![] }).apply(Command::SetSqueeze { squeeze: None }).apply(Command::SetTitle { title: None }).apply(Command::SetAlert { alert: None });
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    music::music_stop(st.clone());
    applog::write("LIVE", "Clear all");
    Ok(next)
}

#[tauri::command(async)]
fn macros_list(st: State<'_, AppState>) -> Res<Vec<wp_core::macros::Macro>> {
    wp_core::macros::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn macro_save(app: AppHandle, st: State<'_, AppState>, m: wp_core::macros::Macro) -> Res<i64> {
    let id = wp_core::macros::save(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &m).map_err(err)?;
    use tauri::Emitter;
    let _ = app.emit("macros-changed", id);
    Ok(id)
}

#[tauri::command(async)]
fn macro_delete(app: AppHandle, st: State<'_, AppState>, id: i64) -> Res<()> {
    wp_core::macros::delete(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)?;
    use tauri::Emitter;
    let _ = app.emit("macros-changed", id);
    Ok(())
}

/// The slide actions of an item: [(slide key, macro id)].
#[tauri::command(async)]
fn slide_actions(st: State<'_, AppState>, kind: String, id: i64) -> Res<Vec<(String, i64)>> {
    wp_core::macros::slide_actions(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &kind, id).map_err(err)
}

#[tauri::command(async)]
fn slide_action_set(st: State<'_, AppState>, kind: String, id: i64, key: String, macro_id: Option<i64>) -> Res<()> {
    wp_core::macros::set_slide_action(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &kind, id, &key, macro_id).map_err(err)
}

#[tauri::command(async)]
fn timeline_get(st: State<'_, AppState>, kind: String, id: i64) -> Res<Option<wp_core::timelines::Timeline>> {
    wp_core::timelines::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &kind, id).map_err(err)
}

#[tauri::command(async)]
fn timeline_save(st: State<'_, AppState>, timeline: wp_core::timelines::Timeline) -> Res<()> {
    wp_core::timelines::save(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &timeline).map_err(err)
}

#[tauri::command(async)]
fn timeline_delete(st: State<'_, AppState>, kind: String, id: i64) -> Res<()> {
    wp_core::timelines::delete(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &kind, id).map_err(err)
}

/// Probable typos in lyrics of a language without a dictionary here, against the library's
/// own spelling of it.
#[tauri::command(async)]
fn spelling_check(st: State<'_, AppState>, lang: String, text: String) -> Res<Vec<wp_core::spelling::Suggestion>> {
    wp_core::spelling::check(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &lang, &text).map_err(err)
}

/// A song's tune (one verse, played once per verse).
#[tauri::command(async)]
fn tune_get(st: State<'_, AppState>, song_id: i64) -> Res<Option<wp_core::tunes::Tune>> {
    wp_core::tunes::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), song_id).map_err(err)
}

#[tauri::command(async)]
fn tune_set(st: State<'_, AppState>, song_id: i64, tune: Option<wp_core::tunes::Tune>) -> Res<()> {
    wp_core::tunes::set(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), song_id, tune.as_ref()).map_err(err)
}

/// The lectionary day and the church's readings for a date ("2026-11-29").
#[tauri::command(async)]
fn lectionary_for(st: State<'_, AppState>, date: String) -> Res<wp_core::lectionary::Readings> {
    wp_core::lectionary::readings(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &date).map_err(err)
}

/// The church's lectionary from a CSV file (replaces the one imported before).
#[tauri::command(async)]
fn lectionary_import(st: State<'_, AppState>, path: String) -> Res<wp_core::lectionary::ImportReport> {
    let bytes = std::fs::read(&path).map_err(err)?;
    let text = String::from_utf8_lossy(&bytes);
    let rep = wp_core::lectionary::import(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &text).map_err(err)?;
    applog::write("LIBRARY", &format!("lectionary imported: {} by date, {} by Sunday, {} skipped", rep.by_date, rep.by_sunday, rep.skipped));
    Ok(rep)
}

/// The hymn board: the open service's songs with their hymn numbers, and which is being
/// sung (a screen whose look is "Hymn board" shows them, like the boards on church walls).
#[derive(Serialize)]
struct BoardEntry {
    number: String,
    title: String,
    live: bool,
}

#[tauri::command(async)]
fn hymn_board(st: State<'_, AppState>) -> Res<Vec<BoardEntry>> {
    let Some(id) = *st.schedule_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner) else { return Ok(vec![]) };
    let live_song = match &*st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner) {
        Some(ProgramItem::Song { song_id, .. }) => Some(*song_id),
        _ => None,
    };
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let s = wp_core::schedule::load(&conn, id).map_err(err)?;
    let mut out = Vec::new();
    for it in s.items {
        if let wp_core::schedule::Item::Song { song_id, .. } = it {
            let number = conn
                .query_row("SELECT h.code || ' ' || n.number FROM song_number n JOIN hymnal h ON h.id = n.hymnal_id WHERE n.song_id = ?1 ORDER BY n.rowid LIMIT 1", [song_id], |r| r.get::<_, String>(0))
                .unwrap_or_default();
            let title = conn.query_row("SELECT title FROM song WHERE id = ?1", [song_id], |r| r.get::<_, String>(0)).unwrap_or_default();
            out.push(BoardEntry { number, title, live: live_song == Some(song_id) });
        }
    }
    Ok(out)
}

/// Songs out, one or many (as ProPresenter): `format` "wpp" (Worship Presenter, every
/// language), "openlyrics" (.xml, read by OpenLP, FreeShow…) or "text" (.txt). With
/// `one_per_song`, `path` is a folder and each song gets its own file; otherwise one file.
#[tauri::command(async)]
async fn songs_export(app: AppHandle, ids: Vec<i64>, format: String, path: String, one_per_song: bool) -> Res<usize> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let media = st.profile_dir().join("media");
        if ids.is_empty() {
            return Err("Choose at least one song.".to_string());
        }
        // language names, the app's own and the church's typed-in ones
        let custom: Vec<(String, String)> = conn
            .query_row("SELECT value FROM setting WHERE key = 'languages_custom'", [], |r| r.get::<_, String>(0))
            .ok()
            .and_then(|j| serde_json::from_str::<Vec<serde_json::Value>>(&j).ok())
            .unwrap_or_default()
            .iter()
            .filter_map(|v| Some((v.get("code")?.as_str()?.to_string(), v.get("name")?.as_str()?.to_string())))
            .collect();
        let lang_name = |c: &str| -> String {
            let known = [("en", "English"), ("fat", "Fante"), ("tw", "Twi"), ("ak", "Akan"), ("gaa", "Ga"), ("ga", "Ga"), ("ee", "Ewe"), ("dag", "Dagbani"), ("nzi", "Nzema"), ("ada", "Dangme"), ("ha", "Hausa"), ("yo", "Yoruba"), ("fr", "French"), ("es", "Spanish"), ("pt", "Portuguese")];
            known.iter().find(|(k, _)| *k == c).map(|(_, n)| n.to_string()).or_else(|| custom.iter().find(|(k, _)| k == c).map(|(_, n)| n.clone())).unwrap_or_else(|| c.to_string())
        };
        let ext = match format.as_str() {
            "wpp" => "wpp",
            "openlyrics" => "xml",
            "text" => "txt",
            _ => return Err("Unknown export format.".into()),
        };
        let one = |id: i64| -> Res<Vec<u8>> {
            Ok(match format.as_str() {
                "wpp" => wp_core::package::export(&conn, &media, &wp_core::package::Choice { song_ids: vec![id], ..Default::default() }).map_err(err)?,
                "openlyrics" => wp_core::song_export::openlyrics(&wp_core::songs::load(&conn, id).map_err(err)?).into_bytes(),
                _ => wp_core::song_export::text(&wp_core::songs::load(&conn, id).map_err(err)?, &lang_name).into_bytes(),
            })
        };
        let mut written = 0usize;
        if one_per_song {
            let dir = std::path::Path::new(&path);
            std::fs::create_dir_all(dir).map_err(err)?;
            let mut used: std::collections::HashSet<String> = std::collections::HashSet::new();
            for id in &ids {
                let title = wp_core::songs::load(&conn, *id).map_err(err)?.title;
                let base = wp_core::song_export::file_name(&title);
                let mut name = format!("{base}.{ext}");
                let mut n = 2;
                while used.contains(&name.to_lowercase()) || dir.join(&name).exists() {
                    name = format!("{base} ({n}).{ext}");
                    n += 1;
                }
                used.insert(name.to_lowercase());
                std::fs::write(dir.join(&name), one(*id)?).map_err(err)?;
                written += 1;
            }
        } else {
            let bytes = match format.as_str() {
                "wpp" => wp_core::package::export(&conn, &media, &wp_core::package::Choice { song_ids: ids.clone(), ..Default::default() }).map_err(err)?,
                "text" => {
                    let mut all = String::new();
                    for (k, id) in ids.iter().enumerate() {
                        if k > 0 {
                            all.push_str("\n\n— — —\n\n");
                        }
                        all.push_str(&wp_core::song_export::text(&wp_core::songs::load(&conn, *id).map_err(err)?, &lang_name));
                    }
                    all.into_bytes()
                }
                // OpenLyrics holds one song a file
                _ if ids.len() == 1 => one(ids[0])?,
                _ => return Err("OpenLyrics keeps one song a file: choose “One file per song”.".into()),
            };
            std::fs::write(&path, bytes).map_err(err)?;
            written = ids.len();
        }
        applog::write("EXPORT", &format!("{written} songs as {format} to {path}"));
        Ok(written)
    })
    .await
    .map_err(err)?
}

/// The app's own package (.wpp): songs in every language, themes, Bibles, props, macros.
/// What a package would carry, by name, before it is saved.
#[tauri::command(async)]
fn package_contents(st: State<'_, AppState>, choice: wp_core::package::Choice) -> Res<wp_core::package::Contents> {
    wp_core::package::contents(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &choice).map_err(err)
}

#[tauri::command(async)]
async fn package_export(app: AppHandle, choice: wp_core::package::Choice, path: String) -> Res<u64> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let _job = progress::Job::new("Making the package…");
        let bytes = wp_core::package::export(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &st.profile_dir().join("media"), &choice).map_err(err)?;
        std::fs::write(&path, &bytes).map_err(err)?;
        applog::write("PACKAGE", &format!("exported {} bytes to {path}", bytes.len()));
        Ok(bytes.len() as u64)
    })
    .await
    .map_err(err)?
}

#[tauri::command(async)]
async fn package_review(app: AppHandle, path: String) -> Res<wp_core::package::Review> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let bytes = std::fs::read(&path).map_err(err)?;
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        guard(|| wp_core::package::review(&conn, &bytes))?.map_err(err)
    })
    .await
    .map_err(err)?
}

#[tauri::command(async)]
async fn package_import(app: AppHandle, path: String, replace: bool) -> Res<wp_core::package::Report> {
    let a = app.clone();
    let rep = tauri::async_runtime::spawn_blocking(move || {
        let st = a.state::<AppState>();
        let job = progress::Job::new("Making a backup first…");
        let bytes = std::fs::read(&path).map_err(err)?;
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        wp_core::backup::create(&conn, &st.backups(), "before-package").map_err(err)?;
        job.says("Bringing in the package…");
        guard(|| wp_core::package::import(&conn, &st.profile_dir().join("media"), &bytes, replace))?.map_err(err)
    })
    .await
    .map_err(err)??;
    applog::write("PACKAGE", &format!("imported: {} songs added, {} replaced, {} skipped; {} themes; Bibles {:?}", rep.songs_added, rep.songs_replaced, rep.songs_skipped, rep.themes_added, rep.bibles_added));
    use tauri::Emitter;
    themes_changed(&app, &app.state::<AppState>());
    // the lists in every window refresh, as after a restore
    let _ = app.emit("library-restored", ());
    Ok(rep)
}

/// Songs imported as one language although EasyWorship has them in two: rebuilt with both
/// (a backup first). `path` is the EasyWorship folder holding Songs.db and SongWords.db.
#[tauri::command(async)]
fn songs_repair_bilingual(st: State<'_, AppState>, path: String) -> Res<wp_core::import::ew_songs::RepairReport> {
    let p = std::path::Path::new(&path);
    if !p.join("Songs.db").exists() || !p.join("SongWords.db").exists() {
        return Err("That folder does not hold Songs.db and SongWords.db (EasyWorship's Databases\\Data folder).".into());
    }
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    wp_core::backup::create(&conn, &st.backups(), "before-repair").map_err(err)?;
    let rep = wp_core::import::ew_songs::repair_bilingual(&conn, &p.join("Songs.db"), &p.join("SongWords.db")).map_err(err)?;
    applog::write("LIBRARY", &format!("two-language repair: {} found, {} repaired, {} not in the library", rep.bilingual, rep.repaired, rep.not_found));
    Ok(rep)
}

#[tauri::command(async)]
fn props_list(st: State<'_, AppState>) -> Res<Vec<wp_core::props::Prop>> {
    wp_core::props::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn prop_save(app: AppHandle, st: State<'_, AppState>, prop: wp_core::props::Prop) -> Res<i64> {
    let id = wp_core::props::save(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &prop).map_err(err)?;
    use tauri::Emitter;
    let _ = app.emit("props-changed", id);
    Ok(id)
}

#[tauri::command(async)]
fn prop_delete(app: AppHandle, st: State<'_, AppState>, id: i64) -> Res<()> {
    wp_core::props::delete(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)?;
    // no longer shown either
    let showing: Vec<i64> = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).props.iter().copied().filter(|p| *p != id).collect();
    let _ = set_props(app.clone(), st.clone(), showing);
    use tauri::Emitter;
    let _ = app.emit("props-changed", id);
    Ok(())
}

#[tauri::command(async)]
fn set_stage_message(app: AppHandle, st: State<'_, AppState>, message: Option<String>) -> Res<LiveState> {
    let next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).apply(Command::SetStageMessage { message });
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

// ---------- fonts ----------

/// Fonts installed on this computer (read once, then remembered).
#[tauri::command]
async fn list_fonts() -> Vec<fonts::FontFamily> {
    static CACHE: std::sync::OnceLock<Vec<fonts::FontFamily>> = std::sync::OnceLock::new();
    if let Some(c) = CACHE.get() {
        return c.clone();
    }
    let list = tauri::async_runtime::spawn_blocking(fonts::installed).await.unwrap_or_default();
    CACHE.get_or_init(|| list).clone()
}

// ---------- PowerPoint and PDF ----------

#[derive(Serialize)]
struct PresentationPlan {
    /// "done" (a deck was made) or "render_pdf" (the window draws the PDF's pages)
    stage: String,
    /// "powerpoint", "libreoffice", "pdf" or "text_only"
    method: String,
    title: String,
    deck_id: Option<i64>,
    /// the PDF to draw, relative to the media folder
    pdf: Option<String>,
    token: Option<String>,
    warnings: Vec<String>,
}

/// Windows PowerShell by its full path, so a program named "powershell" earlier in
/// PATH cannot stand in for it.
pub(crate) fn powershell_exe() -> PathBuf {
    std::env::var_os("SystemRoot")
        .map(|r| PathBuf::from(r).join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe"))
        .filter(|p| p.exists())
        .unwrap_or_else(|| PathBuf::from("powershell"))
}

/// Runs a program and gives up after `secs` (PowerPoint or LibreOffice can hang on a bad file).
fn run_with_timeout(mut cmd: std::process::Command, secs: u64) -> Result<bool, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window
    }
    let mut child = cmd.stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().map_err(|e| e.to_string())?;
    let start = Instant::now();
    loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            return Ok(status.success());
        }
        if start.elapsed().as_secs() > secs {
            let _ = child.kill();
            return Err("took too long".into());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
}

/// Imports a PowerPoint (.pptx, .ppt, .odp) or PDF into Presentations.
#[tauri::command]
async fn presentation_import(app: AppHandle, path: String) -> Res<PresentationPlan> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let media = st.profile_dir().join("media");
        let src = PathBuf::from(&path);
        let title = src.file_stem().map(|s| s.to_string_lossy().replace(['_', '-'], " ")).unwrap_or_else(|| "Presentation".into());
        let ext = src.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        let token = format!("{:x}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        let work = media.join("tmp").join(&token);
        std::fs::create_dir_all(&work).map_err(err)?;
        let plan = |stage: &str, method: &str, deck_id: Option<i64>, pdf: Option<String>, warnings: Vec<String>| PresentationPlan {
            stage: stage.into(),
            method: method.into(),
            title: title.clone(),
            deck_id,
            pdf,
            token: Some(token.clone()),
            warnings,
        };
        if ext == "pdf" {
            std::fs::copy(&src, work.join("source.pdf")).map_err(err)?;
            return Ok(plan("render_pdf", "pdf", None, Some(format!("tmp/{token}/source.pdf")), vec![]));
        }
        if !["pptx", "ppt", "pps", "ppsx", "odp"].contains(&ext.as_str()) {
            return Err("Choose a PowerPoint (.pptx, .ppt) or PDF file.".into());
        }
        let mut warnings = Vec::new();
        // 1. PowerPoint itself (Windows): exact pictures of every slide
        if cfg!(windows) {
            let mut cmd = std::process::Command::new(powershell_exe());
            cmd.args(["-NoProfile", "-NonInteractive", "-Command", &wp_core::presentations::powerpoint_script(&src, &work)]);
            match run_with_timeout(cmd, 180) {
                Ok(true) => {
                    let mut files: Vec<PathBuf> = std::fs::read_dir(&work).map_err(err)?.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.extension().map_or(false, |e| e == "png")).collect();
                    files.sort();
                    if !files.is_empty() {
                        let pics: Vec<(String, Vec<u8>)> = files.iter().filter_map(|f| std::fs::read(f).ok().map(|b| ("png".to_string(), b))).collect();
                        let id = wp_core::presentations::deck_from_pictures(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &media, &title, &pics).map_err(err)?;
                        let _ = std::fs::remove_dir_all(&work);
                        return Ok(plan("done", "powerpoint", Some(id), None, vec!["Animations and slide transitions inside the PowerPoint are not kept; each slide is a picture.".into()]));
                    }
                }
                Ok(false) => warnings.push("PowerPoint is not installed or could not open the file.".into()),
                Err(e) => warnings.push(format!("PowerPoint {e}.")),
            }
        }
        // 2. LibreOffice: convert to PDF, then the window draws the pages
        for soffice in wp_core::presentations::soffice_candidates() {
            let mut cmd = std::process::Command::new(&soffice);
            cmd.args(["--headless", "--norestore", "--convert-to", "pdf", "--outdir"]).arg(&work).arg(&src);
            if let Ok(true) = run_with_timeout(cmd, 180) {
                let pdf = std::fs::read_dir(&work).ok().and_then(|d| d.filter_map(|e| e.ok()).map(|e| e.path()).find(|p| p.extension().map_or(false, |e| e == "pdf")));
                if let Some(pdf) = pdf {
                    let _ = std::fs::rename(&pdf, work.join("source.pdf"));
                    return Ok(plan("render_pdf", "libreoffice", None, Some(format!("tmp/{token}/source.pdf")), vec![]));
                }
            }
        }
        // 3. Read the .pptx here: the words of every slide, and what was left out
        if ext != "pptx" && ext != "ppsx" {
            return Err("This older PowerPoint file needs PowerPoint or LibreOffice on this computer. Save it as .pptx or PDF, or install LibreOffice (free).".into());
        }
        let slides = guard(|| wp_core::presentations::read_pptx(&src))?.map_err(err)?;
        let id = wp_core::presentations::deck_from_text(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &title, &slides).map_err(err)?;
        let _ = std::fs::remove_dir_all(&work);
        warnings.push("Neither PowerPoint nor LibreOffice is on this computer, so only the words of each slide were kept. Install LibreOffice (free) for full slides.".into());
        warnings.extend(wp_core::presentations::loss_report(&slides));
        Ok(plan("done", "text_only", Some(id), None, warnings))
    })
    .await
    .map_err(err)?
}

/// One drawn PDF page, sent as raw bytes. Headers: x-token, x-index, x-ext.
#[tauri::command(async)]
fn presentation_page(st: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> Res<()> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("Expected picture bytes.".into()) };
    let h = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    let token = h("x-token").filter(|t| t.chars().all(|c| c.is_ascii_hexdigit())).ok_or("Missing import token.")?;
    let index: usize = h("x-index").and_then(|i| i.parse().ok()).ok_or("Missing page number.")?;
    let ext = if h("x-ext").as_deref() == Some("png") { "png" } else { "jpg" };
    let dir = st.profile_dir().join("media").join("tmp").join(&token);
    std::fs::create_dir_all(&dir).map_err(err)?;
    std::fs::write(dir.join(format!("page-{index:04}.{ext}")), bytes).map_err(err)
}

/// All pages are in: make the deck and tidy up.
#[tauri::command(async)]
fn presentation_finish(st: State<'_, AppState>, token: String, title: String) -> Res<i64> {
    if !token.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Bad import token.".into());
    }
    let media = st.profile_dir().join("media");
    let dir = media.join("tmp").join(&token);
    let mut files: Vec<PathBuf> = std::fs::read_dir(&dir).map_err(err)?.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.file_name().map_or(false, |n| n.to_string_lossy().starts_with("page-"))).collect();
    files.sort();
    let pics: Vec<(String, Vec<u8>)> = files
        .iter()
        .filter_map(|f| Some((f.extension()?.to_string_lossy().into_owned(), std::fs::read(f).ok()?)))
        .collect();
    let id = wp_core::presentations::deck_from_pictures(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &media, &title, &pics).map_err(err)?;
    let _ = std::fs::remove_dir_all(&dir);
    Ok(id)
}

// ---------- EasyWorship Options ----------

#[tauri::command(async)]
fn output_configs(st: State<'_, AppState>) -> Res<Vec<wp_core::options::OutputConfig>> {
    wp_core::options::outputs(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn output_config(st: State<'_, AppState>, role: String) -> Res<wp_core::options::OutputConfig> {
    wp_core::options::output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &role).map_err(err)
}

/// Saves an output's options; an open output is rebuilt with them straight away, and an NDI
/// stream restarts by itself when the change needs it. Returns a remark when it was saved
/// but something could not start (no NDI Runtime, no sound to send).
#[tauri::command]
async fn save_output_config(app: AppHandle, config: wp_core::options::OutputConfig) -> Res<Option<String>> {
    use wp_core::options::NdiStep;
    let st = app.state::<AppState>();
    let before = wp_core::options::output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &config.role).ok();
    wp_core::options::save_output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &config).map_err(err)?;
    let _ = app.emit("output-config-changed", config.role.clone());
    // only a change of where or how the picture is sent touches the window or the stream:
    // a look, layers, a mask or themes are redrawn in place, so the screens never blink
    // (Looks switch these during a service)
    let key = format!("out-{}", config.role);
    let step = wp_core::options::ndi_step(before.as_ref(), &config, st.ndi.wants(&config.role));
    if let Some((windows, ndi)) = st.screens_off.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_mut() {
        // the screens are switched off: they come back on as saved now
        if step == NdiStep::Start {
            windows.retain(|(r, _)| *r != config.role);
            ndi.push(config.role.clone());
        } else if config.ndi.is_none() && ndi.contains(&config.role) {
            ndi.retain(|r| *r != config.role);
            windows.push((config.role.clone(), config.display_index));
        }
        return Ok(None);
    }
    let remark = match (step, config.ndi) {
        (NdiStep::Start | NdiStep::Restart, Some(f)) => match start_ndi_output(&app, &config.role, f) {
            Ok(remark) => remark,
            Err(e) => Some(e),
        },
        (NdiStep::Sound, Some(f)) => st.ndi.sound(&key, f.sound).err(),
        (NdiStep::Stop, _) => {
            stop_ndi_output(&app, &config.role);
            None
        }
        _ => None,
    };
    let placed = |c: &wp_core::options::OutputConfig| (c.display_index, c.custom.map(|r| (r.x, r.y, r.w, r.h)), c.alpha);
    if config.ndi.is_none() && before.as_ref().map_or(true, |b| placed(b) != placed(&config)) {
        let open = st.outputs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(&config.role).copied();
        if let Some(display) = open {
            build_output(&app, &config.role, display)?;
        }
    }
    Ok(remark)
}

#[tauri::command(async)]
fn service_intervals(st: State<'_, AppState>) -> Res<Vec<wp_core::options::Interval>> {
    wp_core::options::intervals(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn save_service_interval(st: State<'_, AppState>, interval: wp_core::options::Interval) -> Res<i64> {
    wp_core::options::save_interval(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &interval).map_err(err)
}

#[tauri::command(async)]
fn delete_service_interval(st: State<'_, AppState>, id: i64) -> Res<()> {
    wp_core::options::delete_interval(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)
}

#[tauri::command(async)]
fn current_service_interval(st: State<'_, AppState>) -> Option<String> {
    wp_core::options::current_interval(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).ok().flatten()
}

#[tauri::command(async)]
fn usage_report(st: State<'_, AppState>, from: String, to: String) -> Res<Vec<wp_core::options::UsageRow>> {
    wp_core::options::usage_report(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &from, &to).map_err(err)
}

/// Writes the song usage report as CSV (for a spreadsheet or CCLI's website).
#[tauri::command(async)]
fn save_usage_report(st: State<'_, AppState>, from: String, to: String, path: String) -> Res<usize> {
    let rows = wp_core::options::usage_report(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &from, &to).map_err(err)?;
    std::fs::write(&path, wp_core::options::usage_csv(&rows)).map_err(err)?;
    Ok(rows.len())
}

// ---------- EasyWorship-style library ----------

#[tauri::command(async)]
fn song_tree(st: State<'_, AppState>) -> Res<wp_core::browse::SongTree> {
    wp_core::browse::song_tree(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn browse_songs(st: State<'_, AppState>, scope: wp_core::browse::Scope, query: String) -> Res<Vec<wp_core::browse::SongRow>> {
    wp_core::browse::browse_songs(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &scope, &query).map_err(err)
}

#[tauri::command(async)]
fn collection_create(st: State<'_, AppState>, name: String) -> Res<i64> {
    wp_core::browse::create_collection(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &name).map_err(err)
}

#[tauri::command(async)]
fn collection_rename(st: State<'_, AppState>, id: i64, name: String) -> Res<()> {
    wp_core::browse::rename_collection(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, &name).map_err(err)
}

#[tauri::command(async)]
fn collection_delete(st: State<'_, AppState>, id: i64) -> Res<()> {
    wp_core::browse::delete_collection(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)
}

#[tauri::command(async)]
fn collection_add(st: State<'_, AppState>, id: i64, song_ids: Vec<i64>) -> Res<usize> {
    wp_core::browse::add_to_collection(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, &song_ids).map_err(err)
}

#[tauri::command(async)]
fn collection_remove(st: State<'_, AppState>, id: i64, song_ids: Vec<i64>) -> Res<()> {
    wp_core::browse::remove_from_collection(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id, &song_ids).map_err(err)
}

#[tauri::command(async)]
fn browse_chapter(st: State<'_, AppState>, version: String, typed: String) -> Res<wp_core::browse::ChapterView> {
    wp_core::browse::browse_chapter(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &version, &typed).map_err(err)
}

/// Verses containing the words typed (Bible word search).
#[tauri::command]
async fn search_bible(app: AppHandle, versions: Vec<String>, query: String) -> Res<Vec<wp_core::browse::VerseHit>> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        // one Bible chosen: its own words, else English words shown in that Bible
        if versions.len() == 1 {
            wp_core::browse::search_bible_in(&conn, &versions[0], &query, 200).map_err(err)
        } else {
            wp_core::browse::search_bible_forgiving(&conn, &versions, &query, 200).map_err(err)
        }
    })
    .await
    .map_err(err)?
}

#[tauri::command(async)]
fn rebuild_search(st: State<'_, AppState>) -> Res<usize> {
    wp_core::browse::rebuild_search(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn reset_song_looks(st: State<'_, AppState>) -> Res<usize> {
    wp_core::browse::reset_song_looks(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

// ---------- NDI ----------

#[derive(Serialize)]
struct NdiSource {
    source: String,
    name: String,
    seconds: u64,
    fps: u32,
    captured: u64,
    sent: u64,
    process_ms: f64,
    connections: u64,
    width: u64,
    height: u64,
    audio: bool,
}

#[derive(Serialize)]
struct NdiStatus {
    runtime: Option<String>,
    problem: Option<String>,
    capture_supported: bool,
    sources: Vec<NdiSource>,
}

#[tauri::command(async)]
fn vcam_status(app: AppHandle) -> vcam::Status {
    vcam::status(&app)
}

/// The virtual camera shows this screen; None turns it off.
#[tauri::command(async)]
fn vcam_set(app: AppHandle, role: Option<String>) -> Res<()> {
    vcam::set(&app, role.as_deref())
}

/// Puts the virtual camera in this computer (Windows asks for permission), or takes it out.
#[tauri::command(async)]
fn vcam_setup(app: AppHandle, put_in: bool) -> Res<()> {
    vcam::setup(&app, put_in)
}

#[tauri::command(async)]
fn ndi_status(st: State<'_, AppState>) -> NdiStatus {
    let (runtime, problem) = match st.ndi.runtime() {
        Ok(rt) => (Some(format!("{} ({})", rt.version, rt.path.display())), None),
        Err(e) => (None, Some(e)),
    };
    let sources = st
        .ndi
        .jobs
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .iter()
        .filter(|(_, j)| !j.stop.load(std::sync::atomic::Ordering::Relaxed))
        .map(|(k, j)| {
            let s = &j.stats;
            let ld = |a: &std::sync::atomic::AtomicU64| a.load(std::sync::atomic::Ordering::Relaxed);
            NdiSource {
                source: k.clone(),
                name: j.name.clone(),
                seconds: j.started.elapsed().as_secs(),
                fps: j.fps,
                captured: ld(&s.captured),
                sent: ld(&s.sent),
                process_ms: ld(&s.process_us) as f64 / 1000.0,
                connections: ld(&s.connections),
                width: ld(&s.width),
                height: ld(&s.height),
                audio: j.audio.is_some(),
            }
        })
        .collect();
    NdiStatus { runtime, problem, capture_supported: cfg!(windows), sources }
}

/// "NDI SDK WIN64 12:51:52 Apr 13 2026 6.3.2.0" → "6.3.2.0".
fn short_ndi_version(v: &str) -> &str {
    v.split_whitespace().rev().find(|w| w.contains('.') && w.chars().all(|c| c.is_ascii_digit() || c == '.')).unwrap_or(v)
}

/// "Test NDI": sends a test picture, looks for it on the network, receives it back, and
/// says in plain words what works and what does not.
#[tauri::command]
async fn ndi_self_test(app: AppHandle) -> Res<Vec<check::Check>> {
    tauri::async_runtime::spawn_blocking(move || {
        let c = |id: &str, label: &str, status: &str, detail: String| check::Check { id: id.into(), label: label.into(), status: status.into(), detail, fix: None };
        let st = app.state::<AppState>();
        let rt = match st.ndi.runtime() {
            Ok(rt) => rt,
            Err(e) => {
                applog::write("NDI", &format!("test: {e}"));
                return vec![c("runtime", "NDI on this computer", "bad", "The NDI Runtime is not installed. Install it (free, from ndi.video), then restart Worship Presenter.".into())];
            }
        };
        let mut out = vec![c("runtime", "NDI on this computer", "ok", format!("Installed (version {}).", short_ndi_version(&rt.version)))];
        match ndi::test_facts(&st.ndi) {
            Ok(f) => {
                applog::write("NDI", &format!("test: {f:?}"));
                out.extend(ndi::test_report(&f).into_iter().map(|(id, label, status, detail)| c(&id, &label, status, detail)));
            }
            Err(e) => {
                applog::write("NDI", &format!("test: {e}"));
                out.push(c("send", "Sending", "bad", e));
            }
        }
        out
    })
    .await
    .map_err(err)
}

/// What the NDI lower third shows now (the same rules as the lower-third output):
/// song and scripture words; nothing for media, announcements, Blank, Logo or held.
pub(crate) fn ndi_content(st: &AppState, role: &str) -> (wp_render::Content, serde_json::Value, String, bool) {
    let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let item = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let slides = st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let caption = st.caption.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let rev = *st.theme_rev.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    // the theme is read again only when themes change (this runs 20 times a second)
    static CACHE: std::sync::LazyLock<Mutex<Option<(u64, serde_json::Value, bool)>>> = std::sync::LazyLock::new(|| Mutex::new(None));
    let brand = {
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let get = |k: &str| conn.query_row("SELECT value FROM setting WHERE key = ?1", [k], |r| r.get::<_, String>(0)).ok();
        wp_render::Brand::from_settings(get("brand_colors").as_deref(), get("brand_font").as_deref(), get("brand_heading_font").as_deref())
    };
    // the screen's own theme (a lower third chosen for the stream), its scripture layout for
    // readings; else the service's lower third
    let screen = {
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        wp_core::options::output(&conn, role).ok().and_then(|c| c.theme_id)
    };
    let reading = matches!(item, Some(ProgramItem::Scripture { .. }));
    // the cache key includes the brand, the screen's theme and songs or readings, so a change
    // to any of them re-reads the theme
    let rev = rev.wrapping_mul(1_000_003).wrapping_add(brand.key()).wrapping_mul(31).wrapping_add(screen.unwrap_or(-1) as u64).wrapping_mul(2).wrapping_add(reading as u64);
    let cached = CACHE.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone().filter(|(r, _, _)| *r == rev);
    let (theme, has_clock) = match cached {
        Some((_, t, c)) => (t, c),
        None => {
            let t = {
                let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                wp_core::themes::for_screen(&conn, screen, true, if reading { "scripture" } else { "song" }, None)
            };
            let t = brand.resolve(&t);
            let c = t.to_string().contains("\"clock\"");
            *CACHE.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some((rev, t.clone(), c));
            (t, c)
        }
    };
    let clock_now = if has_clock {
        st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT strftime('%H:%M', 'now', 'localtime')", [], |r| r.get::<_, String>(0)).unwrap_or_default()
    } else {
        String::new()
    };
    let mut c = wp_render::Content { clock: clock_now, ..Default::default() };
    // the lower third's own Words switch (Settings → Outputs → Layers)
    let words_on = {
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        wp_core::options::output(&conn, role).ok().map_or(true, |o| o.layers.map_or(true, |l| l.words))
    };
    let words = words_on && matches!(item, Some(ProgramItem::Song { .. }) | Some(ProgramItem::Scripture { .. }));
    let showing = matches!(live.mode, Mode::Live | Mode::Clear);
    if words && showing {
        c.first = live.slide_idx == 0;
        c.last = live.slide_idx + 1 >= slides.len();
        if let Some(s) = slides.get(live.slide_idx) {
            c.primary = s.primary.clone();
            c.second = s.second.clone();
            if let Some(ProgramItem::Song { song_id, .. }) = item {
                c.section = Some(section_name(&s.label)).filter(|n| !n.is_empty());
                c.title = caption.clone();
                c.copyright = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT copyright FROM song WHERE id = ?1", [song_id], |r| r.get::<_, Option<String>>(0)).ok().flatten();
            } else {
                c.reference = caption.clone();
            }
        }
        c.hide_text = live.mode == Mode::Clear;
        c.text_scale = live.text_scale;
        c.text_shift = live.text_shift;
    }
    c.alert = live.alert.as_ref().filter(|a| a.on_stream).map(|a| a.text.clone());
    if matches!(live.subtitles.as_deref(), Some("stream") | Some("both")) {
        let (text, at) = st.caption_now.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
        if at.map_or(false, |t| t.elapsed().as_secs() < 6) {
            c.subtitle = Some(text);
        }
    }
    // Blank, Logo, or nothing with words live: the whole lower third goes, its band too (as
    // on a monitor), and only messages and subtitles are left
    let on_air = words && showing;
    let cfg = wp_core::options::output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), role).ok();
    let theme = lower_third_on_air(lower_bg(theme, cfg.as_ref(), &live), on_air);
    let theme = if live.mode == Mode::Clear { cleared(theme, true) } else { theme };
    let clock = has_clock && on_air;
    let sig = format!("{on_air}|{}|{}|{:?}|{:?}|{:?}|{:?}|{}|{}|{}|{}", live.revision, rev, c.primary, c.alert, c.subtitle, c.reference, c.hide_text, c.text_scale, c.text_shift, theme["background"]);
    (c, theme, sig, clock)
}

/// Clear: everything but the background goes. A lower third keeps only a plain colour (the
/// green that is keyed out): a picture over the stream without its words says nothing.
fn cleared(mut theme: serde_json::Value, lower: bool) -> serde_json::Value {
    theme["layers"] = serde_json::json!([]);
    if lower && matches!(theme["background"]["kind"].as_str(), Some("image" | "video" | "art")) {
        theme["background"] = serde_json::json!({ "kind": "transparent" });
    }
    theme
}

/// The lower third's theme while its words are on air, else nothing at all (see-through);
/// how it comes and goes stays the theme's own.
fn lower_third_on_air(mut theme: serde_json::Value, on_air: bool) -> serde_json::Value {
    if !on_air {
        theme["background"] = serde_json::json!({ "kind": "transparent" });
        theme["layers"] = serde_json::json!([]);
    }
    theme
}

/// Whether a screen shows pictures now: its media layer is on, and so is Media in Live.
fn shows_media(cfg: &wp_core::options::OutputConfig, live: &LiveState) -> bool {
    cfg.layers.unwrap_or_else(|| wp_core::options::look_layers(&cfg.look)).media && !live.media_off && !cfg.large_print
}

/// What is behind a lower third's words: with its media layer off no picture or video (see-through,
/// so the stream keeps its camera; the band stays); else the picked background when it takes them.
fn lower_bg(mut theme: serde_json::Value, cfg: Option<&wp_core::options::OutputConfig>, live: &LiveState) -> serde_json::Value {
    let Some(c) = cfg.filter(|c| c.look == "lower") else { return theme };
    if shows_media(c, live) {
        return screen_bg(theme, cfg, live);
    }
    if matches!(theme["background"]["kind"].as_str(), Some("image" | "video" | "art")) {
        theme["background"] = serde_json::json!({ "kind": "transparent" });
    }
    theme
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Whether a screen takes the background picked from the Backgrounds panel: as set, else
/// a full screen does and the others do not.
pub(crate) fn takes_backgrounds(c: Option<&wp_core::options::OutputConfig>) -> bool {
    c.map_or(true, |c| c.takes_backgrounds.unwrap_or(c.look == "full"))
}

/// The theme with the picked background in place of its own, on a screen that takes it.
fn screen_bg(mut theme: serde_json::Value, cfg: Option<&wp_core::options::OutputConfig>, live: &LiveState) -> serde_json::Value {
    if let Some(b) = live.background.as_ref().filter(|_| takes_backgrounds(cfg)) {
        let keep = theme["background"].clone();
        theme["background"] = serde_json::json!({
            "kind": "image",
            "color": keep["color"].as_str().unwrap_or("#000000"),
            // the built-in drawing sends still pictures: a video gives its still picture
            "image": if b.kind == "image" { Some(b.src.clone()) } else { b.poster.clone() },
            "fit": "cover",
            "dim": keep["dim"].as_f64().unwrap_or(0.0),
        });
        // the theme's treatment of its picture goes on the picked one too, as on the screens
        for k in ["dimHow", "blur", "zoom", "grey"] {
            if !keep[k].is_null() {
                theme["background"][k] = keep[k].clone();
            }
        }
    }
    theme
}

/// What a full-screen output sent over NDI shows (the same choices as its window would
/// make): the item's theme, else the output's, else the rules', else the default; Blank,
/// Logo and Clear; pictures, presentation slides, and a video's preview picture.
pub(crate) fn full_content(st: &AppState, role: &str) -> (wp_render::Content, serde_json::Value, String, bool) {
    let (mut c, _lt, _sig, _clock) = ndi_content(st, role);
    let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let item = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let slides = st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let caption = st.caption.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let rev = *st.theme_rev.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let cfg = wp_core::options::output(&conn, role).ok();
    let setting = |k: &str| conn.query_row("SELECT value FROM setting WHERE key = ?1", [k], |r| r.get::<_, String>(0)).ok();
    let brand = wp_render::Brand::from_settings(setting("brand_colors").as_deref(), setting("brand_font").as_deref(), setting("brand_heading_font").as_deref());
    let picture = |path: &str, fit: &str| serde_json::json!({ "background": { "kind": "image", "color": "#000000", "image": format!("media:{path}"), "fit": fit, "dim": 0 }, "layers": [] });
    let black = serde_json::json!({ "background": { "kind": "color", "color": "#000000" }, "layers": [] });
    let clear = serde_json::json!({ "background": { "kind": "transparent" }, "layers": [] });
    // (a canvas is see-through between its views; each keeps its own background)
    let alpha = cfg.as_ref().map_or(false, |c| c.alpha && c.look != "canvas");
    let mut theme = match live.mode {
        Mode::Blank => {
            if cfg.as_ref().map_or(false, |c| c.on_blank == "transparent") || alpha { clear.clone() } else { black.clone() }
        }
        Mode::Logo => {
            let logo = setting("logo_media_id").and_then(|id| id.parse::<i64>().ok()).and_then(|id| wp_core::media::get(&conn, &st.profile_dir().join("media"), id).ok());
            match logo {
                Some(m) if m.kind == "image" => picture(&m.path, "cover"),
                Some(m) => m.thumb.as_deref().map(|t| picture(t, "cover")).unwrap_or_else(|| black.clone()),
                None => black.clone(),
            }
        }
        _ => match &item {
            // the screen's one theme (its scripture layout for readings); an item's own theme
            // or the rules' only on the main screen
            Some(ProgramItem::Song { song_id, theme_id, .. }) => {
                let own = if role == "main" { theme_id.or_else(|| wp_core::theme_rules::for_song(&conn, *song_id).ok().flatten()) } else { None };
                screen_bg(wp_core::themes::for_screen(&conn, cfg.as_ref().and_then(|c| c.theme_id), false, "song", own), cfg.as_ref(), &live)
            }
            Some(ProgramItem::Scripture { versions, theme_id, .. }) => {
                let own = if role == "main" { theme_id.or_else(|| wp_core::theme_rules::for_scripture(&conn, versions).ok().flatten()) } else { None };
                screen_bg(wp_core::themes::for_screen(&conn, cfg.as_ref().and_then(|c| c.theme_id), false, "scripture", own), cfg.as_ref(), &live)
            }
            Some(ProgramItem::Announcement { .. }) => {
                let s = slides.get(live.slide_idx);
                match s.and_then(|s| s.image.clone()) {
                    Some(img) => picture(&img, "contain"),
                    None => {
                        if let Some(s) = s {
                            c.primary = s.primary.clone();
                            c.title = caption.clone();
                        }
                        wp_core::themes::for_kind(&conn, "announcement").unwrap_or(black.clone())
                    }
                }
            }
            Some(ProgramItem::Media { media_id, .. }) => match wp_core::media::get(&conn, &st.profile_dir().join("media"), *media_id) {
                Ok(m) => {
                    let fit = if m.fit.as_deref() == Some("fill") { "cover" } else { "contain" };
                    match m.kind.as_str() {
                        "image" => picture(&m.path, fit),
                        // the built-in renderer sends still pictures: a video shows its preview
                        "video" => m.thumb.as_deref().map(|t| picture(t, fit)).unwrap_or(black.clone()),
                        _ => black.clone(),
                    }
                }
                Err(_) => black.clone(),
            },
            Some(ProgramItem::Header { .. }) | Some(ProgramItem::Web { .. }) => black.clone(),
            None => black.clone(),
        },
    };
    drop(conn);
    // the full-screen look shows song and scripture words (the lower-third rules aside)
    if matches!(live.mode, Mode::Live | Mode::Clear) {
        if let (Some(ProgramItem::Song { .. }) | Some(ProgramItem::Scripture { .. }), Some(s)) = (&item, slides.get(live.slide_idx)) {
            c.primary = s.primary.clone();
            c.second = s.second.clone();
        }
    }
    // see-through behind the words; a live picture or video is the frame itself and stays
    // (it was wiped here, so a lower third with its media layer on sent nothing)
    let full_frame = live_shows_full_frame(&live, &item, &slides);
    if alpha && !full_frame {
        theme["background"] = serde_json::json!({ "kind": "transparent" });
    }
    if live.mode == Mode::Clear {
        // (a slide of a presentation is a picture of its words: it goes too)
        let picture_slide = matches!(item, Some(ProgramItem::Announcement { .. })) && slides.get(live.slide_idx).is_some_and(|s| s.image.is_some());
        theme = if picture_slide { if alpha { clear } else { black } } else { cleared(theme, false) };
    }
    let theme = brand.resolve(&theme);
    let has_clock = theme.to_string().contains("\"clock\"");
    let sig = format!("{}|{}|{:?}|{}|{:?}|{:?}|{}|{}|{}", live.revision, rev, live.mode, brand.key(), c.primary, c.alert, c.text_scale, c.text_shift, theme.to_string().len());
    (c, theme, sig, has_clock)
}

/// Whether what is live is a picture, video or picture slide that fills the frame.
fn live_shows_full_frame(live: &LiveState, item: &Option<ProgramItem>, slides: &[Slide]) -> bool {
    matches!(live.mode, Mode::Live | Mode::Clear)
        && match item {
            Some(ProgramItem::Media { .. } | ProgramItem::Web { .. }) => true,
            Some(ProgramItem::Announcement { .. }) => live.mode == Mode::Live && slides.get(live.slide_idx).is_some_and(|s| s.image.is_some()),
            _ => false,
        }
}

/// A screen's layers: its own choice, or its look's.
pub(crate) fn screen_layers(conn: &rusqlite::Connection, role: &str) -> wp_core::options::Layers {
    match wp_core::options::output(conn, role) {
        Ok(c) => c.layers.unwrap_or_else(|| wp_core::options::look_layers(&c.look)),
        Err(_) => wp_core::options::look_layers(if role == "alternate" { "lower" } else { "full" }),
    }
}

/// A screen canvas for the built-in NDI renderer (used when the output window cannot be
/// captured): each view drawn at its own size and stacked in order. Cameras and moving
/// video need the output window; a video shows its picture here. `None`: this screen is
/// not a canvas. `Some(None)`: nothing changed since `last`.
pub(crate) fn canvas_frame(st: &AppState, role: &str, r: &mut wp_render::Renderer, width: u32, height: u32, last: &str) -> Option<Option<(Vec<u8>, String)>> {
    use wp_core::canvas::{Canvas, Content as Piece, View};
    let media_dir = st.profile_dir().join("media");
    let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let (cfg, logo, now) = {
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut cfg = wp_core::options::output(&conn, role).ok()?;
        // a squeeze back is drawn as a canvas here (without its movement)
        let hidden = live.item_idx.is_some() && matches!(live.mode, Mode::Blank | Mode::Logo);
        let squeeze = live.squeeze.clone().filter(|_| !hidden).and_then(|q| wp_core::squeeze::get(&conn, q.id).ok().flatten()).filter(|s| wp_core::squeeze::plays_on(s, role, &cfg.look));
        if cfg.look != "canvas" && squeeze.is_none() {
            return None;
        }
        if let Some(s) = squeeze {
            let part = match cfg.look.as_str() { "lower" => "lower", "words" => "words", _ => "full" };
            let mut c = s.canvas;
            for v in c.views.iter_mut().filter(|v| v.content == Piece::Program) {
                v.content = Piece::Words { part: part.into() };
            }
            if cfg.look == "lower" {
                c.background = "#00000000".into();
            }
            cfg.canvas = Some(c);
        }
        let logo = conn
            .query_row("SELECT value FROM setting WHERE key = 'logo_media_id'", [], |r| r.get::<_, String>(0))
            .ok()
            .and_then(|id| id.parse::<i64>().ok())
            .and_then(|id| wp_core::media::get(&conn, &media_dir, id).ok());
        let now = conn.query_row("SELECT strftime('%H:%M|%H:%M:%S', 'now', 'localtime')", [], |r| r.get::<_, String>(0)).unwrap_or_default();
        (cfg, logo, now)
    };
    let canvas = cfg.canvas.clone().filter(|c| !c.views.is_empty()).unwrap_or_else(|| Canvas {
        views: vec![View { id: "main".into(), name: "Main".into(), x: 0.0, y: 0.0, w: 100.0, h: 100.0, content: Piece::Words { part: "full".into() }, background: None, opacity: 1.0, border: None, radius: 0.0, style: None }],
        background: "#000000".into(),
        ..Canvas::default()
    });
    let canvas = Canvas { background: if cfg.alpha { "#00000000".into() } else { canvas.background }, ..canvas };
    let mode = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).mode.clone();
    let pieces_on = !matches!(mode, Mode::Blank) || cfg.on_blank == "ignore";
    let wants = |f: &dyn Fn(&Piece) -> bool| canvas.views.iter().any(|v| f(&v.content));
    let full = wants(&|c| matches!(c, Piece::Words { part } if part != "lower")).then(|| full_content(st, role));
    let lower = wants(&|c| matches!(c, Piece::Words { part } if part == "lower")).then(|| ndi_content(st, role));
    // the time left, in whole seconds, for a countdown view
    let left = |of: &str| -> String {
        let at = wp_core::cues::now_ms();
        match of {
            "back" => live.squeeze.as_ref().and_then(|q| q.until_ms).map(|t| t - at),
            _ => live.timer.as_ref().map(|t| t.left_ms(at)),
        }
        .map(time_left)
        .unwrap_or_default()
    };
    let lefts = [left("timer"), left("back")];
    let counts = wants(&|c| matches!(c, Piece::Countdown { .. }));
    let (minute, second) = now.split_once('|').unwrap_or((now.as_str(), now.as_str()));
    let clock_sig = canvas.views.iter().filter_map(|v| match &v.content { Piece::Clock { seconds, .. } => Some(if *seconds { second } else { minute }), _ => None }).next().unwrap_or("");
    let clock_text = clock_sig;
    let clock_sig = if counts { format!("{clock_sig} {} {}", lefts[0], lefts[1]) } else { clock_sig.to_string() };
    // the clock last, after \u{1}, so a tick can be told from a new slide (ticks do not fade)
    let sig = format!(
        "canvas|{}|{}|{}|{pieces_on}|{}\u{1}{clock_sig}",
        full.as_ref().map(|f| f.2.as_str()).unwrap_or(""),
        lower.as_ref().map(|f| f.2.as_str()).unwrap_or(""),
        serde_json::to_string(&canvas).unwrap_or_default(),
        logo.as_ref().map(|l| l.path.as_str()).unwrap_or("")
    );
    if sig == last {
        return Some(None);
    }
    let look_up = |id: i64| wp_core::media::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &media_dir, id).ok().filter(|m| !m.missing).and_then(|m| if m.kind == "video" { m.thumb } else { Some(m.path) });
    let words = CanvasWords { full: full.as_ref().map(|f| (&f.0, &f.1)), lower: lower.as_ref().map(|l| (&l.0, &l.1)) };
    let frame = draw_canvas(r, width, height, &canvas, &words, pieces_on, clock_text, &lefts, logo.as_ref().map(|l| l.path.as_str()), &look_up, &media_dir);
    Some(Some((frame, sig)))
}

/// "4:59" (over: "+0:12"), as the screens write it.
fn time_left(ms: i64) -> String {
    let over = ms < 0;
    let s = (ms.abs() + 999) / 1000 - if over { 1 } else { 0 };
    let (h, m, s) = (s / 3600, s % 3600 / 60, s % 60);
    let t = if h > 0 { format!("{h}:{m:02}:{s:02}") } else { format!("{m}:{s:02}") };
    if over { format!("+{t}") } else { t }
}

/// A QR code in the middle of a view, black on white with its quiet edge (BGRA).
fn qr_picture(text: &str, w: u32, h: u32) -> Option<Vec<u8>> {
    let (n, dark) = wp_remote::qr_squares(text).filter(|_| !text.trim().is_empty())?;
    let cell = w.min(h) as usize / (n + 8);
    if cell == 0 {
        return None;
    }
    let side = cell * (n + 8);
    let (x0, y0) = ((w as usize - side) / 2, (h as usize - side) / 2);
    let mut out = vec![0u8; (w * h * 4) as usize];
    for y in 0..side {
        for x in 0..side {
            let (r, c) = ((y / cell).wrapping_sub(4), (x / cell).wrapping_sub(4));
            let v = if r < n && c < n && dark[r * n + c] { 0 } else { 255 };
            let i = ((y0 + y) * w as usize + x0 + x) * 4;
            out[i..i + 4].copy_from_slice(&[v, v, v, 255]);
        }
    }
    Some(out)
}

/// The words a canvas's views can show: the whole slide, and as a lower third.
pub(crate) struct CanvasWords<'a> {
    pub full: Option<(&'a wp_render::Content, &'a serde_json::Value)>,
    pub lower: Option<(&'a wp_render::Content, &'a serde_json::Value)>,
}

/// Draws a canvas as one frame (straight BGRA). `media` finds a picture's file (a video's
/// picture) by its number.
#[allow(clippy::too_many_arguments)]
pub(crate) fn draw_canvas(r: &mut wp_render::Renderer, width: u32, height: u32, canvas: &wp_core::canvas::Canvas, words: &CanvasWords, pieces_on: bool, clock: &str, lefts: &[String; 2], logo: Option<&str>, media: &dyn Fn(i64) -> Option<String>, media_dir: &std::path::Path) -> Vec<u8> {
    use wp_core::canvas::Content as Piece;
    let media_dir = media_dir.to_path_buf();
    let transparent = serde_json::json!({ "kind": "transparent" });
    let mut parts = Vec::new();
    for v in &canvas.views {
        let px = |p: f32, of: u32| ((p / 100.0) * of as f32).round().max(0.0) as u32;
        let (x, y) = (px(v.x, width).min(width - 1), px(v.y, height).min(height - 1));
        let (w, h) = (px(v.w, width).clamp(1, width - x), px(v.h, height).clamp(1, height - y));
        let mut layers: Vec<serde_json::Value> = vec![];
        let mut frame: Option<Vec<u8>> = None;
        match &v.content {
            Piece::Words { part } => {
                let (c, t) = match (part.as_str(), &words.full, &words.lower) {
                    ("lower", _, Some(l)) => (l.0.clone(), l.1.clone()),
                    ("words", Some(f), _) => {
                        let mut t = f.1.clone();
                        t["background"] = transparent.clone();
                        if let Some(ls) = t["layers"].as_array_mut() {
                            ls.retain(|l| l["kind"] == "text");
                        }
                        (f.0.clone(), t)
                    }
                    (_, Some(f), _) => (f.0.clone(), f.1.clone()),
                    _ => continue,
                };
                frame = Some(r.render(&t, &c, w, h, &media_dir));
            }
            _ if !pieces_on => {}
            Piece::Media { media_id, fit } => {
                if let Some(src) = media(*media_id) {
                    layers.push(serde_json::json!({ "kind": "image", "src": format!("media:{src}"), "x": 0, "y": 0, "w": 100, "h": 100, "fit": fit }));
                }
            }
            Piece::Logo => {
                if let Some(l) = logo {
                    layers.push(serde_json::json!({ "kind": "image", "src": format!("media:{l}"), "x": 0, "y": 0, "w": 100, "h": 100, "fit": "contain" }));
                }
            }
            Piece::Text { text, color, size, align, bold } => {
                let pad = 4.0 * h as f64 / w as f64; // the screens pad by 4 % of the width
                layers.push(serde_json::json!({ "kind": "text", "field": "free", "text": text, "x": pad.min(20.0), "y": 0, "w": 100.0 - 2.0 * pad.min(20.0), "h": 100,
                    "style": { "font": "Noto Sans", "size": size, "minSize": size * 0.3, "autoFit": true, "weight": if *bold { 700 } else { 400 }, "color": color, "align": align, "valign": "middle", "lineHeight": 1.15 } }));
            }
            Piece::Clock { color, .. } => {
                let size = (55.0f64).min(26.0 * w as f64 / h as f64);
                layers.push(serde_json::json!({ "kind": "text", "field": "free", "text": clock, "x": 0, "y": 0, "w": 100, "h": 100,
                    "style": { "font": "Noto Sans", "size": size, "minSize": size * 0.4, "autoFit": true, "weight": 600, "color": color, "align": "center", "valign": "middle" } }));
            }
            Piece::Qr { text } => frame = qr_picture(text, w, h),
            Piece::Countdown { of, color } => {
                let size = (55.0f64).min(26.0 * w as f64 / h as f64);
                layers.push(serde_json::json!({ "kind": "text", "field": "free", "text": if of == "back" { &lefts[1] } else { &lefts[0] }, "x": 0, "y": 0, "w": 100, "h": 100,
                    "style": { "font": "Noto Sans", "size": size, "minSize": size * 0.4, "autoFit": true, "weight": 700, "color": color, "align": "center", "valign": "middle" } }));
            }
            Piece::Camera { .. } | Piece::Program | Piece::Empty => {}
        }
        // the view's own colour behind, its border in front
        let bg = v.background.as_ref().map(|c| serde_json::json!({ "kind": "color", "color": c })).unwrap_or_else(|| transparent.clone());
        let theme = |layers: Vec<serde_json::Value>, bg: serde_json::Value| serde_json::json!({ "background": bg, "layers": layers });
        let c = wp_render::Content::default();
        if v.background.is_some() || !layers.is_empty() {
            parts.push(wp_render::Part { x, y, w, h, bgra: r.render(&theme(layers, bg), &c, w, h, &media_dir), opacity: v.opacity });
        }
        if let Some(f) = frame {
            parts.push(wp_render::Part { x, y, w, h, bgra: f, opacity: v.opacity });
        }
        if let Some(b) = &v.border {
            let bw = b.width as f64 / h as f64 * 100.0;
            let edge = serde_json::json!({ "kind": "shape", "x": 0, "y": 0, "w": 100, "h": 100, "fill": "#00000000", "border": { "width": bw, "color": b.color } });
            parts.push(wp_render::Part { x, y, w, h, bgra: r.render(&theme(vec![edge], transparent.clone()), &c, w, h, &media_dir), opacity: v.opacity });
        }
    }
    wp_render::compose(width, height, &canvas.background, &parts)
}

/// A lower third shows the live picture, video or announcement full frame when its media
/// layer is on (Settings → Outputs → Layers), as its window does.
pub(crate) fn lower_shows_media(st: &AppState, role: &str) -> bool {
    let showing = {
        let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        matches!(live.mode, Mode::Live | Mode::Clear) && !live.media_off
    };
    let media_item = matches!(*st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner), Some(ProgramItem::Media { .. }) | Some(ProgramItem::Announcement { .. }) | Some(ProgramItem::Web { .. }));
    showing && media_item && screen_layers(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), role).media
}

/// Whether a see-through screen's frame is filled now (a picture, a video, the logo or a
/// camera), so that it goes out solid and its own greens are not cut out.
#[cfg_attr(not(windows), allow(dead_code))]
fn fills_frame(st: &AppState, role: &str) -> bool {
    let cfg = wp_core::options::output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), role).ok();
    let Some(cfg) = cfg else { return false };
    // squeezed, the picture is only part of the frame: see-through around it
    let squeezed = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).squeeze.clone();
    if let Some(q) = squeezed {
        if wp_core::squeeze::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), q.id).ok().flatten().is_some_and(|s| wp_core::squeeze::plays_on(&s, role, &cfg.look)) {
            return false;
        }
    }
    if cfg.look == "lower" {
        // a background behind the words fills the frame too: its own greens are not cut out
        let words = matches!(*st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner), Some(ProgramItem::Song { .. }) | Some(ProgramItem::Scripture { .. }));
        let behind = words && {
            let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
            matches!(live.mode, Mode::Live | Mode::Clear) && {
                let theme = wp_core::themes::for_screen(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), cfg.theme_id, true, "song", None);
                matches!(lower_bg(theme, Some(&cfg), &live)["background"]["kind"].as_str(), Some("image" | "video" | "art"))
            }
        };
        let camera = { let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner); live.camera.as_ref().is_some_and(|c| c.shows(role, &cfg.look, live.mode)) };
        return camera || behind || lower_shows_media(st, role) || (cfg.on_logo == "logo" && st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).mode == Mode::Logo);
    }
    let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let item = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let slides = st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    screen_filled(&cfg, &live, &item, &slides)
}

/// The same for a screen of slides with its alpha channel on.
#[cfg_attr(not(windows), allow(dead_code))]
fn screen_filled(cfg: &wp_core::options::OutputConfig, live: &LiveState, item: &Option<ProgramItem>, slides: &[Slide]) -> bool {
    // a canvas shows its pictures in parts of the frame: see-through between them
    if cfg.look == "canvas" {
        return false;
    }
    if live.mode == Mode::Logo {
        return cfg.on_logo == "logo";
    }
    let media = cfg.layers.unwrap_or_else(|| wp_core::options::look_layers(&cfg.look)).media && cfg.look != "words" && !cfg.large_print && !live.media_off;
    let camera = live.camera.as_ref().is_some_and(|c| c.mode != "corner" && c.shows(&cfg.role, &cfg.look, live.mode));
    camera || (media && live_shows_full_frame(live, item, slides))
}

/// The live video for the built-in NDI renderer, where it is now (None: no moving video
/// on this screen, or FFmpeg is not installed, when the video's picture is sent instead).
pub(crate) fn ndi_video_spec(app: &AppHandle, st: &AppState, role: &str, width: u32, height: u32, fps: u32) -> Option<ndi_video::Spec> {
    let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    if !matches!(live.mode, Mode::Live | Mode::Clear) {
        return None;
    }
    let Some(ProgramItem::Media { media_id, .. }) = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone() else { return None };
    let media_dir = st.profile_dir().join("media");
    let (m, layers) = {
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        (wp_core::media::get(&conn, &media_dir, media_id).ok()?, screen_layers(&conn, role))
    };
    if m.kind != "video" || m.missing || !layers.media || live.media_off {
        return None;
    }
    let ffmpeg = stream::ffmpeg_path(app);
    if !ffmpeg.exists() {
        return None;
    }
    let cue_start = m.cue.as_ref().map_or(0, |c| c.start_ms);
    let cue_end = m.cue.as_ref().and_then(|c| c.end_ms);
    let looping = live.media_loop.unwrap_or(m.repeat.as_deref() == Some("loop"));
    let playing = live.media_playing;
    // where the screens are: the clock's position, run on while playing (as MediaView)
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let mut rel = live.media_at_ms + if playing && live.media_since_ms > 0 { now.saturating_sub(live.media_since_ms) } else { 0 };
    let length = cue_end.or(m.duration_ms.map(|d| d.max(0) as u64)).map(|e| e.saturating_sub(cue_start)).filter(|d| *d > 0);
    if let Some(d) = length {
        rel = if looping { rel % d } else { rel.min(d.saturating_sub(40)) };
    }
    let fx = m.cue.as_ref().and_then(|c| ndi_video::effects(c.brightness, c.contrast, c.saturation, c.blur));
    let fit = m.fit.clone().unwrap_or_else(|| "fit".into());
    // a new FFmpeg only for another video, Restart, a jump, play or pause, or another look
    // (not for the volume or mute, which also note where the clock is)
    let key = format!("{media_id}|{}|{}|{playing}|{looping}|{fit}|{fx:?}|{cue_start}|{cue_end:?}|{width}x{height}", live.media_restart, live.media_seek);
    Some(ndi_video::Spec { key, ffmpeg, file: media_dir.join(&m.path), from_ms: cue_start + rel, cue_start_ms: cue_start, cue_end_ms: cue_end, looping, playing, fit, effects: fx, width, height, fps })
}

/// Starts (or restarts) a screen as an NDI stream, closing its window if it had one. The
/// source is named after the screen. Returns a remark when the picture goes out but the
/// computer's sound could not be sent with it. The watchdog keeps it going from here, and
/// tries again when it could not start.
fn start_ndi_output(app: &AppHandle, role: &str, f: wp_core::options::NdiFormat) -> Res<Option<String>> {
    let st = app.state::<AppState>();
    let _one = st.ndi.switching.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    // asked for by the operator: a new start, not one more try
    st.ndi.wanted.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(role);
    start_ndi_now(app, role, f)
}

fn start_ndi_now(app: &AppHandle, role: &str, f: wp_core::options::NdiFormat) -> Res<Option<String>> {
    let st = app.state::<AppState>();
    st.outputs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(role);
    if let Some(w) = app.get_webview_window(&format!("output-{role}")) {
        let _ = w.destroy();
    }
    let screen = wp_core::options::output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), role).ok();
    let key = format!("out-{role}");
    if let Err(e) = st.ndi.start_pump(&key, screen.as_ref().map_or(role, |c| c.name.as_str()), f.fps) {
        applog::write("NDI", &format!("{role}: could not start: {e}"));
        st.ndi.note(role, Some(e.clone()));
        return Err(e);
    }
    let sound = if f.sound { st.ndi.sound(&key, true).err() } else { None };
    draw_ndi(app, role, f);
    st.ndi.note(role, None);
    Ok(sound)
}

/// Draws a running stream's picture (again, after its page was lost: the source stays on
/// the network, so OBS and vMix stay connected and keep the last picture meanwhile).
fn draw_ndi(app: &AppHandle, role: &str, f: wp_core::options::NdiFormat) {
    let st = app.state::<AppState>();
    let key = format!("out-{role}");
    st.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(role);
    let found = {
        let mut jobs = st.ndi.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        jobs.get_mut(&key).map(|j| {
            (j.page, j.drawer, j.drawn) = (false, None, Instant::now());
            #[cfg(windows)]
            let old = j.capture.take();
            #[cfg(not(windows))]
            let old: Option<()> = None;
            (j.name.clone(), j.slot.clone(), j.stats.clone(), j.stop.clone(), old)
        })
    };
    let Some((name, slot, stats, stop, old)) = found else { return };
    #[cfg(windows)]
    if let Some(c) = old {
        c.stop();
    }
    #[cfg(not(windows))]
    let _ = old;
    // like FreeShow: every NDI output sends the real output page (moving video, text
    // animations, transitions, rich text, exactly as on the screens). A see-through screen
    // is drawn on the key green and keyed to real transparency. The built-in renderer is
    // the fallback (no window capture here).
    let (look, alpha) = wp_core::options::output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), role).map(|c| (c.look, c.alpha)).unwrap_or_else(|_| ("full".into(), false));
    let lower = look == "lower";
    #[cfg(windows)]
    {
        let clear = wp_core::options::see_through(&look, alpha);
        let page = if clear { format!("{role}/keyed") } else { role.to_string() };
        match ndi_window(app, role, &page, f) {
            Ok(hwnd) => match ndi::capture::start(hwnd, slot.clone(), stats.clone(), clear, watch_full_frame(app, role, clear, stop.clone())) {
                Ok(running) => {
                    if let Some(j) = st.ndi.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get_mut(&key) {
                        (j.capture, j.page, j.drawn) = (Some(running), true, Instant::now());
                    }
                    applog::write("NDI", &format!("{name}: sending the output page ({}x{}{})", f.width, f.height, if clear { ", keyed to transparency" } else { "" }));
                    return;
                }
                Err(e) => applog::write("NDI", &format!("{name}: window capture failed ({e}); using the built-in renderer")),
            },
            Err(e) => applog::write("NDI", &format!("{name}: the NDI window could not open ({e}); using the built-in renderer")),
        }
    }
    let _ = alpha;
    applog::write("NDI", &format!("{name}: sending with the built-in renderer ({}x{})", f.width, f.height));
    let drawer = ndi::run_builtin_as(app.clone(), slot, stats, stop, role.to_string(), lower, f.width, f.height, f.fps);
    if let Some(j) = st.ndi.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get_mut(&key) {
        j.drawer = drawer;
    };
}

/// What of a screen's stream has stopped, if anything.
fn ndi_lost(app: &AppHandle, st: &AppState, role: &str) -> (Option<ndi::Lost>, f32) {
    let window = app.get_webview_window(&format!("output-ndi-{role}")).is_some();
    let answered = st.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(role).map(|(t, _)| t.elapsed().as_secs_f32());
    let h = st.ndi.health(&format!("out-{role}"), window, answered);
    (ndi::lost(&h), h.drawn_secs)
}

/// The watchdog's look at the NDI streams: one that stopped is started again by itself,
/// under its own name, with what is live now (nobody has to press Close and Open).
fn tend_ndi(app: &AppHandle, st: &AppState) {
    for role in st.ndi.due() {
        // being started or stopped this moment
        let Ok(free) = st.ndi.switching.try_lock() else { return };
        drop(free);
        match ndi_lost(app, st, &role) {
            (None, secs) if secs > 60.0 => st.ndi.well(&role),
            (None, _) => {}
            (Some(_), _) => {
                let app = app.clone();
                // off this thread: the watchdog's heartbeat keeps the other screens going
                std::thread::spawn(move || {
                    let st = app.state::<AppState>();
                    let _one = st.ndi.switching.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                    // the operator may have closed it, or it was helped, while waiting
                    let lost = ndi_lost(&app, &st, &role).0;
                    if !st.ndi.due().contains(&role) {
                        return;
                    }
                    let Some(f) = wp_core::options::output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &role).ok().and_then(|c| c.ndi) else { return };
                    match lost {
                        Some(ndi::Lost::Sender) => {
                            applog::write("NDI", &format!("{role}: not being sent, starting it again"));
                            let _ = start_ndi_now(&app, &role, f);
                        }
                        Some(ndi::Lost::Picture) => {
                            applog::write("NDI", &format!("{role}: its picture stopped, drawing it again"));
                            draw_ndi(&app, &role, f);
                            st.ndi.note(&role, None);
                        }
                        None => {}
                    }
                });
            }
        }
    }
}

/// For a see-through screen sent by window capture: true while a live picture or video
/// fills its frame (its media layer on), so the frame goes out solid and the picture's own
/// greens are not keyed out. Turns on once the picture has faded in (no green halo
/// mid-fade) and off at once.
#[cfg_attr(not(windows), allow(dead_code))]
fn watch_full_frame(app: &AppHandle, role: &str, clear: bool, stop: std::sync::Arc<std::sync::atomic::AtomicBool>) -> std::sync::Arc<std::sync::atomic::AtomicBool> {
    use std::sync::atomic::Ordering;
    let solid = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    if !clear {
        return solid;
    }
    let (app, role, out) = (app.clone(), role.to_string(), solid.clone());
    let _ = std::thread::Builder::new().name("ndi-solid".into()).spawn(move || {
        let mut since: Option<Instant> = None;
        // until the stream stops, or its picture is drawn anew (this watch is then forgotten)
        while !stop.load(Ordering::Relaxed) && std::sync::Arc::strong_count(&out) > 1 {
            let Some(st) = app.try_state::<AppState>() else { break };
            let full = fills_frame(&st, &role);
            drop(st);
            since = if full { since.or(Some(Instant::now())) } else { None };
            out.store(since.is_some_and(|t| t.elapsed() >= Duration::from_millis(700)), Ordering::Relaxed);
            std::thread::sleep(Duration::from_millis(100));
        }
    });
    solid
}

/// The output page for an NDI stream: a real output window at the NDI size, off the
/// visible desktop and out of the taskbar (WebView2 has no off-screen painting, so it is
/// captured instead; the flags in BROWSER_ARGS keep it from being throttled).
#[cfg(windows)]
fn ndi_window(app: &AppHandle, role: &str, page: &str, f: wp_core::options::NdiFormat) -> Res<*mut std::ffi::c_void> {
    let label = format!("output-ndi-{role}");
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.destroy();
        let t = Instant::now();
        while app.get_webview_window(&label).is_some() && t.elapsed() < Duration::from_secs(3) {
            std::thread::sleep(Duration::from_millis(50));
        }
    }
    let w = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(format!("index.html#/output/{page}").into()))
        .additional_browser_args(BROWSER_ARGS)
        .title(format!("Worship Presenter – NDI {role}"))
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .focused(false)
        .background_color(if page.ends_with("/keyed") { calm::KEY } else { calm::BLACK })
        .inner_size(f.width as f64, f.height as f64);
    let w = calm::build_aside(app, w, (-20000, 0), (f.width, f.height))?;
    // give the page a moment to load before frames are taken
    std::thread::sleep(Duration::from_millis(800));
    Ok(w.hwnd().map_err(err)?.0 as *mut std::ffi::c_void)
}

fn stop_ndi_output(app: &AppHandle, role: &str) {
    let st = app.state::<AppState>();
    let _one = st.ndi.switching.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    st.ndi.wanted.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(role);
    st.ndi.stop(&format!("out-{role}"));
    if let Some(w) = app.get_webview_window(&format!("output-ndi-{role}")) {
        let _ = w.destroy();
    }
}

/// "V2" → "Verse 2", "C" → "Chorus" (as the screens label sections).
fn section_name(label: &str) -> String {
    let letters: String = label.chars().take_while(|c| c.is_ascii_alphabetic()).collect();
    let num = &label[letters.len()..];
    let word = match letters.as_str() {
        "V" => "Verse",
        "C" => "Chorus",
        "B" => "Bridge",
        "PC" => "Pre-chorus",
        "T" => "Tag",
        "E" => "Ending",
        "I" => "Intro",
        "O" => "Outro",
        // a plain part (a canticle, words with no verses) has no name on the screens
        "P" => return String::new(),
        _ => return label.to_string(),
    };
    if num.is_empty() { word.to_string() } else { format!("{word} {num}") }
}

/// NDI sources on the network, for the Camera panel.
#[tauri::command]
async fn ndi_sources(app: AppHandle, groups: Option<String>) -> Res<Vec<wp_core::ndi::sdk::Source>> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let rt = st.ndi.runtime()?;
        let own: Vec<String> = st.ndi.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).values().map(|j| j.name.clone()).collect();
        // leave out this computer's own outputs
        Ok(rt.find_sources(groups.as_deref(), 1500).into_iter().filter(|s| !own.iter().any(|o| s.name.ends_with(&format!("({o})")))).collect())
    })
    .await
    .map_err(err)?
}

/// The theme the rules choose for an item (None: the default theme).
fn rule_theme(conn: &rusqlite::Connection, item: &ProgramItem) -> Option<i64> {
    match item {
        ProgramItem::Song { song_id, .. } => wp_core::theme_rules::for_song(conn, *song_id).ok().flatten(),
        ProgramItem::Scripture { versions, .. } => wp_core::theme_rules::for_scripture(conn, versions).ok().flatten(),
        _ => None,
    }
}

#[tauri::command(async)]
fn theme_rules(st: State<'_, AppState>) -> Res<Vec<wp_core::theme_rules::Rule>> {
    wp_core::theme_rules::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn save_theme_rules(app: AppHandle, st: State<'_, AppState>, rules: Vec<wp_core::theme_rules::Rule>) -> Res<()> {
    wp_core::theme_rules::save_all(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &rules).map_err(err)?;
    // the live item may now use another theme
    broadcast(&app, &st);
    let _ = app.emit("settings-changed", ("theme_rules", ""));
    Ok(())
}

/// For Preview: the theme the rules choose for this item.
#[tauri::command(async)]
fn resolve_theme(st: State<'_, AppState>, item: ProgramItem) -> Res<Option<i64>> {
    Ok(rule_theme(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &item))
}

/// The Windows title bar follows the app's Dark/Light choice; on Windows 11 the
/// window gets the Mica backdrop in the same shade (Windows 10 ignores it).
#[tauri::command(async)]
fn set_window_look(app: AppHandle, dark: bool) {
    if let Some(w) = app.get_webview_window("main") {
        // said at the start by the page and again by the interface: once is enough
        static LAST: Mutex<Option<bool>> = Mutex::new(None);
        if LAST.lock().unwrap_or_else(std::sync::PoisonError::into_inner).replace(dark) == Some(dark) {
            return;
        }
        let _ = w.set_theme(Some(if dark { tauri::Theme::Dark } else { tauri::Theme::Light }));
        let effect = if dark { tauri::window::Effect::MicaDark } else { tauri::window::Effect::MicaLight };
        let _ = w.set_effects(tauri::window::EffectsBuilder::new().effect(effect).build());
        let _ = w.set_background_color(Some(calm::floor(dark)));
    }
}

/// When the program started: the log says how long each step of opening took.
static T0: std::sync::LazyLock<Instant> = std::sync::LazyLock::new(Instant::now);
fn since_start() -> String {
    format!("{:.2}", T0.elapsed().as_secs_f32())
}

/// The library's check for damage and the weekly backup. Both read the whole library (every
/// Bible in it), so they run once the app is open and quiet, on a connection of their own: at
/// the start they kept the window away, most of all at the first start of a day.
fn look_after(app: AppHandle, dir: std::path::PathBuf) {
    let _ = std::thread::Builder::new().name("look-after".into()).spawn(move || {
        std::thread::sleep(Duration::from_secs(30));
        let live = || app.try_state::<AppState>().is_some_and(|s| s.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some() && s.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).mode == Mode::Live);
        // not while something is on the screens; but not put off for ever either
        let from = Instant::now();
        while live() && from.elapsed() < Duration::from_secs(3 * 3600) {
            std::thread::sleep(Duration::from_secs(20));
        }
        let file = dir.join("library.db");
        let t = Instant::now();
        let conn = match rusqlite::Connection::open_with_flags(&file, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE) {
            Ok(c) => c,
            Err(e) => return applog::write("FAIL", &format!("the library could not be opened for its check: {e}")),
        };
        let _ = conn.busy_timeout(Duration::from_secs(10));
        match wp_core::db::integrity_ok(&conn) {
            Ok(true) => {
                if let Err(e) = wp_core::backup::weekly_if_due(&conn, &wp_core::backup::default_dir(&dir)) {
                    applog::write("FAIL", &format!("weekly backup: {e}"));
                }
                applog::write("LIBRARY", &format!("checked in {:.1} s: well", t.elapsed().as_secs_f32()));
            }
            // a damaged library is not backed up over the good ones: the operator is told
            // (busy, or the disk away for a moment, is not damage)
            Err(e) if !matches!(e, wp_core::Error::Db(ref d) if matches!(d.sqlite_error_code(), Some(rusqlite::ErrorCode::DatabaseCorrupt | rusqlite::ErrorCode::NotADatabase))) => applog::write("LIBRARY", &format!("could not be checked: {e}")),
            Ok(false) | Err(_) => {
                applog::write("LIBRARY", "the check found damage");
                let _ = app.emit("library-damaged", file.to_string_lossy().into_owned());
            }
        }
    });
}

/// The control window starts hidden. It appears once, complete: at its final size, in its own
/// colour, with the interface drawn and filled (Control.tsx says when).
#[tauri::command(async)]
fn show_main_window(app: AppHandle, page: Option<String>) {
    if SHOWN.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    applog::write("START", &format!("the service window is drawn: showing it, {} s ({})", since_start(), page.unwrap_or_default()));
    open_main(&app);
    if let Some(w) = app.get_webview_window("main") {
        calm::cloak(&w, false);
        let _ = w.set_focus();
    }
}

/// The service window can be seen (it may be open already, but cloaked).
static SHOWN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Windows: opens the service window under a cloak, so that it draws (a hidden window hardly
/// does) before anybody sees it. Elsewhere it waits for `show_main_window`.
#[tauri::command(async)]
fn prepare_main_window(app: AppHandle) {
    if SHOWN.load(std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    if app.get_webview_window("main").is_some_and(|w| calm::cloak(&w, true)) {
        open_main(&app);
    }
}

fn open_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main").filter(|w| !w.is_visible().unwrap_or(false)) {
        // a small screen (a 1366×768 laptop at 150 %): fill it rather than overflow it
        if let Ok(Some(m)) = w.current_monitor() {
            let size = m.size().to_logical::<f64>(m.scale_factor());
            if size.width < 1500.0 || size.height < 950.0 {
                let _ = w.maximize();
            }
        }
        let _ = w.show();
    }
}

/// Opens NDI's official runtime download in the browser (this fixed address only).
#[tauri::command(async)]
fn open_ndi_runtime_page() -> Res<()> {
    let url = if cfg!(target_os = "macos") { "https://ndi.link/NDIRedistV6Apple" } else { "https://ndi.link/NDIRedistV6" };
    let r = if cfg!(windows) {
        std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn()
    } else if cfg!(target_os = "macos") {
        std::process::Command::new("open").arg(url).spawn()
    } else {
        std::process::Command::new("xdg-open").arg(url).spawn()
    };
    r.map(drop).map_err(|e| format!("Could not open the browser ({e}). The address is {url}"))
}

// ---------- announcements, repeat counter, lining out ----------

#[tauri::command(async)]
fn list_announcements(st: State<'_, AppState>) -> Res<Vec<wp_core::announcements::DeckSummary>> {
    wp_core::announcements::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn get_announcement(st: State<'_, AppState>, id: i64) -> Res<wp_core::announcements::Deck> {
    wp_core::announcements::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)
}

#[tauri::command(async)]
fn announcement_templates() -> Vec<wp_core::announcements::Deck> {
    wp_core::announcements::templates()
}

/// Saves a deck. Like songs, never changes what is on the screens.
#[tauri::command(async)]
fn save_announcement(st: State<'_, AppState>, deck: wp_core::announcements::Deck) -> Res<i64> {
    wp_core::announcements::save(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &deck).map_err(err)
}

#[tauri::command(async)]
fn delete_announcement(st: State<'_, AppState>, id: i64) -> Res<()> {
    if matches!(&*st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner), Some(ProgramItem::Announcement { presentation_id, .. }) if *presentation_id == id) {
        return Err("These announcements are on the screens. Send something else live first.".into());
    }
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let pictures = wp_core::announcements::own_pictures(&conn, id).map_err(err)?;
    wp_core::announcements::delete(&conn, id).map_err(err)?;
    let media = st.profile_dir().join("media");
    for p in pictures {
        let _ = wp_core::media::delete(&conn, &media, p);
    }
    Ok(())
}

#[tauri::command(async)]
fn preview_announcement(st: State<'_, AppState>, id: i64) -> Res<Vec<Slide>> {
    let d = wp_core::announcements::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id).map_err(err)?;
    Ok(wp_core::announcements::to_slides(&d))
}

/// The operator's slide transition for every screen (None: each theme's own).
#[tauri::command(async)]
fn set_transition(app: AppHandle, st: State<'_, AppState>, transition: Option<wp_core::live::Transition>) -> Res<LiveState> {
    let next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).apply(Command::SetTransition { transition });
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// ProPresenter's slide timer for any live item: the next slide every `every_ms`
/// (None stops it), looping back to the first at the end if asked.
#[tauri::command(async)]
fn set_auto_every(app: AppHandle, st: State<'_, AppState>, every_ms: Option<i64>, looping: bool) -> Res<LiveState> {
    let n = st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner).len();
    let cur = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let auto = match every_ms {
        Some(ms) if n > 0 => Some(wp_core::live::AutoAdvance { durations_ms: vec![ms.clamp(1000, 600_000); n], looping, paused: false }),
        Some(_) => return Err("Nothing is live. Send an item to Live first.".into()),
        None => None,
    };
    let mut next = cur.apply(Command::SetAuto { auto });
    next.slide_since_ms = cues::now_ms();
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// Whether what advances by itself starts again after its last slide; its times stay.
#[tauri::command(async)]
fn set_auto_loop(app: AppHandle, st: State<'_, AppState>, looping: bool) -> Res<LiveState> {
    let cur = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let Some(mut a) = cur.auto.clone() else { return Ok(cur) };
    a.looping = looping;
    let next = cur.apply(Command::SetAuto { auto: Some(a) });
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// Pause or resume a deck that advances by itself.
#[tauri::command(async)]
fn set_auto_paused(app: AppHandle, st: State<'_, AppState>, paused: bool) -> Res<LiveState> {
    let cur = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let Some(mut a) = cur.auto.clone() else { return Err("Nothing is advancing by itself.".into()) };
    a.paused = paused;
    let mut next = cur.apply(Command::SetAuto { auto: Some(a) });
    next.slide_since_ms = cues::now_ms(); // resuming gives the slide its full time
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

/// Count a section (usually the chorus) for the band: total times to sing it.
#[tauri::command(async)]
fn set_repeat(app: AppHandle, st: State<'_, AppState>, label: Option<String>, total: u32, done: Option<u32>) -> Res<LiveState> {
    let cur = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let repeat = label.map(|l| {
        let on_it = st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(cur.slide_idx).map_or(false, |s| s.label == l);
        wp_core::live::Repeat { label: l, total: total.max(1), done: done.unwrap_or(if on_it { 1 } else { 0 }) }
    });
    Ok(apply(&app, &st, Command::SetRepeat { repeat }))
}

/// Browser arguments for every window (they must match across windows). Tauri's
/// defaults, plus camera access for the app's own pages without a prompt that would
/// appear on the projector (only the app's code runs there: see the CSP).
/// The same for every window (WebView2 windows share one engine). As FreeShow does for its
/// NDI windows (backgroundThrottling off, autoplay without a click): output windows that
/// are covered, minimised or off the desktop keep playing videos and animations.
pub(crate) const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --use-fake-ui-for-media-stream --disable-pinch --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --autoplay-policy=no-user-gesture-required";

/// The Live pane's quick change: words larger/smaller and up/down for this item only.
#[tauri::command(async)]
fn set_text_adjust(app: AppHandle, st: State<'_, AppState>, scale: f32, shift: f32) -> Res<LiveState> {
    Ok(apply(&app, &st, Command::SetTextAdjust { scale, shift }))
}

/// Moves the musicians' chords up or down (semitones) on the stage view.
#[tauri::command(async)]
fn set_transpose(app: AppHandle, st: State<'_, AppState>, semitones: i8) -> Res<LiveState> {
    Ok(apply(&app, &st, Command::SetTranspose { semitones }))
}

/// The switcher's cameras, layouts and how they change.
#[tauri::command(async)]
fn cameras_get(st: State<'_, AppState>) -> Res<wp_core::cameras::Setup> {
    wp_core::cameras::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)
}

#[tauri::command(async)]
fn cameras_save(app: AppHandle, st: State<'_, AppState>, setup: wp_core::cameras::Setup) -> Res<()> {
    wp_core::cameras::save(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &setup).map_err(err)?;
    use tauri::Emitter;
    let _ = app.emit("cameras-changed", ());
    // what is on the screens follows its new settings at once
    let on = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).camera.clone().filter(|c| c.clip.is_none());
    if let Some((on, source)) = on.and_then(|c| c.source.clone().map(|s| (c, s))) {
        match wp_core::cameras::scene(&setup, &source, Some("cut")) {
            Ok(c) if c != (wp_core::live::Camera { ms: 0, ..on }) => drop(apply(&app, &st, Command::SetCamera { camera: Some(c) })),
            Ok(_) => {}
            Err(_) => drop(apply(&app, &st, Command::CameraOff { ms: 0 })),
        }
    }
    let r = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().map(|x| x.remote.clone());
    if let Some(r) = r {
        r.publish();
    }
    Ok(())
}

/// The camera or layout to follow: the screens open it now, so that it is there at once.
#[tauri::command(async)]
fn camera_next(app: AppHandle, st: State<'_, AppState>, source: Option<String>) -> Res<LiveState> {
    Ok(apply(&app, &st, Command::CameraNext { source }))
}

/// Puts a camera or layout on the screens (None: takes the camera off), at once, dissolved
/// or behind the sweep (`how`; else as set in the switcher).
#[tauri::command(async)]
fn camera_take(app: AppHandle, st: State<'_, AppState>, source: Option<String>, how: Option<String>) -> Res<LiveState> {
    let setup = wp_core::cameras::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)?;
    let how = how.filter(|h| wp_core::cameras::HOWS.contains(&h.as_str())).unwrap_or_else(|| setup.how.clone());
    let scene = source.as_deref().map(|s| wp_core::cameras::scene(&setup, s, Some(&how))).transpose().map_err(err)?;
    applog::write("LIVE", &format!("camera: {}", scene.as_ref().map(|c| c.name.as_str()).unwrap_or("off")));
    bring_camera(&app, scene, &how, &setup)
}

/// Puts it on as `how` says; behind the sweep it changes when the sweep covers the screens.
fn bring_camera(app: &AppHandle, scene: Option<wp_core::live::Camera>, how: &str, setup: &wp_core::cameras::Setup) -> Res<LiveState> {
    let st = app.state::<AppState>();
    if how != "sweep" {
        return Ok(put_camera(app, scene, if how == "fade" { setup.ms } else { 0 }));
    }
    // opened while the sweep comes in
    if scene.as_ref().is_none_or(|c| c.clip.is_none()) {
        apply(app, &st, Command::CameraNext { source: scene.as_ref().and_then(|c| c.source.clone()) });
    }
    let (state, wait) = start_sweep(app, &st, setup.screens.clone())?;
    let at = state.sweep.as_ref().map(|s| s.at_ms);
    let app2 = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(wait);
        // another sweep began meanwhile: that one decides
        let same = app2.state::<AppState>().live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).sweep.as_ref().map(|s| s.at_ms) == at;
        if same {
            put_camera(&app2, scene, 0);
        }
    });
    Ok(state)
}

fn put_camera(app: &AppHandle, scene: Option<wp_core::live::Camera>, ms: u32) -> LiveState {
    let st = app.state::<AppState>();
    let Some(c) = scene else { return apply(app, &st, Command::CameraOff { ms }) };
    // the one that leaves is ready to come back: with two cameras, one button goes between them
    let was = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).camera.as_ref().and_then(|c| c.source.clone()).filter(|s| c.source.as_ref() != Some(s) && !s.starts_with("replay:"));
    // nothing live yet: Blank is only the empty beginning, not a choice
    let begin = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_none() && st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).mode == Mode::Blank;
    let mut next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).apply(Command::SetCamera { camera: Some(c) }).apply(Command::CameraNext { source: was });
    if begin {
        next = next.apply(Command::SetMode { mode: Mode::Live });
    }
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(app, &st);
    next
}

/// Where replays are kept, and how many: the newest only (one worth keeping goes to Media).
const REPLAYS: usize = 10;

/// A camera's last seconds, recorded in the service window: raw bytes. Returns its place.
#[tauri::command(async)]
fn replay_save(st: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> Res<String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("Expected the recording.".into()) };
    if bytes.len() < 1000 {
        return Err("The camera gave no picture to replay.".into());
    }
    let dir = st.profile_dir().join("media").join("replays");
    std::fs::create_dir_all(&dir).map_err(err)?;
    let name = format!("Replay {}.webm", cues::now_ms());
    std::fs::write(dir.join(&name), bytes).map_err(err)?;
    let mut all: Vec<PathBuf> = std::fs::read_dir(&dir).map_err(err)?.filter_map(|e| e.ok().map(|e| e.path())).collect();
    all.sort();
    // one that is still on the screens cannot be deleted on Windows: it goes next time
    for old in all.iter().take(all.len().saturating_sub(REPLAYS)) {
        let _ = std::fs::remove_file(old);
    }
    Ok(format!("media:replays/{name}"))
}

/// A replay's file, only from the replays' own folder.
fn replay_file(st: &AppState, src: &str) -> Res<PathBuf> {
    let name = src.strip_prefix("media:replays/").filter(|n| !n.contains(['/', '\\']) && !n.contains("..")).ok_or("That is not a replay.")?;
    let f = st.profile_dir().join("media").join("replays").join(name);
    if f.exists() { Ok(f) } else { Err("That replay is no longer kept.".into()) }
}

/// Shows part of a recording in place of the camera, then goes back to what was on.
#[tauri::command(async)]
fn replay_show(app: AppHandle, st: State<'_, AppState>, src: String, from_ms: u32, len_ms: u32, rate: f32, name: String) -> Res<LiveState> {
    replay_file(&st, &src)?;
    let setup = wp_core::cameras::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)?;
    let was = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).camera.clone();
    let back = was.and_then(|c| match c.clip {
        Some(k) => k.back,
        None => c.source,
    });
    let scene = wp_core::cameras::replay(&setup, wp_core::live::Clip { src, from_ms, len_ms, rate, at_ms: cues::now_ms(), back: back.clone() }, &name).map_err(err)?;
    let (source, lasts) = (scene.source.clone(), scene.clip.as_ref().map_or(0, |c| c.lasts_ms()));
    applog::write("LIVE", &format!("replay: {} ms at {rate}", len_ms));
    let state = bring_camera(&app, Some(scene), &setup.how, &setup)?;
    let intro = if setup.how == "sweep" { setup.sweep.ms as u64 / 2 } else { 0 };
    std::thread::spawn(move || {
        // the screens need a moment to open it; its last picture is held till then
        std::thread::sleep(Duration::from_millis(lasts + intro + 700));
        let on = app.state::<AppState>().live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).camera.as_ref().and_then(|c| c.source.clone());
        if on == source {
            let how = setup.how.clone();
            let _ = camera_take(app.clone(), app.state::<AppState>(), back, Some(how)).or_else(|_| camera_take(app.clone(), app.state::<AppState>(), None, Some("cut".into())));
        }
    });
    Ok(state)
}

/// Puts a replay into the media library, with its beginning and end as they were shown.
#[tauri::command(async)]
fn replay_keep(app: AppHandle, st: State<'_, AppState>, src: String, from_ms: u64, len_ms: u64) -> Res<()> {
    let f = replay_file(&st, &src)?;
    let dir = st.profile_dir().join("media");
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let when = conn.query_row("SELECT strftime('%Y-%m-%d %H.%M.%S', 'now', 'localtime')", [], |r| r.get::<_, String>(0)).map_err(err)?;
    let named = dir.join("tmp").join(format!("Replay {when}.webm"));
    std::fs::create_dir_all(dir.join("tmp")).map_err(err)?;
    std::fs::copy(&f, &named).map_err(err)?;
    let item = wp_core::media::import(&conn, &dir, &named).map_err(err);
    let _ = std::fs::remove_file(&named);
    let cue = wp_core::media::Cue { start_ms: from_ms, end_ms: Some(from_ms + len_ms), brightness: 100, contrast: 100, saturation: 100, blur: 0 };
    let id = item?.id;
    wp_core::media::set_cue(&conn, id, Some(&cue)).map_err(err)?;
    drop(conn);
    let _ = app.emit("settings-changed", ("media", id.to_string()));
    Ok(())
}

/// Starts the sweep; what it hides should change after the returned wait.
fn start_sweep(app: &AppHandle, st: &State<'_, AppState>, screens: Vec<String>) -> Res<(LiveState, std::time::Duration)> {
    let s = wp_core::cameras::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(err)?.sweep;
    let wait = std::time::Duration::from_millis(s.ms as u64 / 2);
    let sweep = wp_core::live::SweepOn { at_ms: cues::now_ms(), ms: s.ms, color1: s.color1, color2: s.color2, logo: s.logo, media_id: s.media_id, screens };
    Ok((apply(app, st, Command::SetSweep { sweep: Some(sweep) }), wait))
}

/// Plays the sweep over every screen and comes back when it covers them: what follows
/// (Go live, the next step of a macro) changes behind it.
#[tauri::command(async)]
fn sweep_play(app: AppHandle, st: State<'_, AppState>) -> Res<()> {
    let (_, wait) = start_sweep(&app, &st, vec![])?;
    std::thread::sleep(wait);
    Ok(())
}

/// Live sermon subtitles on the stream, the screens, both, or off.
#[tauri::command(async)]
fn set_subtitles(app: AppHandle, st: State<'_, AppState>, target: Option<String>) -> Res<LiveState> {
    Ok(apply(&app, &st, Command::SetSubtitles { target }))
}

/// Lining out: one line per slide, remembering the previous setting to restore.
#[tauri::command(async)]
fn set_lining_out(app: AppHandle, st: State<'_, AppState>, on: bool) -> Res<LiveState> {
    let prev = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).lines_per_slide;
    let restore = { *st.lines_before_lining.lock().unwrap_or_else(std::sync::PoisonError::into_inner) };
    if on && !st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).lining_out {
        *st.lines_before_lining.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = prev;
    }
    let lines = if on { 1 } else { restore.max(1) };
    let mut next = set_layout(app.clone(), st.clone(), Some(lines), None)?;
    next = next.apply(Command::SetLiningOut { on });
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(&app, &st);
    Ok(next)
}

// ---------- timers and alerts ----------

fn apply(app: &AppHandle, st: &AppState, c: Command) -> LiveState {
    let next = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).apply(c);
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next.clone();
    broadcast(app, st);
    next
}

/// Starts a timer: mode "countdown" with value "5:00", or "to_time" with "09:00".
#[tauri::command(async)]
fn timer_start(app: AppHandle, st: State<'_, AppState>, label: String, mode: String, value: String, on_screens: TimerShow, on_stage: bool) -> Res<LiveState> {
    let now = cues::now_ms();
    let ends = match mode.as_str() {
        "countdown" => cues::parse_length(&value).map(|ms| now + ms),
        _ => cues::parse_clock(&value, now, cues::utc_offset_ms(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner))),
    }
    .ok_or_else(|| "Use a length like 5:00, or a time like 09:00 or 9:30 am.".to_string())?;
    let timer = cues::Timer { label: label.trim().to_string(), ends_at_ms: ends, paused_left_ms: None, count_over: true, on_screens, on_stage };
    Ok(apply(&app, &st, Command::SetTimer { timer: Some(timer) }))
}

/// pause, resume, stop, or add/subtract milliseconds; or change where it shows.
#[tauri::command(async)]
fn timer_control(app: AppHandle, st: State<'_, AppState>, action: String, ms: Option<i64>, on_screens: Option<TimerShow>, on_stage: Option<bool>) -> Res<LiveState> {
    let now = cues::now_ms();
    let Some(t) = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).timer.clone() else { return Err("No timer is running.".into()) };
    let t = match action.as_str() {
        "pause" => Some(t.pause(now)),
        "resume" => Some(t.resume(now)),
        "add" => Some(t.add(ms.unwrap_or(60_000))),
        "stop" => None,
        "show" => Some(cues::Timer { on_screens: on_screens.unwrap_or(t.on_screens), on_stage: on_stage.unwrap_or(t.on_stage), ..t }),
        other => return Err(format!("Unknown timer action {other}")),
    };
    Ok(apply(&app, &st, Command::SetTimer { timer: t }))
}

/// Shows an alert. `values` fill the {blanks} in the text.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn alert_show(
    app: AppHandle,
    st: State<'_, AppState>,
    text: String,
    values: Vec<(String, String)>,
    style: cues::AlertStyle,
    position: String,
    seconds: Option<i64>,
    on_screens: bool,
    on_stream: bool,
    on_stage: bool,
) -> Res<LiveState> {
    let text = cues::fill(&text, &values).map_err(err)?;
    if !(on_screens || on_stream || on_stage) {
        return Err("Choose at least one place to show the alert.".into());
    }
    let alert = cues::Alert {
        text,
        style,
        position: if position == "top" { "top".into() } else { "bottom".into() },
        until_ms: seconds.filter(|s| *s > 0).map(|s| cues::now_ms() + s * 1000),
        on_screens,
        on_stream,
        on_stage,
    };
    Ok(apply(&app, &st, Command::SetAlert { alert: Some(alert) }))
}

#[tauri::command(async)]
fn alert_clear(app: AppHandle, st: State<'_, AppState>) -> LiveState {
    apply(&app, &st, Command::SetAlert { alert: None })
}

#[derive(Serialize)]
struct CuePresets {
    timers: Vec<cues::TimerPreset>,
    alerts: Vec<cues::AlertPreset>,
}

#[tauri::command(async)]
fn cue_presets(st: State<'_, AppState>) -> Res<CuePresets> {
    let c = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    Ok(CuePresets { timers: cues::timer_presets(&c).map_err(err)?, alerts: cues::alert_presets(&c).map_err(err)? })
}

#[tauri::command(async)]
fn save_timer_preset(st: State<'_, AppState>, preset: cues::TimerPreset) -> Res<i64> {
    cues::save_timer_preset(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &preset).map_err(err)
}

#[tauri::command(async)]
fn save_alert_preset(st: State<'_, AppState>, preset: cues::AlertPreset) -> Res<i64> {
    cues::save_alert_preset(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &preset).map_err(err)
}

#[tauri::command(async)]
fn delete_cue_preset(st: State<'_, AppState>, kind: String, id: i64) -> Res<()> {
    cues::delete_preset(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &kind, id).map_err(err)
}

// ---------- profiles ----------

#[derive(Serialize)]
struct CurrentProfile {
    slug: String,
    name: String,
}

#[tauri::command(async)]
fn list_profiles(st: State<'_, AppState>) -> Res<Vec<wp_core::profiles::Profile>> {
    wp_core::profiles::list(&st.profiles_root).map_err(err)
}

#[tauri::command(async)]
fn current_profile(st: State<'_, AppState>) -> Res<CurrentProfile> {
    let slug = st.profile.lock().unwrap_or_else(std::sync::PoisonError::into_inner).0.clone();
    let name = wp_core::profiles::list(&st.profiles_root).map_err(err)?.into_iter().find(|p| p.slug == slug).map(|p| p.name).unwrap_or_else(|| slug.clone());
    Ok(CurrentProfile { slug, name })
}

/// New profile, empty or starting as a copy of the current library.
#[tauri::command(async)]
fn create_profile(st: State<'_, AppState>, name: String, copy_current: bool) -> Res<String> {
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    wp_core::profiles::create(&st.profiles_root, &name, copy_current.then_some(&*conn)).map_err(err)
}

#[tauri::command(async)]
fn rename_profile(st: State<'_, AppState>, slug: String, name: String) -> Res<()> {
    wp_core::profiles::rename(&st.profiles_root, &slug, &name).map_err(err)
}

#[tauri::command(async)]
fn delete_profile(st: State<'_, AppState>, slug: String) -> Res<String> {
    wp_core::profiles::delete(&st.profiles_root, &slug).map(|p| p.to_string_lossy().into_owned()).map_err(err)
}

/// Swaps the whole library to another profile. What is live is taken off air
/// (outputs go blank) because it belongs to the old library.
#[tauri::command(async)]
fn switch_profile(app: AppHandle, st: State<'_, AppState>, slug: String) -> Res<()> {
    if st.profile.lock().unwrap_or_else(std::sync::PoisonError::into_inner).0 == slug {
        return Ok(());
    }
    let dir = st.profiles_root.join(&slug);
    let conn = wp_core::db::open(&dir.join("library.db")).map_err(err)?; // fails before anything changes
    wp_core::profiles::set_active(&st.profiles_root, &slug).map_err(err)?;
    let _ = wp_core::backup::weekly_if_due(&conn, &wp_core::backup::default_dir(&dir));
    data_home::lock_keys(&conn, &dir);
    let _ = wp_core::schedule::prune_empty_untitled(&conn);
    // the phone remote belongs to the computer, not the profile: on (or off) as it is now
    remote::carry_over(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &conn);
    vcam::carry_over(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &conn);
    *st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = conn;
    *st.profile.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = (slug, dir.clone());
    *st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
    *st.caption.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    *st.schedule_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    let old_rev = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).revision;
    let mut next = LiveState::load(&dir.join("state.json"), false);
    // outputs ignore anything older than what they last drew, so keep counting up
    next.revision = next.revision.max(old_rev) + 1;
    next.item_idx = None;
    *st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next;
    *st.theme_rev.lock().unwrap_or_else(std::sync::PoisonError::into_inner) += 1;
    broadcast(&app, &st);
    let _ = app.emit("profile-changed", ());
    // the virtual camera shows the new profile's screen
    std::thread::spawn(move || vcam::resume(&app));
    Ok(())
}

/// The app started once more as administrator, to put the virtual camera in or take it out.
pub fn camera_setup(what: &str) -> Option<i32> {
    [wp_camera::INSTALL, wp_camera::REMOVE].contains(&what).then(|| wp_camera::as_administrator(what))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// The Whisper helper process's entry (see whisper_worker.rs).
pub fn whisper_worker(model: &str) -> ! {
    whisper_worker::worker_main(model, speech::WHISPER_PROMPT)
}

pub fn run() {
    std::sync::LazyLock::force(&T0);
    // already open: that one has come to the front
    if !only_one::may_open() {
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            only_one::ready(app.handle());
            // no Windows menu bar: what it held is under the app's icon (AppMenu.tsx)
            // automatic updates, when the build carries the church's public key
            let has_key = app.config().plugins.0.get("updater").and_then(|u| u.get("pubkey")).and_then(|k| k.as_str()).is_some_and(|k| !k.trim().is_empty());
            if has_key {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
                UPDATER_ON.store(true, std::sync::atomic::Ordering::Relaxed);
            }
            // the app's own log (crashes, errors, important events)
            applog::init(app.path().app_data_dir()?.join("Logs"));
            // the main thread must keep answering: if it is stuck for 5 s, say so in the log
            {
                let h = app.handle().clone();
                std::thread::spawn(move || {
                    let beat = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
                    let mut stuck_since: Option<Instant> = None;
                    let mut n = 0u64;
                    loop {
                        n += 1;
                        let b = beat.clone();
                        let _ = h.run_on_main_thread(move || b.store(n, std::sync::atomic::Ordering::Relaxed));
                        std::thread::sleep(Duration::from_secs(2));
                        if beat.load(std::sync::atomic::Ordering::Relaxed) < n {
                            let since = *stuck_since.get_or_insert_with(Instant::now);
                            if since.elapsed() >= Duration::from_secs(4) {
                                applog::write("STUCK", &format!("the main thread has not answered for {} s", since.elapsed().as_secs() + 2));
                            }
                        } else if let Some(since) = stuck_since.take() {
                            applog::write("STUCK", &format!("the main thread answers again after {} s", since.elapsed().as_secs() + 2));
                        }
                    }
                });
            }
            applog::write("START", &format!("setting up, {} s", since_start()));
            // the window stays hidden until the interface has drawn; if that never comes,
            // show it anyway after 15 s (and say so in the log) rather than look dead
            {
                let h = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(15));
                    if !SHOWN.load(std::sync::atomic::Ordering::SeqCst) {
                        applog::write("STUCK", "the interface did not finish loading in 15 s: showing the window anyway");
                        show_main_window(h, None);
                    }
                });
            }
            let root = data_home::settle(app.handle())?;
            let slug = wp_core::profiles::ensure_default(&root)?;
            let dir = root.join(&slug);
            std::fs::create_dir_all(dir.join("media"))?;
            let conn = wp_core::db::open(&dir.join("library.db"))?;
            data_home::lock_keys(&conn, &dir);
            let _ = wp_core::schedule::prune_empty_untitled(&conn);
            let project_on_restart = conn
                .query_row("SELECT value FROM setting WHERE key = 'project_on_restart'", [], |r| r.get::<_, String>(0))
                .map(|v| v == "true")
                .unwrap_or(false);
            // a power cut (or crash): the marker of the last session is still there
            let flag = dir.join("running.flag");
            let prev = std::fs::read(dir.join("state.json")).ok();
            // how long ago the last session was still running (its marker is touched every 15 s)
            let age = std::fs::metadata(&flag).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).map_or(u64::MAX, |d| d.as_secs());
            // the screens that were open then (the marker lists them): after a crash moments
            // ago they open again, so what comes back has somewhere to show
            let mut reopen: Vec<String> = vec![];
            if let Some(mut r) = recovery_from(flag.exists(), prev.as_deref(), age) {
                r.item = std::fs::read(dir.join("live_item.json")).ok().and_then(|b| serde_json::from_slice::<Option<ProgramItem>>(&b).ok()).flatten();
                applog::write("START", &format!("the last session did not close normally (a power cut?): item {} slide {} was on the screens", r.item_idx + 1, r.slide_idx + 1));
                if r.age_secs <= 600 {
                    reopen = open_screens_in(&std::fs::read_to_string(&flag).unwrap_or_default());
                }
                *RECOVERY.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(r);
            }
            let _ = std::fs::write(&flag, format!("{:?}", std::time::SystemTime::now()));
            let _ = RUNNING_FLAG.set(flag.clone());
            // the marker says "still running" every 15 s, so after a crash the next start knows
            // whether it was a moment ago (mid-service) or hours ago
            let alive = app.handle().clone();
            let _ = std::thread::Builder::new().name("alive".into()).spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(15));
                let open: Vec<String> = alive.try_state::<AppState>().map(|st| st.outputs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).keys().cloned().collect()).unwrap_or_default();
                // only an existing marker is touched: a normal close removed it, and it stays gone
                use std::io::Write;
                match std::fs::OpenOptions::new().write(true).truncate(true).open(&flag) {
                    Ok(mut f) => drop(write!(f, "{:?}\nopen:{}", std::time::SystemTime::now(), open.join(","))),
                    Err(_) => break,
                }
            });
            let live = LiveState::load(&dir.join("state.json"), project_on_restart);
            app.manage(AppState {
                db: Mutex::new(conn),
                live: Mutex::new(live),
                item: Mutex::new(None),
                slides: Mutex::new(Vec::new()),
                caption: Mutex::new(None),
                outputs: Mutex::new(HashMap::new()),
                screens_off: Mutex::new(None),
                acks: Mutex::new(HashMap::new()),
                schedule_id: Mutex::new(None),
                profiles_root: root.clone(),
                profile: Mutex::new((slug.clone(), dir.clone())),
                theme_rev: Mutex::new(1),
                held: Mutex::new(Default::default()),
                lines_before_lining: Mutex::new(2),
                ndi: ndi::Ndi::default(),
                vcam: vcam::Vcam::default(),
                remote: Mutex::new(None),
                music: Mutex::new(None),
                speech: speech::Speech::default(),
                pulpit: Mutex::new(Default::default()),
                caption_now: Mutex::new((String::new(), None)),
                ndi_inputs: ndi::Inputs::default(),
                midi: midi::Midi::default(),
                stream: stream::Stream::default(),
                building: Mutex::new(Default::default()),
                born: Mutex::new(HashMap::new()),
                seen: Mutex::new(Default::default()),
            });
            progress::init(app.handle());
            // the phone remote: on whenever it was left on, and kept on this computer's address
            remote::keep_on(app.handle());
            look_after(app.handle().clone(), dir.clone());
            // Heartbeat: outputs switch to their fallback image if this stops.
            let handle = app.handle().clone();
            // EasyWorship's "Show live screen on startup": open each output marked so, on
            // its saved monitor only; if that monitor is not connected, it stays closed
            let h2 = app.handle().clone();
            std::thread::spawn(move || {
                // the app first, then the screens: one calm step after the other. After a
                // crash moments ago the screens come first: people are looking at them
                let from = Instant::now();
                let seen = || SHOWN.load(std::sync::atomic::Ordering::SeqCst);
                while reopen.is_empty() && !seen() && from.elapsed() < Duration::from_secs(20) {
                    std::thread::sleep(Duration::from_millis(100));
                }
                std::thread::sleep(Duration::from_millis(1200));
                let Some(st) = h2.try_state::<AppState>() else { return };
                let mut cfgs = wp_core::options::outputs(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).unwrap_or_default();
                let monitors = h2.available_monitors().unwrap_or_default();
                let names: Vec<String> = monitors.iter().map(|m| m.name().cloned().unwrap_or_default()).collect();
                // First run with a projector or TV connected (as EasyWorship does): the main
                // output goes on the first monitor that is not the operator's own screen,
                // and is remembered and shown at every start from then on.
                let primary = h2.primary_monitor().ok().flatten().map(|m| *m.position());
                if let Some(main) = cfgs.iter_mut().find(|c| c.role == "main") {
                    let never_set = main.display_index.is_none() && main.display_name.is_none();
                    if never_set && monitors.len() > 1 {
                        if let Some(i) = monitors.iter().position(|m| Some(*m.position()) != primary) {
                            main.display_index = Some(i);
                            main.display_name = monitors[i].name().cloned();
                            main.show_on_startup = true;
                            let _ = wp_core::options::save_output(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), main);
                        }
                    }
                }
                // sync: a following computer takes a waiting update before anything is shown;
                // a sharing computer shares now and every 30 minutes
                match setting_of(&st, "sync_role").as_deref() {
                    Some("follow") => {
                        let taken = setting_of(&st, "sync_taken_ms").and_then(|v| v.parse().ok()).unwrap_or(0);
                        let waiting = setting_of(&st, "sync_folder").and_then(|f| wp_core::sync::waiting(std::path::Path::new(&f), &profile_name(&st), taken));
                        if waiting.is_some_and(|m| m.computer != computer_name()) {
                            let _ = sync_take(&h2, &st);
                        }
                    }
                    Some("share") => {
                        let h = h2.clone();
                        std::thread::spawn(move || loop {
                            std::thread::sleep(Duration::from_secs(20));
                            let st = h.state::<AppState>();
                            if setting_of(&st, "sync_role").as_deref() != Some("share") {
                                break;
                            }
                            let _ = sync_share(&st);
                            std::thread::sleep(Duration::from_secs(30 * 60));
                        });
                    }
                    _ => {}
                }
                // the MIDI pads chosen last time
                let midi_port: Option<String> = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT value FROM setting WHERE key = 'midi_port'", [], |r| r.get(0)).ok();
                if let Some(p) = midi_port {
                    let _ = midi::connect(&h2, &p);
                }
                let ndi: Vec<_> = cfgs.iter().filter_map(|c| Some((c.role.clone(), c.ndi?))).collect();
                for c in cfgs.into_iter().filter(|c| (c.show_on_startup || reopen.contains(&c.role)) && c.ndi.is_none()) {
                    if let Some(i) = wp_core::options::pick_display(&c, &names) {
                        st.outputs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(c.role.clone(), Some(i));
                        st.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(c.role.clone(), (Instant::now(), 0));
                        let (h3, role) = (h2.clone(), c.role.clone());
                        // never build windows on the main thread (WebView2 freezes)
                        tauri::async_runtime::spawn(async move {
                            let _ = build_output(&h3, &role, Some(i));
                        });
                    }
                }
                // what nobody sees comes after what people look at
                for (role, f) in ndi {
                    let _ = start_ndi_output(&h2, &role, f);
                }
                vcam::resume(&h2);
            });
            // Watchdog: an output that has not acknowledged for 4 s (crashed or hung
            // renderer, closed by accident) is rebuilt on the same display.
            std::thread::spawn(move || loop {
                let rev = handle.try_state::<AppState>().map(|s| s.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).revision).unwrap_or(0);
                let _ = handle.emit("heartbeat", rev);
                if let Some(s) = handle.try_state::<AppState>() {
                    // decks that advance by themselves
                    let cur = s.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
                    let n = s.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner).len();
                    if let Some(to) = cur.auto_due(cues::now_ms(), n) {
                        let next = show_at(&s, &cur, to);
                        *s.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = next;
                        broadcast(&handle, &s);
                    }
                    // alerts with a time limit clear themselves
                    let expired = s.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).alert.as_ref().map_or(false, |a| a.expired(cues::now_ms()));
                    if expired {
                        apply(&handle, &s, Command::SetAlert { alert: None });
                    }
                    // a squeeze back with a time limit goes back by itself
                    let done = s.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).squeeze.as_ref().and_then(|q| q.until_ms).is_some_and(|t| cues::now_ms() >= t);
                    if done {
                        apply(&handle, &s, Command::SetSqueeze { squeeze: None });
                    }
                    // a title leaves by itself when its time is up
                    let done = s.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).title.as_ref().and_then(|t| t.until_ms).is_some_and(|t| cues::now_ms() >= t);
                    if done {
                        apply(&handle, &s, Command::SetTitle { title: None });
                    }
                    tend_ndi(&handle, &s);
                    vcam::tend(&handle, &s);
                    web_page::tend(&handle, &s);
                    let wanted: Vec<(String, Option<usize>)> = s.outputs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().map(|(r, d)| (r.clone(), *d)).collect();
                    for (role, display) in wanted {
                        // a window being built, or still loading, is left alone. One that has not
                        // answered yet gets a minute: the first start of a day can take that long
                        // on a slow computer, and starting it again only made it flash and wait more
                        let answered = s.seen.lock().unwrap_or_else(std::sync::PoisonError::into_inner).contains(&role);
                        let gone = handle.get_webview_window(&format!("output-{role}")).is_none();
                        let patience = Duration::from_secs(if answered || gone { 15 } else { 60 });
                        if s.building.lock().unwrap_or_else(std::sync::PoisonError::into_inner).contains(&role) || s.born.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(&role).map_or(false, |t| t.elapsed() < patience) {
                            continue;
                        }
                        let silent = s.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(&role).map(|(t, _)| t.elapsed() > Duration::from_secs(4)).unwrap_or(true);
                        let missing = handle.get_webview_window(&format!("output-{role}")).is_none();
                        if silent || missing {
                            s.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role.clone(), (Instant::now(), 0));
                            // an output that was working and was lost comes back black until
                            // the operator resumes it; one that never started is not held
                            let had_worked = s.seen.lock().unwrap_or_else(std::sync::PoisonError::into_inner).contains(&role);
                            if had_worked && s.held.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(role.clone()) {
                                broadcast(&handle, &s);
                            }
                            let h = handle.clone();
                            // off the main thread: building a window there freezes WebView2
                            tauri::async_runtime::spawn(async move {
                                let _ = build_output(&h, &role, display);
                            });
                        }
                    }
                }
                std::thread::sleep(Duration::from_millis(1000));
            });
            applog::write("START", &format!("setup finished, {} s", since_start()));
            Ok(())
        })
        // closing the control window ends Worship Presenter: outputs, music, the phone
        // remote and the watchdog go with it (they used to keep running with no window)
        // screens fetch the newest picture of an NDI source here (ndi://localhost/frame/…)
        .register_asynchronous_uri_scheme_protocol("ndi", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            std::thread::spawn(move || {
                let uri = request.uri();
                let path = uri.path().trim_start_matches('/');
                let name = path.strip_prefix("frame/").map(pct_decode).unwrap_or_default();
                let url = uri.query().and_then(|q| q.split('&').find_map(|kv| kv.strip_prefix("url="))).map(pct_decode).unwrap_or_default();
                let st = app.state::<AppState>();
                // the web page that is live, for the screens that do not have the page itself
                if path == "sent/web" {
                    let role = uri.query().and_then(|q| q.split('&').find_map(|kv| kv.strip_prefix("role="))).map(pct_decode).unwrap_or_default();
                    let resp = match web_page::picture(&app, &role) {
                        Some(j) => tauri::http::Response::builder().status(200).header("Content-Type", "image/jpeg").header("Cache-Control", "no-store").body(j.to_vec()),
                        None => tauri::http::Response::builder().status(404).header("Cache-Control", "no-store").body(Vec::new()),
                    };
                    return responder.respond(resp.unwrap_or_default());
                }
                // the stream monitor: what an NDI output, or the recording, is sending
                let sent = match path.strip_prefix("sent/") {
                    Some("recording") => st.stream.latest(),
                    Some(p) => p.strip_prefix("ndi/").map(pct_decode).and_then(|key| st.ndi.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(&key).map(|j| j.slot.clone())).and_then(|s| s.latest()),
                    None => None,
                };
                let body = if let Some(f) = sent { Some(ndi::preview_jpeg(&f, 640)).filter(|j| !j.is_empty()) } else if name.is_empty() { None } else { st.ndi_inputs.frame(&st.ndi, &name, &url) };
                let resp = match body {
                    // the app's own pages may read the picture too (a replay records it); a website may not
                    Some(jpeg) => tauri::http::Response::builder().status(200).header("Content-Type", "image/jpeg").header("Cache-Control", "no-store").header("Access-Control-Allow-Origin", if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" }).body(jpeg),
                    None => tauri::http::Response::builder().status(404).header("Cache-Control", "no-store").body(Vec::new()),
                };
                responder.respond(resp.unwrap_or_default());
            });
        })
        .on_window_event(|window, event| {
            // the operator's window moved, resized or came to the front: outputs on the same
            // display let it go above them (see stack_outputs)
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Focused(true) | tauri::WindowEvent::ScaleFactorChanged { .. }) {
                stack_outputs(window.app_handle());
            }
            if window.label() == "main" {
                if let tauri::WindowEvent::Destroyed = event {
                    let app = window.app_handle().clone();
                    if let Some(st) = app.try_state::<AppState>() {
                        st.outputs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
                        // the phones are kept for the next start (not signed out)
                        remote::save_phones(&st);
                        st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
                        st.music.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
                    }
                    app.exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            search_songs,
            book_names,
            preview_song,
            bible_versions,
            preview_scripture,
            go_live,
            show_slide,
            set_mode,
            set_layout,
            undo_go_live,
            resync,
            list_displays,
            open_output,
            close_output,
            output_ack,
            release_output,
            output_status,
            import_file,
            list_schedules,
            open_schedule,
            new_schedule,
            save_schedule,
            rename_schedule,
            delete_schedule,
            last_schedule,
            get_song,
            preview_song_doc,
            save_song,
            refresh_live_item,
            import_review,
            song_files_review,
            song_files_import,
            relink_media,
            identify_output,
            identify_monitors,
            get_settings,
            set_setting,
            delete_song,
            list_backups,
            backup_now,
            inspect_backup,
            restore_backup,
            backups_folder,
            list_profiles,
            list_fonts,
            pulpit_notes,
            set_subtitles,
            cameras_get,
            cameras_save,
            camera_next,
            camera_take,
            sweep_play,
            replay_save,
            replay_show,
            replay_keep,
            set_transpose,
            set_text_adjust,
            foreign_theme_review,
            foreign_theme_import,
            pulpit_dismiss,
            speech::speech_status,
            speech::speech_start,
            speech::speech_stop,
            speech::speech_dismiss,
            speech::speech_mics,
            speech::speech_install_vosk,
            speech::speech_install_whisper,
            speech::speech_test_recording,
            speech::speech_save_notes,
            speech::speech_set_gain,
            speech::speech_default_mic,
            speech::speech_history,
            speech::speech_history_read,
            speech::speech_history_delete,
            presentation_import,
            presentation_page,
            presentation_finish,
            output_configs,
            output_config,
            save_output_config,
            service_intervals,
            save_service_interval,
            delete_service_interval,
            current_service_interval,
            usage_report,
            save_usage_report,
            song_tree,
            browse_songs,
            collection_create,
            collection_rename,
            collection_delete,
            collection_add,
            collection_remove,
            browse_chapter,
            rebuild_search,
            search_bible,
            reset_song_looks,
            music::music_status,
            music::music_set_playlist,
            music::music_play,
            music::music_pause,
            music::music_next,
            music::music_previous,
            music::music_stop,
            music::music_volume,
            music::music_unduck,
            music::music_set_rules,
            remote::remote_status,
            remote::remote_start,
            remote::remote_stop,
            remote::remote_follow,
            remote::remote_control_key,
            midi::midi_ports,
            midi::midi_use,
            midi::midi_learn,
            midi::midi_status,
            midi::midi_forget,
            remote::remote_control_key_get,
            remote::remote_pp_api,
            pco::pco_service_types,
            pco::pco_plans,
            pco::pco_import,
            pco::pco_secret_set,
            pco::pco_secret_saved,
            remote::remote_new_pin,
            remote::remote_revoke,
            remote::remote_end_all,
            ndi_status,
            vcam_status,
            vcam_set,
            vcam_setup,
            ndi_self_test,
            open_ndi_runtime_page,
            set_window_look,
            show_main_window,
            prepare_main_window,
            ndi_sources,
            set_media_options,
            theme_rules,
            theme_gallery,
            quick_song,
            screens_power,
            set_live_langs,
            remember_song_langs,
            preview_item,
            set_transition,
            set_media_cue,
            set_auto_every,
            scripture_neighbour,
            media_set,
            set_media_off,
            set_background,
            set_props,
            set_squeeze,
            set_title,
            table_read,
            titles_list,
            title_score,
            title_export,
            title_import,
            title_save,
            title_delete,
            squeezes_list,
            squeeze_templates,
            squeeze_save,
            squeeze_delete,
            clear_all,
            props_list,
            songs_repair_bilingual,
            package_contents,
            package_export,
            songs_export,
            hymn_board,
            lectionary_for,
            tune_get,
            tune_set,
            lectionary_import,
            spelling_check,
            package_review,
            package_import,
            macros_list,
            timeline_get,
            timeline_save,
            timeline_delete,
            macro_save,
            macro_delete,
            slide_actions,
            slide_action_set,
            prop_save,
            prop_delete,
            output_add,
            output_remove,
            updates_on,
            recovery_info,
            liturgy_add,
            recovery_dismiss,
            status_all,
            check::dashboard,
            check::system_check,
            check::things_to_open,
            check::web_answers,
            web_page::web_over,
            canvas_templates,
            screens_are_on,
            outline_deck,
            item_collections,
            smart_rules,
            songs_replace_plan,
            import_ews,
            songs_to_library,
            songs_replace_apply,
            smart_rules_set,
            bible_catalogue,
            lyrics_search,
            lyrics_words,
            lyrics_add,
            log_error,
            update_check,
            update_install,
            stream::stream_install_ffmpeg,
            secrets::stream_key_set,
            online::online_key_set,
            online::online_keys_saved,
            online::online_search,
            online::online_download,
            online::online_open,
            secrets::stream_keys_saved,
            stream::stream_start,
            stream::stream_stop,
            stream::stream_status,
            open_logs,
            diagnostic_report,
            sync_status,
            sync_set,
            sync_share_now,
            sync_take_now,
            bible_download,
            item_collection_create,
            item_collection_rename,
            item_collection_delete,
            item_collection_add,
            item_collection_remove,
            item_collection_items,
            save_theme_rules,
            resolve_theme,
            reveal_media,
            list_announcements,
            get_announcement,
            announcement_templates,
            save_announcement,
            delete_announcement,
            preview_announcement,
            set_auto_loop,
            set_auto_paused,
            set_repeat,
            set_lining_out,
            timer_start,
            timer_control,
            alert_show,
            alert_clear,
            cue_presets,
            save_timer_preset,
            save_alert_preset,
            delete_cue_preset,
            get_theme,
            export_theme,
            import_theme,
            set_stage_message,
            media_root,
            list_media,
            import_media,
            set_media_meta,
            save_media_thumb,
            rename_media,
            media_used_by,
            delete_media,
            media_control,
            active_themes,
            list_themes,
            save_theme,
            duplicate_theme,
            theme_scripture,
            theme_as_scripture,
            old_scripture_layouts,
            rebuild_scripture_layouts,
            delete_theme,
            set_default_theme,
            current_profile,
            create_profile,
            rename_profile,
            delete_profile,
            switch_profile,
            data_home::data_folder,
            data_home::data_folder_open,
            data_home::data_folder_check,
            data_home::data_folder_use,
            data_home::profile_add_sent,
        ])
        .build(tauri::generate_context!())
        .expect("Worship Presenter failed to start")
        .run(|_, event| {
            // a normal close: no power cut to recover from next time
            if let tauri::RunEvent::Exit = event {
                if let Some(f) = RUNNING_FLAG.get() {
                    let _ = std::fs::remove_file(f);
                }
                only_one::leave();
            }
        });
}

#[cfg(test)]
mod scripture_display_tests {
    use super::*;

    fn bible() -> Connection {
        let c = wp_core::db::open_memory().unwrap();
        c.execute("INSERT INTO bible_version (id, code, name, lang) VALUES (1, 'NKJV', 'NKJV', 'en')", []).unwrap();
        c.execute("INSERT INTO bible_book (version_id, book_no, name, aliases, chapters) VALUES (1, 43, 'John', 'John', 21)", []).unwrap();
        for v in 16..=18 {
            c.execute("INSERT INTO bible_verse (version_id, book_no, chapter, verse, text) VALUES (1, 43, 3, ?1, ?2)", rusqlite::params![v, format!("Verse {v} text")]).unwrap();
        }
        c
    }

    fn slides(c: &Connection) -> Vec<Slide> {
        let item = ProgramItem::Scripture { reference: "John 3:16-18".into(), versions: vec!["NKJV".into()], theme_id: None };
        build_slides(c, &item, &LiveState::default()).unwrap().0
    }

    fn set(c: &Connection, k: &str, v: &str) {
        c.execute("INSERT OR REPLACE INTO setting (key, value) VALUES (?1, ?2)", [k, v]).unwrap();
    }

    #[test]
    fn easyworship_scripture_options() {
        let c = bible();
        let s = slides(&c);
        assert_eq!(s.len(), 3);
        assert_eq!((s[0].primary[0].as_str(), s[0].reference.as_deref()), ("Verse 16 text", Some("John 3:16-18")), "as before: whole passage on every slide");
        set(&c, "scripture_verse_numbers", "on");
        assert_eq!(slides(&c)[1].primary[0], "17 Verse 17 text");
        set(&c, "scripture_verse_numbers", "super");
        assert!(slides(&c)[0].primary[0].starts_with("¹⁶"));
        set(&c, "scripture_verse_numbers", "");
        set(&c, "scripture_verses_per_slide", "2");
        let s = slides(&c);
        assert_eq!(s.len(), 2, "16-17, then 18");
        assert_eq!((s[0].label.as_str(), s[0].first_key, s[0].last_key, s[0].primary.len()), ("3:16", 3016, 3017, 2));
        set(&c, "scripture_ref_scope", "verse");
        set(&c, "scripture_ref_where", "first");
        let s = slides(&c);
        assert_eq!((s[0].reference.as_deref(), s[1].reference.as_deref()), (Some("John 3:16-17"), Some("")), "first slide only, its own verses");
        set(&c, "scripture_abbrev", "true");
        set(&c, "scripture_ref_where", "");
        assert_eq!(slides(&c)[1].reference.as_deref(), Some("Jn 3:18"));
        set(&c, "scripture_ref_only", "true");
        let s = slides(&c);
        assert!(s.iter().all(|x| x.primary.is_empty() && x.reference.as_deref().is_some_and(|r| !r.is_empty())), "reference only: no words, reference always");
    }
}

#[cfg(test)]
mod ews_tests {
    #[test]
    fn slides_become_sections() {
        let sl = |l: Option<&str>, w: &[&str]| (l.map(str::to_string), w.iter().map(|x| x.to_string()).collect::<Vec<_>>());
        let body = super::ews_body(&[sl(Some("V1"), &["Jesus, ’nye W’ Asɔr", "Yɛ n’ Agyenkwa"]), sl(None, &["Wɔrosɔ ne gyedzi"]), sl(Some("C"), &["Amen"]), sl(Some("V2"), &["Tsew ne bra"])]);
        assert_eq!(body, "[V1]\nJesus, ’nye W’ Asɔr\nYɛ n’ Agyenkwa\nWɔrosɔ ne gyedzi\n\n[C]\nAmen\n\n[V2]\nTsew ne bra");
        assert_eq!(wp_core::songs::parse_body(&body).len(), 3, "the editor reads it as three sections");
        assert!(super::ews_body(&[sl(None, &["no names at all"])]).starts_with("[V1]\n"));
    }
}

#[cfg(test)]
mod song_option_tests {
    use super::*;

    /// A song with V1, C, V2 and a hymn number, through the real Preview/Live path.
    fn song(c: &Connection) -> i64 {
        let doc = wp_core::songs::SongDoc {
            id: None,
            title: "Blessed Assurance".into(),
            author: Some("Fanny J. Crosby".into()),
            copyright: None,
            ccli: None,
            numbers: vec![wp_core::songs::Number { hymnal: "MHB".into(), number: "422".into() }],
            lyrics: vec![wp_core::songs::Lyric { lang: "en".into(), body: "[V1]\nverse one\n\n[C]\nthe chorus\n\n[V2]\nverse two".into() }],
            sequence: String::new(),
            lines_per_slide: None,
            key: None,
        };
        wp_core::songs::save(c, &doc).unwrap()
    }
    fn labels(c: &Connection, id: i64) -> Vec<String> {
        let item = ProgramItem::Song { song_id: id, title: "Blessed Assurance".into(), lyrics: None, theme_id: None, langs: None };
        build_slides(c, &item, &LiveState::default()).unwrap().0.into_iter().map(|s| s.label).collect()
    }
    fn set(c: &Connection, k: &str, v: &str) {
        c.execute("INSERT OR REPLACE INTO setting (key, value) VALUES (?1, ?2)", [k, v]).unwrap();
    }

    #[test]
    fn a_title_is_drawn_at_rest_by_the_built_in_renderer() {
        let t: wp_core::titles::Title = serde_json::from_value(serde_json::json!({
            "id": null, "name": "Speaker", "fields": ["Name", "Role"], "layers": [
                { "id": "r", "name": "Role bar", "kind": "box", "x": 132, "y": 936, "w": 560, "h": 58, "fill": "#e2a62b", "grow": { "fields": [1], "pad": 70 }, "in": { "how": "fade", "start": 0, "len": 1 }, "out": { "how": "fade", "start": 0, "len": 1 } },
                { "id": "b", "name": "Bar", "kind": "box", "x": 132, "y": 826, "w": 760, "h": 110, "fill": "#14233f", "grow": { "fields": [0], "pad": 84 }, "in": { "how": "fade", "start": 0, "len": 1 }, "out": { "how": "fade", "start": 0, "len": 1 } },
                { "id": "n", "name": "Name", "kind": "text", "field": 0, "x": 172, "y": 826, "w": 1500, "h": 110, "size": 62, "weight": 700, "font": "Noto Sans", "color": "#ffffff", "in": { "how": "fade", "start": 0, "len": 1 }, "out": { "how": "fade", "start": 0, "len": 1 } },
                { "id": "o", "name": "Role", "kind": "text", "field": 1, "x": 166, "y": 936, "w": 1500, "h": 58, "size": 34, "weight": 600, "font": "Noto Sans", "color": "#1a1405", "in": { "how": "fade", "start": 0, "len": 1 }, "out": { "how": "fade", "start": 0, "len": 1 } }
            ] })).unwrap();
        let mut r = wp_render::Renderer::new();
        let mut draw = |row: [&str; 2]| {
            let row = row.map(String::from);
            let theme = wp_core::titles::at_rest(&t, &row, &|_| String::new(), 960.0, 540.0, &mut |s, f, w, i, z| r.line_width(s, f, w, i, z));
            r.render(&theme, &wp_render::Content::default(), 960, 540, std::path::Path::new("/x"))
        };
        let px = |f: &[u8], x: usize, y: usize| { let i = (y * 960 + x) * 4; [f[i + 2], f[i + 1], f[i], f[i + 3]] };
        // how far right the bar reaches on a line above its words
        let end = |f: &[u8], y: usize| (0..960).rev().find(|x| px(f, *x, y)[3] > 0).unwrap_or(0);
        let (short, long) = (draw(["Ama", "Leader"]), draw(["Rev. Dr Emmanuel Asante", ""]));
        if let Ok(p) = std::env::var("TITLE_RAW") {
            std::fs::write(p, &long).unwrap();
        }
        assert_eq!(px(&short, 70, 418), [0x14, 0x23, 0x3f, 255]);
        assert_eq!(px(&short, 500, 100)[3], 0, "see-through elsewhere");
        assert!(end(&long, 418) > end(&short, 418) + 100, "the bar grows with the name");
        assert_eq!(px(&long, 70, 480)[3], 0, "no role, no role bar");
    }

    #[test]
    fn chorus_after_each_verse_and_a_title_slide() {
        let c = wp_core::db::open_memory().unwrap();
        let id = song(&c);
        assert_eq!(labels(&c, id), vec!["V1", "C", "V2"], "as written");
        set(&c, "song_chorus_after_verse", "true");
        assert_eq!(labels(&c, id), vec!["V1", "C", "V2", "C"], "the chorus after every verse");
        // the song's own play order wins over the setting
        c.execute("UPDATE song SET default_sequence = 'V1 V2 C' WHERE id = ?1", [id]).unwrap();
        assert_eq!(labels(&c, id), vec!["V1", "V2", "C"], "the song's own order (was ignored on the screens before)");
        set(&c, "song_title_slide", "true");
        let item = ProgramItem::Song { song_id: id, title: "Blessed Assurance".into(), lyrics: None, theme_id: None, langs: None };
        let s = build_slides(&c, &item, &LiveState::default()).unwrap().0;
        assert_eq!(s[0].label, "Title");
        assert_eq!(s[0].primary, vec!["MHB 422 · Blessed Assurance".to_string(), "Fanny J. Crosby".to_string()]);
        // the song theme lays out its own title slide
        let tid = wp_core::themes::default_id(&c, "song").expect("a default song theme");
        let j: String = c.query_row("SELECT json FROM theme WHERE id = ?1", [tid], |r| r.get(0)).unwrap();
        let mut v: serde_json::Value = serde_json::from_str(&j).unwrap();
        v["titleSlide"] = serde_json::json!("Hymn {no}\n{title}\n{key}");
        c.execute("UPDATE theme SET json = ?1 WHERE id = ?2", rusqlite::params![v.to_string(), tid]).unwrap();
        let s = build_slides(&c, &item, &LiveState::default()).unwrap().0;
        assert_eq!(s[0].primary, vec!["Hymn 422".to_string(), "Blessed Assurance".to_string()], "the theme's pattern; no key, no line");
        // a song from EasyWorship: its number only in its title, and a pattern of number and author
        v["titleSlide"] = serde_json::json!("{number}\n{author}");
        c.execute("UPDATE theme SET json = ?1 WHERE id = ?2", rusqlite::params![v.to_string(), tid]).unwrap();
        let ew = wp_core::songs::save(
            &c,
            &wp_core::songs::SongDoc {
                id: None,
                title: "MHB 1, ENG&FANTE".into(),
                author: Some("Charles Wesley".into()),
                copyright: None,
                ccli: None,
                numbers: vec![],
                lyrics: vec![wp_core::songs::Lyric { lang: "en".into(), body: "[V1]\nO for a thousand tongues".into() }],
                sequence: String::new(),
                lines_per_slide: None,
                key: None,
            },
        )
        .unwrap();
        let item = ProgramItem::Song { song_id: ew, title: "MHB 1, ENG&FANTE".into(), lyrics: None, theme_id: None, langs: None };
        let s = build_slides(&c, &item, &LiveState::default()).unwrap().0;
        assert_eq!(s[0].primary, vec!["MHB 1".to_string(), "Charles Wesley".to_string()], "the number shows (it was left out)");
    }
}

#[cfg(test)]
mod bilingual_order_tests {
    use super::*;

    #[test]
    fn an_empty_lower_third_leaves_no_band_over_ndi() {
        let c = wp_core::db::open_memory().unwrap();
        let theme = wp_core::themes::for_screen(&c, None, true, "song", None);
        let seen = |on_air: bool| {
            let f = wp_render::Renderer::new().render(&lower_third_on_air(theme.clone(), on_air), &wp_render::Content::default(), 640, 360, std::path::Path::new("."));
            f.chunks(4).filter(|p| p[3] > 0).count()
        };
        assert!(seen(true) > 0, "on air, the band is there");
        assert_eq!(seen(false), 0, "Blank, Logo or nothing live: fully see-through");
        // Clear: the layers go; of the backgrounds a lower third keeps only a plain colour
        let bg = |kind: &str, lower: bool| cleared(serde_json::json!({ "background": { "kind": kind }, "layers": [1, 2] }), lower);
        assert_eq!(bg("color", true), serde_json::json!({ "background": { "kind": "color" }, "layers": [] }));
        assert_eq!(bg("video", true)["background"]["kind"], "transparent");
        assert_eq!(bg("video", false)["background"]["kind"], "video");
        assert_eq!(short_ndi_version("NDI SDK WIN64 12:51:52 Apr 13 2026 6.3.2.0"), "6.3.2.0");
        assert_eq!(short_ndi_version("unknown"), "unknown");
    }

    #[test]
    fn two_languages_survive_a_play_order() {
        let c = wp_core::db::open_memory().unwrap();
        let doc = wp_core::songs::SongDoc {
            id: None,
            title: "MHB 1, ENG&FANTE".into(),
            author: None,
            copyright: None,
            ccli: None,
            numbers: vec![],
            lyrics: vec![
                wp_core::songs::Lyric { lang: "en".into(), body: "[V1]\nO for a thousand tongues\nMy great Redeemer's praise\n\n[V2]\nJesus the name".into() },
                wp_core::songs::Lyric { lang: "fat".into(), body: "[V1]\nMeenya ngyiramá\nMeyi mo Pomfò\n\n[V2]\nYesu edzin".into() },
            ],
            sequence: String::new(),
            lines_per_slide: None,
            key: None,
        };
        let id = wp_core::songs::save(&c, &doc).unwrap();
        let item = ProgramItem::Song { song_id: id, title: doc.title.clone(), lyrics: None, theme_id: None, langs: None };
        let second = |c: &Connection| build_slides(c, &item, &LiveState::default()).unwrap().0.iter().map(|s| s.second.len()).collect::<Vec<_>>();
        println!("as written: {:?}", second(&c));
        c.execute("UPDATE song SET default_sequence = 'V1 V2' WHERE id = ?1", [id]).unwrap();
        println!("with an order: {:?}", second(&c));
        assert!(second(&c).iter().all(|n| *n > 0), "the second language is on every slide with an order too");
    }

    fn song(c: &Connection, title: &str, langs: &[(&str, &str)]) -> i64 {
        let doc = wp_core::songs::SongDoc {
            id: None,
            title: title.into(),
            author: None,
            copyright: None,
            ccli: None,
            numbers: vec![],
            lyrics: langs.iter().map(|(l, b)| wp_core::songs::Lyric { lang: (*l).into(), body: format!("[V1]\n{b}") }).collect(),
            sequence: String::new(),
            lines_per_slide: None,
            key: None,
        };
        wp_core::songs::save(c, &doc).unwrap()
    }

    #[test]
    fn a_lower_third_without_media_has_no_picture_behind_its_words() {
        let c = wp_core::db::open_memory().unwrap();
        let mut cfg = wp_core::options::output(&c, "alternate").unwrap();
        let theme = |kind: &str| serde_json::json!({ "background": { "kind": kind, "color": "#112233", "image": "a.jpg" }, "layers": [{ "kind": "text" }] });
        let kind = |t: serde_json::Value| t["background"]["kind"].as_str().unwrap().to_string();
        let mut live = LiveState { mode: Mode::Live, ..LiveState::default() };
        assert_eq!(kind(lower_bg(theme("image"), Some(&cfg), &live)), "image", "media on: as the theme says");
        cfg.layers = Some(wp_core::options::Layers { media: false, ..wp_core::options::look_layers("lower") });
        let off = lower_bg(theme("video"), Some(&cfg), &live);
        assert_eq!(off["layers"].as_array().unwrap().len(), 1, "the band and the words stay");
        assert_eq!(kind(off), "transparent");
        assert_eq!(kind(lower_bg(theme("color"), Some(&cfg), &live)), "color", "a plain colour is not a picture");
        cfg.layers = None;
        live.media_off = true;
        assert_eq!(kind(lower_bg(theme("image"), Some(&cfg), &live)), "transparent", "Media switched off in Live");
    }

    #[test]
    fn a_see_through_screen_goes_solid_only_when_filled() {
        let c = wp_core::db::open_memory().unwrap();
        let full = wp_core::options::OutputConfig { alpha: true, ..wp_core::options::output(&c, "main").unwrap() };
        let live = LiveState { mode: Mode::Live, ..LiveState::default() };
        let pic = Some(ProgramItem::Media { media_id: 3, title: "Forest".into() });
        let song = Some(ProgramItem::Song { song_id: 1, title: "MHB 1".into(), lyrics: None, theme_id: None, langs: None });
        assert!(screen_filled(&full, &live, &pic, &[]), "a green forest keeps its greens");
        assert!(!screen_filled(&full, &live, &song, &[]), "see-through around the words");
        assert!(!screen_filled(&full, &LiveState { media_off: true, ..live.clone() }, &pic, &[]), "the picture is hidden");
        assert!(screen_filled(&full, &LiveState { mode: Mode::Logo, ..live.clone() }, &song, &[]), "the logo");
        assert!(!screen_filled(&full, &LiveState { mode: Mode::Blank, ..live.clone() }, &pic, &[]));
        for look in ["words", "canvas"] {
            let s = wp_core::options::OutputConfig { look: look.into(), ..full.clone() };
            assert!(!screen_filled(&s, &live, &pic, &[]), "{look}");
        }
    }

    #[test]
    fn a_live_picture_fills_the_frame_even_on_a_see_through_screen() {
        let live = LiveState { mode: Mode::Live, ..LiveState::default() };
        let pic = Some(ProgramItem::Media { media_id: 3, title: "Sunrise".into() });
        assert!(live_shows_full_frame(&live, &pic, &[]), "a picture or video is the frame");
        let song = Some(ProgramItem::Song { song_id: 1, title: "MHB 1".into(), lyrics: None, theme_id: None, langs: None });
        assert!(!live_shows_full_frame(&live, &song, &[]), "words stay see-through behind");
        let blank = LiveState { mode: Mode::Blank, ..LiveState::default() };
        assert!(!live_shows_full_frame(&blank, &pic, &[]), "Blank clears it");
    }

    #[test]
    fn a_qr_code_is_drawn_black_on_white_and_the_time_left_reads_well() {
        let (w, h) = (300u32, 200u32);
        let p = qr_picture("https://pay.example/give", w, h).unwrap();
        let at = |x: u32, y: u32| p[((y * w + x) * 4) as usize];
        let clear = |x: u32, y: u32| p[((y * w + x) * 4 + 3) as usize] == 0;
        assert!(clear(2, 100), "see-through beside the code");
        assert_eq!(at(150, 12), 255, "its quiet edge is white");
        assert!(p.chunks(4).filter(|c| c[3] == 255 && c[0] == 0).count() > 2000, "black squares");
        assert!(qr_picture("  ", w, h).is_none() && qr_picture("x", 8, 8).is_none());
        assert_eq!([time_left(299_001), time_left(3_600_000), time_left(0), time_left(-12_500)], ["5:00", "1:00:00", "0:00", "+0:12"]);
    }

    #[test]
    fn the_built_in_ndi_renderer_draws_a_canvas() {
        use wp_core::canvas::{Border, Canvas, Content as Piece, View};
        let v = |id: &str, x: f32, w: f32, content: Piece, bg: Option<&str>| View { id: id.into(), name: id.into(), x, y: 0.0, w, h: 100.0, content, background: bg.map(String::from), opacity: 1.0, border: None, radius: 0.0, style: None };
        let mut right = v("right", 50.0, 50.0, Piece::Text { text: "Welcome".into(), color: "#ffffff".into(), size: 30.0, align: "center".into(), bold: true }, Some("#0000ff"));
        right.border = Some(Border { color: "#00ff00".into(), width: 4.0 });
        let canvas = Canvas { views: vec![v("left", 0.0, 50.0, Piece::Empty, Some("#ff0000")), right], background: "#000000".into(), ..Canvas::default() };
        let mut r = wp_render::Renderer::new();
        let none = |_: i64| None;
        let words = CanvasWords { full: None, lower: None };
        let dir = std::env::temp_dir();
        let f = draw_canvas(&mut r, 160, 90, &canvas, &words, true, "", &Default::default(), None, &none, &dir);
        let px = |x: usize, y: usize| f[(y * 160 + x) * 4..][..4].to_vec();
        assert_eq!(px(10, 10), vec![0, 0, 255, 255], "the left view is red (BGRA)");
        assert_eq!(px(100, 5)[..3], [255, 0, 0], "the right view is blue");
        assert_eq!(px(158, 45)[..3], [0, 255, 0], "with its green border");
        let lit = (85..155).flat_map(|x| (30..60).map(move |y| (x, y))).filter(|&(x, y)| px(x, y)[..3] == [255, 255, 255] || px(x, y)[0] > 230 && px(x, y)[1] > 230).count();
        assert!(lit > 20, "the white text is drawn ({lit} pixels)");
        // Blank: the views' own content goes; the canvas colour stays
        let blank = draw_canvas(&mut r, 160, 90, &Canvas { views: vec![v("t", 0.0, 100.0, Piece::Text { text: "Hi".into(), color: "#ffffff".into(), size: 60.0, align: "center".into(), bold: true }, None)], background: "#000000".into(), ..Canvas::default() }, &words, false, "", &Default::default(), None, &none, &dir);
        assert!(blank.chunks_exact(4).all(|p| p[..3] == [0, 0, 0]), "nothing but black");
    }

    #[test]
    fn two_languages_take_previews_one_language_choice() {
        let c = wp_core::db::open_memory().unwrap();
        let id = song(&c, "Two", &[("en", "Morning light"), ("tw", "Anɔpa hann")]);
        let only = |l: &str| ProgramItem::Song { song_id: id, title: "Two".into(), lyrics: None, theme_id: None, langs: Some(vec![l.into()]) };
        let s = build_slides(&c, &only("tw"), &LiveState::default()).unwrap().0;
        assert_eq!(s[0].primary, vec!["Anɔpa hann".to_string()]);
        assert!(s[0].second.is_empty(), "Twi alone");
        // both chosen shows both, even while the Live switch shows one
        let both = ProgramItem::Song { song_id: id, title: "Two".into(), lyrics: None, theme_id: None, langs: Some(vec!["en".into(), "tw".into()]) };
        let live = LiveState { lang_mode: LangMode::Primary, ..LiveState::default() };
        let s = build_slides(&c, &both, &live).unwrap().0;
        assert_eq!(s[0].second, vec!["Anɔpa hann".to_string()]);
        // no choice: the Live switch decides, as before
        let none = ProgramItem::Song { song_id: id, title: "Two".into(), lyrics: None, theme_id: None, langs: None };
        assert!(build_slides(&c, &none, &live).unwrap().0[0].second.is_empty());
    }

    #[test]
    fn two_languages_ignore_a_choice_and_keep_their_order() {
        let c = wp_core::db::open_memory().unwrap();
        let id = song(&c, "Two", &[("en", "Morning light"), ("tw", "Anɔpa hann")]);
        // an old service item that chose Twi first
        let item = ProgramItem::Song { song_id: id, title: "Two".into(), lyrics: None, theme_id: None, langs: Some(vec!["tw".into(), "en".into()]) };
        let s = build_slides(&c, &item, &LiveState::default()).unwrap().0;
        assert_eq!(s[0].primary, vec!["Morning light".to_string()]);
        assert_eq!(s[0].second, vec!["Anɔpa hann".to_string()]);
    }

    #[test]
    fn a_choice_for_three_languages_carries_on_to_songs_with_them() {
        let c = wp_core::db::open_memory().unwrap();
        let a = song(&c, "A", &[("en", "A en"), ("fat", "A fat"), ("tw", "A tw")]);
        let b = song(&c, "B", &[("en", "B en"), ("tw", "B tw"), ("fat", "B fat")]);
        let d = song(&c, "D", &[("en", "D en"), ("gaa", "D ga"), ("tw", "D tw")]);
        let two = song(&c, "Two", &[("en", "T en"), ("fat", "T fat")]);
        let shown = |id: i64| {
            let s = build_slides(&c, &ProgramItem::Song { song_id: id, title: String::new(), lyrics: None, theme_id: None, langs: None }, &LiveState::default()).unwrap().0;
            (s[0].primary.clone(), s[0].second.clone())
        };
        assert_eq!(shown(a), (vec!["A en".to_string()], vec!["A fat".to_string()]), "nothing chosen yet: the first two");
        remember_lang_pick(&c, a, None, Some(&["fat".into(), "tw".into()]));
        assert_eq!(shown(b), (vec!["B fat".to_string()], vec!["B tw".to_string()]), "the next song with Fante and Twi");
        assert_eq!(shown(d), (vec!["D en".to_string()], vec!["D ga".to_string()]), "a song without Fante: its own first two");
        assert_eq!(shown(two), (vec!["T en".to_string()], vec!["T fat".to_string()]), "a song in two: as always");
        // a choice made on a song in two is not kept
        remember_lang_pick(&c, two, None, Some(&["fat".into()]));
        assert_eq!(shown(b).0, vec!["B fat".to_string()]);
        assert_eq!(shown(b).1, vec!["B tw".to_string()]);
    }
}

#[cfg(test)]
mod recovery_tests {
    use super::*;

    #[test]
    fn a_power_cut_with_something_on_the_screens_is_picked_up() {
        let mut st = LiveState::default();
        st.schedule_id = Some(7);
        st.item_idx = Some(2);
        st.slide_idx = 3;
        st.mode = Mode::Live;
        let bytes = serde_json::to_vec(&st).unwrap();
        assert_eq!(recovery_from(true, Some(&bytes), 40), Some(Recovery { schedule_id: Some(7), item_idx: 2, slide_idx: 3, mode: Mode::Live, age_secs: 40, item: None }));
        assert_eq!(recovery_from(false, Some(&bytes), 40), None, "a normal close: nothing to recover");
        st.mode = Mode::Logo;
        assert_eq!(recovery_from(true, Some(&serde_json::to_vec(&st).unwrap()), 40).map(|r| r.mode), Some(Mode::Logo), "the logo comes back as the logo");
        st.mode = Mode::Blank;
        assert_eq!(recovery_from(true, Some(&serde_json::to_vec(&st).unwrap()), 40), None, "the screens were blank anyway");
        assert_eq!(recovery_from(true, None, 40), None);
        assert_eq!(open_screens_in("SystemTime { .. }\nopen:main,foldback"), vec!["main".to_string(), "foldback".to_string()]);
        assert!(open_screens_in("SystemTime { .. }").is_empty(), "an old marker lists none");
        assert_eq!(recovery_from(true, Some(b"damaged"), 40), None);
    }
}
