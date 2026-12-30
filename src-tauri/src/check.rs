//! Before and during the service: the output dashboard (every screen, NDI stream and the
//! recording at a glance) and "Check system" (everything that should be ready, each
//! problem with where to fix it).

use crate::AppState;
use wp_core::live::Mode;
use serde::Serialize;
use std::path::Path;
use std::time::Duration;
use tauri::{AppHandle, State};

#[derive(Serialize)]
pub struct OutputTile {
    pub role: String,
    pub name: String,
    /// "monitor", "ndi" or "recording"
    pub kind: String,
    /// live | blank | logo | clear | idle | held | silent | off | problem | recording | streaming
    pub state: String,
    pub detail: String,
}

#[derive(Serialize)]
pub struct Dashboard {
    pub tiles: Vec<OutputTile>,
    pub screens_off: bool,
}

/// An output that has not answered for this long is shown as not answering.
const SILENT: f32 = 5.0;

#[tauri::command(async)]
pub fn dashboard(app: AppHandle, st: State<'_, AppState>) -> Dashboard {
    let screens_off = st.screens_off.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some();
    let mode = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).mode;
    let has_item = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some();
    let showing = match mode {
        Mode::Blank => "blank",
        Mode::Logo => "logo",
        Mode::Clear => "clear",
        Mode::Live if has_item => "live",
        _ => "idle",
    };
    let configs = wp_core::options::outputs(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).unwrap_or_default();
    let open = st.outputs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let held = st.held.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let acks = st.acks.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let ndi: Vec<String> = st.ndi.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).keys().filter_map(|k| k.strip_prefix("out-").map(str::to_string)).collect();
    let mut tiles = vec![];
    for c in &configs {
        let in_use = c.display_index.is_some() || c.ndi.is_some() || c.custom.is_some() || open.contains_key(&c.role);
        if !in_use {
            continue;
        }
        let is_ndi = c.ndi.is_some();
        let (state, detail) = if screens_off {
            ("off", "Screens are switched off".to_string())
        } else if is_ndi {
            let problem = st.ndi.wanted.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(&c.role).and_then(|w| w.problem.clone());
            match problem {
                Some(p) => ("problem", format!("Not being sent over NDI: {p}")),
                None if ndi.contains(&c.role) => (showing, "Sending over NDI".to_string()),
                None => ("off", "Closed, not being sent over NDI".to_string()),
            }
        } else if !open.contains_key(&c.role) {
            ("off", "Not open on a monitor".to_string())
        } else if held.contains(&c.role) {
            ("held", "Waiting for the screen to be ready again".to_string())
        } else {
            let silent = acks.get(&c.role).map(|(t, _)| t.elapsed().as_secs_f32()).unwrap_or(0.0);
            if silent > SILENT {
                ("silent", format!("Has not answered for {} s", silent as u64))
            } else {
                (showing, c.display_name.clone().map(|n| format!("On {n}")).unwrap_or_else(|| "On its monitor".into()))
            }
        };
        tiles.push(OutputTile { role: c.role.clone(), name: c.name.clone(), kind: if is_ndi { "ndi".into() } else { "monitor".into() }, state: state.into(), detail });
    }
    // the recording and the stream online
    if let Some(r) = crate::stream::running_summary(&app) {
        tiles.push(r);
    }
    Dashboard { tiles, screens_off }
}

#[derive(Serialize)]
pub struct Check {
    pub id: String,
    pub label: String,
    /// ok | warn | bad
    pub status: String,
    pub detail: String,
    /// where to fix it (a Settings page, or "screens")
    pub fix: Option<String>,
}

fn check(id: &str, label: &str, status: &str, detail: impl Into<String>, fix: Option<&str>) -> Check {
    Check { id: id.into(), label: label.into(), status: status.into(), detail: detail.into(), fix: fix.map(str::to_string) }
}

/// Free space on the drive holding `p`, in bytes.
pub fn free_space(p: &Path) -> Option<u64> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        let wide: Vec<u16> = p.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        let mut free: u64 = 0;
        let ok = unsafe { windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(wide.as_ptr(), &mut free, std::ptr::null_mut(), std::ptr::null_mut()) };
        if ok != 0 { Some(free) } else { None }
    }
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        let c = std::ffi::CString::new(p.as_os_str().as_bytes()).ok()?;
        let mut s: libc::statvfs = unsafe { std::mem::zeroed() };
        if unsafe { libc::statvfs(c.as_ptr(), &mut s) } == 0 { Some(s.f_bavail as u64 * s.f_frsize as u64) } else { None }
    }
}

fn newest_file_age(dir: &Path) -> Option<Duration> {
    std::fs::read_dir(dir).ok()?.filter_map(|e| e.ok()?.metadata().ok()?.modified().ok()).max().and_then(|t| t.elapsed().ok())
}

#[tauri::command(async)]
pub fn system_check(app: AppHandle, st: State<'_, AppState>, items: Option<Vec<crate::ProgramItem>>) -> Vec<Check> {
    let mut out = vec![];
    let dash = dashboard(app.clone(), st.clone());
    // screens
    let main = dash.tiles.iter().find(|t| t.role == "main");
    out.push(match main {
        _ if dash.screens_off => check("screens", "Screens", "bad", "Every screen is switched off (the Screens button).", Some("screens")),
        None => check("main", "Main screen", "bad", "No main screen is set up: choose its monitor (or NDI) in Outputs.", Some("outputs")),
        Some(t) if t.state == "off" || t.state == "problem" => check("main", "Main screen", "bad", format!("{}.", t.detail.trim_end_matches('.')), Some("outputs")),
        Some(t) if t.state == "silent" || t.state == "held" => check("main", "Main screen", "bad", format!("{}.", t.detail.trim_end_matches('.')), Some("outputs")),
        Some(t) => check("main", "Main screen", "ok", format!("{}.", t.detail.trim_end_matches('.')), None),
    });
    for t in dash.tiles.iter().filter(|t| t.role != "main" && t.kind != "recording") {
        let bad = matches!(t.state.as_str(), "off" | "problem" | "silent" | "held");
        out.push(check(&format!("out-{}", t.role), &t.name, if bad { "warn" } else { "ok" }, format!("{}.", t.detail.trim_end_matches('.')), bad.then_some("outputs")));
    }
    // NDI: sending, and someone receiving it
    {
        let jobs = st.ndi.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        for (key, j) in jobs.iter().filter(|(k, j)| k.starts_with("out-") && !j.stop.load(std::sync::atomic::Ordering::Relaxed)) {
            let seen = j.stats.connections.load(std::sync::atomic::Ordering::Relaxed);
            let sent = j.stats.captured.load(std::sync::atomic::Ordering::Relaxed);
            out.push(if sent == 0 && j.started.elapsed().as_secs() > 3 {
                check(&format!("ndi-{key}"), &j.name, "bad", "Started, but no picture has been sent yet.", Some("outputs"))
            } else if seen == 0 {
                check(&format!("ndi-{key}"), &j.name, "warn", "Sending, but nothing is receiving it: add the NDI source in OBS or vMix.", None)
            } else {
                check(&format!("ndi-{key}"), &j.name, "ok", format!("Sending, received by {seen}."), None)
            });
        }
    }
    // the service order: every item can show
    if let Some(items) = &items {
        out.extend(service_checks(&st, items));
    }
    // pictures the screens need: theme backgrounds in use, the logo, canvas pictures
    out.extend(media_checks(&st, items.as_deref().unwrap_or(&[])));
    // the library
    {
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let n = |q: &str| conn.query_row(q, [], |r| r.get::<_, i64>(0)).unwrap_or(0);
        let (songs, bibles) = (n("SELECT count(*) FROM song"), n("SELECT count(*) FROM bible_version"));
        out.push(if bibles == 0 {
            check("library", "Songs and Bibles", "warn", format!("{songs} songs, but no Bible is installed."), Some("import"))
        } else {
            check("library", "Songs and Bibles", "ok", format!("{songs} songs, {bibles} Bibles."), None)
        });
    }
    // disk space (recordings and media live here)
    let dir = st.profile_dir();
    match free_space(&dir) {
        Some(b) if b < 500 * 1024 * 1024 => out.push(check("disk", "Disk space", "bad", format!("Only {} MB free: recording will fail and the library cannot grow.", b / 1024 / 1024), None)),
        Some(b) if b < 3 * 1024 * 1024 * 1024 => out.push(check("disk", "Disk space", "warn", format!("{:.1} GB free: enough for about {} hours of recording.", b as f64 / 1e9, b / (1_500_000_000)), None)),
        Some(b) => out.push(check("disk", "Disk space", "ok", format!("{:.0} GB free.", b as f64 / 1e9), None)),
        None => {}
    }
    // backups
    out.push(match newest_file_age(&st.backups()) {
        Some(a) if a < Duration::from_secs(8 * 86400) => check("backup", "Backup", "ok", format!("Last backup {} day(s) ago.", a.as_secs() / 86400), None),
        Some(a) => check("backup", "Backup", "warn", format!("Last backup {} days ago: make one now.", a.as_secs() / 86400), Some("backups")),
        None => check("backup", "Backup", "warn", "No backup yet: make one now.", Some("backups")),
    });
    // scripture recognition, if it is used
    let setting = |k: &str| st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT value FROM setting WHERE key = ?1", [k], |r| r.get::<_, String>(0)).ok().unwrap_or_default();
    let engine = setting("speech_engine");
    if !engine.is_empty() {
        let sd = crate::speech::speech_dir(&st);
        let (ok, why) = match engine.as_str() {
            // as listening does: the chosen model, else small.en or base.en if downloaded
            "whisper" => {
                let m = setting("speech_whisper_model");
                let found = [m.as_str(), "small.en", "base.en"].iter().filter(|x| !x.is_empty()).any(|x| crate::speech::whisper_path(&sd, x).exists());
                (found, "no Whisper model is downloaded".to_string())
            }
            "vosk" => (crate::speech::vosk_ready(&sd), "the Vosk model is not downloaded".to_string()),
            "deepgram" => (crate::secrets::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), "deepgram_key").is_some(), "no Deepgram key is saved".to_string()),
            _ => (true, String::new()),
        };
        out.push(if ok {
            check("speech", "Scripture recognition", "ok", format!("Ready ({engine})."), None)
        } else {
            check("speech", "Scripture recognition", "warn", format!("Not ready: {why}."), Some("speech"))
        });
    }
    // recording and streaming
    let ffmpeg = crate::stream::ffmpeg_path(&app).exists();
    out.push(if ffmpeg {
        check("record", "Recording and streaming", "ok", "FFmpeg is installed.", None)
    } else {
        check("record", "Recording and streaming", "warn", "FFmpeg is not installed yet (needed only to record or go live online; the Record panel installs it).", None)
    });
    // the phone remote
    if let Some(r) = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref() {
        out.push(check("remote", "Phone remote", "ok", format!("On at http://{}.", r.addr), None));
    }
    out
}

/// Each item of the service order as it would go live: a song deleted from the library, a
/// reference no Bible has, a picture whose file is gone, a song with no words.
pub fn service_checks(st: &AppState, items: &[crate::ProgramItem]) -> Vec<Check> {
    use crate::ProgramItem as P;
    let shown: Vec<(usize, &P)> = items.iter().enumerate().filter(|(_, it)| !matches!(it, P::Header { .. })).collect();
    if shown.is_empty() {
        return vec![check("service", "Service order", "warn", "The service order is empty.", Some("service"))];
    }
    let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let media_dir = st.profile_dir().join("media");
    let mut out = vec![];
    for (n, (i, it)) in shown.iter().enumerate() {
        let title = match it {
            P::Song { title, .. } | P::Media { title, .. } | P::Announcement { title, .. } | P::Web { title, .. } | P::Header { title } => title.clone(),
            P::Scripture { reference, versions, .. } => format!("{reference} ({})", versions.join(", ")),
        };
        // numbered as in the service order: headings have no number
        let label = format!("{}. {title}", n + 1);
        let problem: Option<String> = match it {
            P::Web { url, .. } => (!url.starts_with("http")).then(|| "The web address does not start with http.".into()),
            P::Media { media_id, .. } => match wp_core::media::get(&conn, &media_dir, *media_id) {
                Err(_) => Some("This picture or video was deleted from Media.".into()),
                Ok(m) if m.missing => Some(format!("The file is missing ({}): relink it in Media.", m.path)),
                Ok(_) => None,
            },
            _ => match crate::build_slides(&conn, it, &live) {
                Err(e) => Some(match it {
                    P::Song { .. } => format!("This song cannot be shown: {e}"),
                    P::Scripture { .. } => format!("This reading cannot be shown: {e}"),
                    _ => format!("Cannot be shown: {e}"),
                }),
                Ok((slides, _)) if slides.is_empty() || slides.iter().all(|s| s.primary.iter().chain(&s.second).all(|l| l.trim().is_empty())) && matches!(it, P::Song { .. } | P::Scripture { .. }) => {
                    Some("It has no words to show.".into())
                }
                Ok(_) => None,
            },
        };
        let theme_gone = match it {
            P::Song { theme_id: Some(t), .. } | P::Scripture { theme_id: Some(t), .. } => conn.query_row("SELECT 1 FROM theme WHERE id = ?1", [t], |_| Ok(())).is_err(),
            _ => false,
        };
        if let Some(p) = problem {
            out.push(check(&format!("item-{i}"), &label, "bad", p, Some(&format!("item:{i}"))));
        } else if theme_gone {
            out.push(check(&format!("item-{i}"), &label, "warn", "Its own theme was deleted: it will use the service's theme.", Some(&format!("item:{i}"))));
        }
    }
    if out.is_empty() {
        out.push(check("service", "Service order", "ok", format!("All {} items can go live.", shown.len()), None));
    }
    out
}

/// One file or web page the service needs, for the interface to really open: the same engine
/// draws it on the screens, so what opens there will show.
#[derive(Serialize, Debug, PartialEq)]
pub struct ToOpen {
    /// the check it belongs to: "item-3", "theme-12", "logo"
    pub id: String,
    pub label: String,
    /// image | video | audio | web
    pub kind: String,
    /// in the media folder, or the web address
    pub path: String,
    pub fix: Option<String>,
}

/// Every picture, video, sound and web page of the service order, of the themes in use and of
/// the logo, each once. What is missing altogether is said by `system_check` already, except
/// the pictures inside presentations and announcements: they are found here, by not opening.
#[tauri::command(async)]
pub fn things_to_open(st: State<'_, AppState>, items: Vec<crate::ProgramItem>) -> Vec<ToOpen> {
    to_open(&st, &items)
}

fn kind_of(path: &str) -> &'static str {
    match Path::new(path).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "mp4" | "mov" | "m4v" | "webm" | "mkv" | "avi" | "wmv" | "mpg" | "mpeg" => "video",
        "mp3" | "wav" | "m4a" | "aac" | "ogg" | "flac" | "wma" => "audio",
        _ => "image",
    }
}

/// Every "media:…" a drawing refers to, however deep.
fn media_in(v: &serde_json::Value, out: &mut Vec<String>) {
    match v {
        serde_json::Value::String(s) => out.extend(s.strip_prefix("media:").map(str::to_string)),
        serde_json::Value::Array(a) => a.iter().for_each(|x| media_in(x, out)),
        serde_json::Value::Object(o) => o.values().for_each(|x| media_in(x, out)),
        _ => {}
    }
}

pub fn to_open(st: &AppState, items: &[crate::ProgramItem]) -> Vec<ToOpen> {
    use crate::ProgramItem as P;
    let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let media_dir = st.profile_dir().join("media");
    let mut out: Vec<ToOpen> = vec![];
    let mut n = 0;
    for (i, it) in items.iter().enumerate() {
        n += usize::from(!matches!(it, P::Header { .. }));
        let (id, fix) = (format!("item-{i}"), Some(format!("item:{i}")));
        let add = |title: &str, kind: &str, path: String| ToOpen { id: id.clone(), label: format!("{n}. {title}"), kind: kind.into(), path, fix: fix.clone() };
        match it {
            P::Header { .. } | P::Song { .. } | P::Scripture { .. } => {}
            P::Web { url, title } if url.starts_with("http") => out.push(add(title, "web", url.clone())),
            P::Web { .. } => {}
            P::Media { media_id, title } => {
                if let Ok(m) = wp_core::media::get(&conn, &media_dir, *media_id) {
                    if !m.missing {
                        out.push(add(title, &m.kind, m.path));
                    }
                }
            }
            P::Announcement { title, .. } => {
                let Ok((slides, _)) = crate::build_slides(&conn, it, &live) else { continue };
                for s in &slides {
                    let mut found: Vec<String> = s.image.iter().map(|p| p.strip_prefix("media:").unwrap_or(p).to_string()).collect();
                    if let Some(c) = &s.canvas {
                        media_in(c, &mut found);
                    }
                    out.extend(found.into_iter().map(|p| add(title, kind_of(&p), p)));
                }
            }
        }
    }
    for (id, name, srcs) in themes_in_use(&conn, items) {
        for p in srcs.iter().filter_map(|s| s.strip_prefix("media:")).filter(|p| media_dir.join(p).exists()) {
            out.push(ToOpen { id: format!("theme-{id}"), label: format!("Theme “{name}”"), kind: kind_of(p).into(), path: p.into(), fix: Some("themes".into()) });
        }
    }
    if let Some(m) = logo_id(&conn).and_then(|id| wp_core::media::get(&conn, &media_dir, id).ok()).filter(|m| !m.missing) {
        out.push(ToOpen { id: "logo".into(), label: "Logo".into(), kind: m.kind, path: m.path, fix: Some("logo".into()) });
    }
    // the same picture in one item twice is opened once
    let mut seen = std::collections::HashSet::new();
    out.retain(|t| seen.insert((t.id.clone(), t.path.clone())));
    out
}

/// Whether a web page answers. None: it does. A site that refuses a plain visitor but is there
/// (sign in first, no robots) is not a fault: the page may well open in its window.
#[tauri::command(async)]
pub fn web_answers(url: String) -> Option<String> {
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(12))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0")
        .build();
    match agent.get(&url).call() {
        Ok(_) => None,
        Err(ureq::Error::Status(404 | 410, _)) => Some("The website says there is no such page. Check the address.".into()),
        Err(ureq::Error::Status(c, _)) if c >= 500 => Some(format!("The website has a fault of its own at the moment ({c}).")),
        Err(ureq::Error::Status(..)) => None,
        Err(ureq::Error::Transport(_)) => Some("The page did not answer. Check the internet connection and the address.".into()),
    }
}

fn logo_id(conn: &rusqlite::Connection) -> Option<i64> {
    conn.query_row("SELECT value FROM setting WHERE key = 'logo_media_id'", [], |r| r.get::<_, String>(0)).ok().and_then(|v| v.parse().ok())
}

/// The themes this service uses (number, name) and the files each one draws.
fn themes_in_use(conn: &rusqlite::Connection, items: &[crate::ProgramItem]) -> Vec<(i64, String, Vec<String>)> {
    let mut out = vec![];
    // the themes in use: the defaults, each screen's, each item's own
    let mut ids: Vec<i64> = ["song", "scripture", "lower_third"].iter().filter_map(|k| wp_core::themes::default_id(conn, k)).collect();
    let screens = wp_core::options::outputs(conn).unwrap_or_default();
    ids.extend(screens.iter().flat_map(|c| [c.theme_id, c.song_theme_id, c.scripture_theme_id]).flatten());
    for it in items {
        if let crate::ProgramItem::Song { theme_id: Some(t), .. } | crate::ProgramItem::Scripture { theme_id: Some(t), .. } = it {
            ids.push(*t);
        }
    }
    ids.sort_unstable();
    ids.dedup();
    let more: Vec<i64> = ids.iter().filter_map(|id| wp_core::themes::companion(conn, *id)).collect();
    ids.extend(more);
    ids.sort_unstable();
    ids.dedup();
    for id in ids {
        let Ok((name, json)) = conn.query_row("SELECT name, json FROM theme WHERE id = ?1", [id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))) else { continue };
        let Ok(t) = serde_json::from_str::<serde_json::Value>(&json) else { continue };
        let mut srcs: Vec<String> = vec![];
        for k in ["image", "video", "media"] {
            if let Some(s) = t["background"][k].as_str() {
                srcs.push(s.to_string());
            }
        }
        for l in t["layers"].as_array().into_iter().flatten() {
            if let Some(s) = l["src"].as_str() {
                srcs.push(s.to_string());
            }
        }
        out.push((id, name, srcs));
    }
    out
}

/// Pictures and videos the screens will need: the backgrounds of the themes in use, the
/// logo, and the pictures in screen canvases.
pub fn media_checks(st: &AppState, items: &[crate::ProgramItem]) -> Vec<Check> {
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let media_dir = st.profile_dir().join("media");
    let exists = |src: &str| src.strip_prefix("media:").map_or(true, |rel| media_dir.join(rel).exists());
    let mut out = vec![];
    let screens = wp_core::options::outputs(&conn).unwrap_or_default();
    for (id, name, srcs) in themes_in_use(&conn, items) {
        if let Some(gone) = srcs.iter().find(|s| !exists(s)) {
            out.push(check(&format!("theme-{id}"), &format!("Theme “{name}”"), "warn", format!("A picture it uses is missing ({}): it shows without it.", gone.trim_start_matches("media:")), Some("themes")));
        }
    }
    // the logo
    if let Some(id) = logo_id(&conn) {
        match wp_core::media::get(&conn, &media_dir, id) {
            Ok(m) if !m.missing => {}
            _ => out.push(check("logo", "Logo", "warn", "The logo's file is missing: Logo will show black. Choose it again in Settings → Logo.", Some("logo"))),
        }
    }
    // screen canvases
    for c in screens.iter().filter(|c| c.look == "canvas") {
        for v in c.canvas.iter().flat_map(|cv| cv.views.iter()) {
            if let wp_core::canvas::Content::Media { media_id, .. } = &v.content {
                let ok = *media_id > 0 && wp_core::media::get(&conn, &media_dir, *media_id).map(|m| !m.missing).unwrap_or(false);
                if !ok {
                    out.push(check(&format!("canvas-{}-{}", c.role, v.id), &format!("{}: view “{}”", c.name, v.name), "warn", "Its picture or video is missing or not chosen.", Some(&format!("canvas:{}", c.role))));
                }
            }
        }
    }
    // squeeze backs: a missing picture, an empty QR code, the layout's example words
    for s in wp_core::squeeze::list(&conn).unwrap_or_default() {
        let fix = format!("squeeze:{}", s.id.unwrap_or_default());
        let mut say = |view: &str, what: &str| out.push(check(&format!("squeeze-{}-{view}", s.id.unwrap_or_default()), &format!("Squeeze back “{}”", s.name), "warn", format!("“{view}” {what}."), Some(&fix)));
        for (view, what) in wp_core::squeeze::unfinished(&s) {
            say(&view, what);
        }
        for v in &s.canvas.views {
            if let wp_core::canvas::Content::Media { media_id, .. } = &v.content {
                if *media_id <= 0 {
                    say(&v.name, "has no picture or video chosen");
                } else if wp_core::media::get(&conn, &media_dir, *media_id).map_or(true, |m| m.missing) {
                    say(&v.name, "uses a picture or video whose file is missing");
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn free_space_is_measured() {
        let free = super::free_space(&std::env::temp_dir()).expect("free space");
        assert!(free > 0);
    }
}

#[cfg(test)]
mod opening_tests {
    use super::*;

    #[test]
    fn every_file_a_designed_slide_draws_is_found() {
        let v = serde_json::json!({ "objects": [{ "src": "media:images/a.png" }, { "fill": { "video": "media:videos/b.MP4" } }, { "text": "about media: nothing" }] });
        let mut got = vec![];
        media_in(&v, &mut got);
        got.sort();
        assert_eq!(got, ["images/a.png", "videos/b.MP4"]);
        assert_eq!((kind_of("videos/b.MP4"), kind_of("x/s.mp3"), kind_of("images/a.png"), kind_of("none")), ("video", "audio", "image", "image"));
    }

    #[test]
    fn a_web_page_that_refuses_is_there_and_one_that_is_gone_is_not() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let at = format!("http://{}", l.local_addr().unwrap());
        let t = std::thread::spawn(move || {
            use std::io::{Read, Write};
            for code in ["200 OK", "403 Forbidden", "404 Not Found", "502 Bad Gateway"] {
                let (mut s, _) = l.accept().unwrap();
                let _ = s.read(&mut [0u8; 2048]);
                let _ = s.write_all(format!("HTTP/1.1 {code}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes());
            }
        });
        assert_eq!(web_answers(at.clone()), None);
        assert_eq!(web_answers(at.clone()), None);
        assert!(web_answers(at.clone()).unwrap().contains("no such page"));
        assert!(web_answers(at.clone()).unwrap().contains("fault of its own"));
        t.join().unwrap();
        assert!(web_answers(at).unwrap().contains("did not answer"));
    }
}
