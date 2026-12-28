//! The LAN remote's link to the desktop app. Phones get the same live state as the
//! output windows, and their commands go through the same functions as the desk's
//! buttons, so held output, latching and every other rule applies unchanged.

use crate::{err, AppState, ProgramItem, Res};
use serde::Serialize;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use wp_core::live::Mode;
use wp_remote::{Command, Host, Peek, Remote};

pub struct Running {
    pub remote: Arc<Remote>,
    stop: tokio::sync::oneshot::Sender<()>,
    pub addr: SocketAddr,
    /// Listening on every network (its address never needs to follow the computer's).
    everywhere: bool,
}

pub(crate) struct Desk(pub(crate) AppHandle);

impl Desk {
    fn service_items(&self) -> (Option<String>, Vec<wp_core::schedule::Item>) {
        let st = self.0.state::<AppState>();
        let Some(id) = *st.schedule_id.lock().unwrap_or_else(std::sync::PoisonError::into_inner) else { return (None, vec![]) };
        let loaded = wp_core::schedule::load(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), id);
        match loaded {
            Ok(s) => (Some(s.name), s.items),
            Err(_) => (None, vec![]),
        }
    }
}

fn title_of(i: &wp_core::schedule::Item) -> String {
    use wp_core::schedule::Item::*;
    match i {
        Song { title, .. } | Media { title, .. } | Announcement { title, .. } | Header { title } | Web { title, .. } => title.clone(),
        Scripture { reference, versions, .. } => format!("{reference} · {}", versions.join(" + ")),
    }
}

/// Schedule items and live items share their JSON shape.
/// A library song's title, or why it cannot be used.
fn song_title(st: &AppState, id: i64) -> Result<String, String> {
    st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT title FROM song WHERE id = ?1", [id], |r| r.get::<_, String>(0)).map_err(|_| "That song is no longer in the library.".to_string())
}

fn to_program(i: &wp_core::schedule::Item) -> Option<ProgramItem> {
    serde_json::to_value(i).ok().and_then(|v| serde_json::from_value(v).ok())
}

/// Same kind and same id, reference or address (looks and edits aside). Songs kept in a service
/// only all have the id 0: their titles tell them apart.
fn same_item(a: &serde_json::Value, b: &serde_json::Value) -> bool {
    let own = |v: &serde_json::Value| v.get("song_id").and_then(|n| n.as_i64()) == Some(0);
    let keys: &[&str] = if own(a) || own(b) { &["kind", "title"] } else { &["kind", "song_id", "reference", "media_id", "presentation_id", "url"] };
    keys.iter().all(|k| a.get(k) == b.get(k))
}

impl Host for Desk {
    fn snapshot(&self) -> serde_json::Value {
        let st = self.0.state::<AppState>();
        let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
        let item = st.item.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
        let slides = st.slides.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
        let caption = st.caption.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
        let (service, items) = self.service_items();
        let live_json = item.as_ref().and_then(|i| serde_json::to_value(i).ok());
        let live_index = live_json.as_ref().and_then(|lj| {
            items.iter().position(|it| same_item(&serde_json::to_value(it).unwrap_or_default(), lj))
        });
        let title = item.as_ref().map(|i| match i {
            ProgramItem::Scripture { .. } => caption.clone().unwrap_or_default(),
            ProgramItem::Song { title, .. } | ProgramItem::Media { title, .. } | ProgramItem::Announcement { title, .. } | ProgramItem::Header { title } | ProgramItem::Web { title, .. } => title.clone(),
        });
        serde_json::json!({
            "server_now_ms": wp_core::cues::now_ms(),
            "connected": true,
            "service": service,
            "item": item.as_ref().map(|i| serde_json::json!({ "kind": serde_json::to_value(i).ok().and_then(|v| v.get("kind").cloned()), "title": title })),
            "mode": live.mode,
            "slide_idx": live.slide_idx,
            "slides": slides.iter().map(|s| serde_json::json!({ "label": s.label, "primary": s.primary, "second": s.second, "chords": s.chords })).collect::<Vec<_>>(),
            "song_key": match &item { Some(ProgramItem::Song { song_id, .. }) => st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT song_key FROM song WHERE id = ?1", [song_id], |r| r.get::<_, Option<String>>(0)).ok().flatten(), _ => None },
            "transpose": live.transpose,
            "timer": live.timer,
            "squeeze": live.squeeze.as_ref().map(|q| q.id),
            "squeezes": wp_core::squeeze::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).unwrap_or_default().iter().map(|q| serde_json::json!({ "id": q.id, "name": q.name })).collect::<Vec<_>>(),
            "title": live.title.as_ref().map(|t| serde_json::json!({ "id": t.id, "row": t.row })),
            "titles": wp_core::titles::list(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).unwrap_or_default().iter()
                .map(|t| serde_json::json!({ "id": t.id, "name": t.name, "fields": t.fields, "numbers": t.numbers, "pictures": t.pictures, "rows": t.rows.iter().take(200).collect::<Vec<_>>() })).collect::<Vec<_>>(),
            "camera": live.camera.as_ref().map(|c| c.source.clone().unwrap_or_else(|| "other".into())),
            "cameras": wp_core::cameras::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map(|s| {
                s.cameras.iter().map(|c| (format!("camera:{}", c.id), c.name.clone())).chain(s.layouts.iter().map(|l| (format!("layout:{}", l.id), l.name.clone())))
                    .map(|(source, name)| serde_json::json!({ "source": source, "name": name })).collect::<Vec<_>>()
            }).unwrap_or_default(),
            "replaying": live.camera.as_ref().is_some_and(|c| c.clip.is_some()),
            "replay": wp_core::cameras::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).ok().filter(|s| s.cameras.iter().any(|c| s.replay.contains(&c.id))).map(|s| s.replay_secs),
            "bibles": wp_core::library::versions(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).unwrap_or_default().iter().map(|v| serde_json::json!({ "code": v.code, "name": v.name })).collect::<Vec<_>>(),
            "alert": live.alert,
            "stage_message": live.stage_message,
            "repeat": live.repeat,
            "lining_out": live.lining_out,
            "schedule": items.iter().map(|i| serde_json::json!({ "title": title_of(i), "kind": serde_json::to_value(i).ok().and_then(|v| v.get("kind").cloned()) })).collect::<Vec<_>>(),
            "live_index": live_index,
            // the desk's colours: the phones follow them
            "ui_theme": self.look(),
        })
    }

    fn songs(&self, query: &str) -> serde_json::Value {
        let st = self.0.state::<AppState>();
        let hits = wp_core::library::search_songs(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), query, 30).unwrap_or_default();
        serde_json::to_value(hits).unwrap_or_else(|_| serde_json::json!([]))
    }

    fn peek(&self, what: &Peek) -> Result<serde_json::Value, String> {
        let st = self.0.state::<AppState>();
        let item = match what {
            Peek::Song(id) => ProgramItem::Song { song_id: *id, title: song_title(&st, *id)?, theme_id: None, lyrics: None, langs: None },
            Peek::Item(n) => {
                let (_, items) = self.service_items();
                items.get(*n).and_then(to_program).ok_or("That item is no longer in the service order.")?
            }
            Peek::Scripture { reference, version } => ProgramItem::Scripture { reference: reference.clone(), versions: vec![version.clone()], theme_id: None },
        };
        let live = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
        let (slides, caption) = crate::build_slides(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), &item, &live)?;
        let title = match &item {
            ProgramItem::Song { title, .. } => Some(title.clone()),
            _ => caption,
        };
        Ok(serde_json::json!({ "title": title, "slides": slides.iter().map(|s| serde_json::json!({ "label": s.label, "primary": s.primary, "second": s.second })).collect::<Vec<_>>() }))
    }

    fn look(&self) -> String {
        let st = self.0.state::<AppState>();
        let v = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT value FROM setting WHERE key = 'ui_theme'", [], |r| r.get::<_, String>(0)).ok();
        if v.as_deref() == Some("light") { "light".into() } else { "dark".into() }
    }

    fn note(&self, device: &str, text: &str) -> Result<(), String> {
        let st = self.0.state::<AppState>();
        let n = crate::add_pulpit_note(&st, device, text)?;
        let _ = self.0.emit("pulpit-note", n);
        Ok(())
    }

    fn command(&self, cmd: &Command) -> Result<(), String> {
        let app = self.0.clone();
        let st = || app.state::<AppState>();
        match cmd {
            Command::Next => crate::show_slide(app.clone(), st(), None, Some(1)).map(drop),
            Command::Previous => crate::show_slide(app.clone(), st(), None, Some(-1)).map(drop),
            Command::Show { index } => crate::show_slide(app.clone(), st(), Some(*index), None).map(drop),
            // switches: pressed again, the words come back
            Command::Blank | Command::Logo | Command::Clear => {
                let want = match cmd {
                    Command::Blank => Mode::Blank,
                    Command::Logo => Mode::Logo,
                    _ => Mode::Clear,
                };
                let now = st().live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).mode;
                crate::set_mode(app.clone(), st(), if now == want { Mode::Live } else { want }).map(drop)
            }
            Command::Resume => crate::set_mode(app.clone(), st(), Mode::Live).map(drop),
            // what the service window holds (Preview, the schedule's place): it does these
            Command::GoLivePreview | Command::NextItem | Command::PreviousItem => {
                use tauri::Emitter;
                let name = match cmd {
                    Command::GoLivePreview => "go-live",
                    Command::NextItem => "next-item",
                    _ => "previous-item",
                };
                app.emit_to("main", "control-action", name).map_err(|e| e.to_string())
            }
            // macros run in the service window (they step through its schedule too)
            Command::Macro { id } => {
                use tauri::Emitter;
                app.emit_to("main", "control-action", format!("macro:{id}")).map_err(|e| e.to_string())
            }
            // the same button again takes it back
            Command::Squeeze { id } => {
                let on = st().live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).squeeze.as_ref().map(|q| q.id);
                crate::set_squeeze(app.clone(), st(), id.filter(|n| on != Some(*n))).map(drop)
            }
            Command::Title { id: None, .. } => crate::set_title(app.clone(), st(), None, None).map(drop),
            Command::Title { id: Some(id), row } => crate::title_row(app.clone(), st(), *id, *row).map(drop),
            Command::Score { id, row, field, by, to } => crate::title_score(app.clone(), st(), *id, *row, *field, *by, *to).map(drop),
            Command::Camera { source, how } => crate::camera_take(app.clone(), st(), source.clone(), how.clone()).map(drop),
            Command::CameraAt { kind, place } => {
                let s = wp_core::cameras::get(&st().db.lock().unwrap_or_else(std::sync::PoisonError::into_inner)).map_err(|e| e.to_string())?;
                let source = wp_core::cameras::at(&s, kind, *place).ok_or("There is no camera or layout with that number.")?;
                crate::camera_take(app.clone(), st(), Some(source), None).map(drop)
            }
            Command::ClearAll => crate::clear_all(app.clone(), st()).map(drop),
            Command::MediaToggle => {
                let off = st().live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).media_off;
                crate::set_media_off(app.clone(), st(), !off).map(drop)
            }
            Command::PropsClear => crate::set_props(app.clone(), st(), vec![]).map(drop),
            // clear one layer, a clear group or a look: the service window carries them out
            Command::ClearLayer { layer } => {
                use tauri::Emitter;
                app.emit_to("main", "control-action", format!("clear:{layer}")).map_err(|e| e.to_string())
            }
            Command::ClearGroup { id } => {
                use tauri::Emitter;
                app.emit_to("main", "control-action", format!("cleargroup:{id}")).map_err(|e| e.to_string())
            }
            Command::Look { id } => {
                use tauri::Emitter;
                app.emit_to("main", "control-action", format!("look:{id}")).map_err(|e| e.to_string())
            }
            // a song from the phone's search
            Command::GoLiveSong { song_id, slide } => {
                let title = song_title(&st(), *song_id)?;
                crate::go_live(app.clone(), st(), ProgramItem::Song { song_id: *song_id, title, theme_id: None, lyrics: None, langs: None }, *slide).map(drop)
            }
            Command::PreviewSong { song_id } | Command::AddSong { song_id } => {
                use tauri::Emitter;
                let title = song_title(&st(), *song_id)?;
                let what = if matches!(cmd, Command::PreviewSong { .. }) { "preview-song" } else { "add-song" };
                app.emit_to("main", "control-action", format!("{what}:{song_id}:{title}")).map_err(|e| e.to_string())
            }
            Command::GoLiveItem { index, slide } => {
                let (_, items) = self.service_items();
                let it = items.get(*index).ok_or("That item is no longer in the service order.")?;
                let p = to_program(it).ok_or("That item cannot be sent live.")?;
                crate::go_live(app.clone(), st(), p, *slide).map(drop)
            }
            Command::Scripture { reference, version, slide } => crate::go_live(app.clone(), st(), ProgramItem::Scripture { reference: reference.clone(), versions: vec![version.clone()], theme_id: None }, *slide).map(drop),
            // recorded in the service window: it does this
            Command::Replay => app.emit_to("main", "control-action", "replay").map_err(|e| e.to_string()),
            Command::StageMessage { text } => crate::set_stage_message(app.clone(), st(), text.clone().filter(|t| !t.trim().is_empty())).map(drop),
            Command::Alert { text } => crate::alert_show(app.clone(), st(), text.trim().to_string(), vec![], wp_core::cues::AlertStyle::Band, "bottom".into(), Some(30), true, true, false).map(drop),
            Command::Timer { length: None } => crate::timer_control(app.clone(), st(), "stop".into(), None, None, None).map(drop),
            Command::Timer { length: Some(t) } => {
                let mins = t.trim().parse::<u32>().ok();
                let t = mins.map_or(t.clone(), |m| format!("{m}:00"));
                crate::timer_start(app.clone(), st(), String::new(), "countdown".into(), t, wp_core::cues::TimerShow::Off, true).map(drop)
            }
        }
    }
}

/// The computer's address on the church network (no traffic is sent).
fn lan_ip() -> Option<IpAddr> {
    let s = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:80").ok()?;
    s.local_addr().ok().map(|a| a.ip()).filter(|ip| !ip.is_loopback() && !ip.is_unspecified())
}

#[derive(Serialize)]
pub struct RemoteStatus {
    running: bool,
    /// Addresses phones can use, e.g. http://192.168.1.10:7300/
    url: Option<String>,
    stage_url: Option<String>,
    /// Another computer's browser, for a second person.
    desk_url: Option<String>,
    pin: Option<String>,
    qr_svg: Option<String>,
    lan_ip: Option<String>,
    sessions: Vec<wp_remote::SessionInfo>,
    log: Vec<wp_remote::LogLine>,
    /// Lyrics on the congregation's phones (read-only, no PIN).
    follow: bool,
    follow_url: Option<String>,
    follow_qr_svg: Option<String>,
    /// Left on, but not running yet: why (it keeps trying by itself).
    waiting: Option<String>,
}

#[tauri::command(async)]
pub fn remote_status(st: tauri::State<'_, AppState>) -> RemoteStatus {
    let r = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let ip = lan_ip();
    match r.as_ref() {
        None => RemoteStatus { running: false, url: None, stage_url: None, desk_url: None, pin: None, qr_svg: None, lan_ip: ip.map(|i| i.to_string()), sessions: vec![], log: vec![], follow: false, follow_url: None, follow_qr_svg: None, waiting: WAITING.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone() },
        Some(x) => {
            let host = if x.addr.ip().is_unspecified() { ip.unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST)) } else { x.addr.ip() };
            let url = format!("http://{host}:{}/", x.addr.port());
            let follow_url = format!("{url}follow");
            RemoteStatus {
                running: true,
                stage_url: Some(format!("{url}stage")),
                desk_url: Some(format!("{url}desk")),
                pin: Some(x.remote.pin()),
                qr_svg: Some(wp_remote::qr_svg(&url)),
                url: Some(url),
                lan_ip: ip.map(|i| i.to_string()),
                sessions: x.remote.sessions(),
                log: x.remote.log().into_iter().rev().take(30).collect(),
                follow: x.remote.follow_on(),
                follow_qr_svg: Some(wp_remote::qr_svg(&follow_url)),
                follow_url: Some(follow_url),
                waiting: None,
            }
        }
    }
}

/// Why a remote that was left on is not running (shown in Settings).
static WAITING: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

/// Starts the remote on this computer's network address (or every address), and remembers
/// it: from now on it starts with the app.
#[tauri::command]
pub async fn remote_start(app: AppHandle, everywhere: bool, port: u16) -> Res<()> {
    start(&app, everywhere, port).await?;
    let st = app.state::<AppState>();
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    remember(&conn, everywhere, port);
    Ok(())
}

async fn start(app: &AppHandle, everywhere: bool, port: u16) -> Res<()> {
    let st = app.state::<AppState>();
    if st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some() {
        return Ok(());
    }
    let ip = if everywhere { IpAddr::V4(Ipv4Addr::UNSPECIFIED) } else { lan_ip().ok_or(NO_NETWORK)? };
    let remote = Remote::new(Arc::new(Desk(app.clone())));
    let (tx, rx) = tokio::sync::oneshot::channel();
    let addr = remote
        .clone()
        .serve(SocketAddr::new(ip, port), rx)
        .await
        .map_err(|e| format!("The remote could not start on port {port} ({e}). Try another port."))?;
    // follow along on phones, if it was switched on
    let on = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT value FROM setting WHERE key = 'follow_enabled'", [], |r| r.get::<_, String>(0)).map(|v| v == "1").unwrap_or(false);
    remote.set_follow(on);
    let key = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT value FROM setting WHERE key = 'control_key'", [], |r| r.get::<_, String>(0)).ok();
    remote.set_control_key(key);
    let pp = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT value FROM setting WHERE key = 'pp_api'", [], |r| r.get::<_, String>(0)).map(|v| v == "1").unwrap_or(false);
    remote.set_pp_api(pp);
    // the same PIN as last time, so the band's phones join with the number they know
    {
        let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        match crate::secrets::get(&conn, "remote_pin") {
            Some(p) => remote.set_pin(&p),
            None => {
                let _ = crate::secrets::set(&conn, "remote_pin", &remote.pin());
            }
        }
    }
    // phones that had joined before the app closed are still joined
    let phones = crate::secrets::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), PHONES);
    if let Some(list) = phones.and_then(|v| serde_json::from_str(&v).ok()) {
        remote.restore_sessions(list);
    }
    let mut slot = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if slot.is_none() {
        *slot = Some(Running { remote, stop: tx, addr, everywhere });
    }
    *WAITING.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    Ok(())
}

/// Makes a new control key for button boxes (Stream Deck through Companion), or switches
/// button-box control off. Returns the key.
#[tauri::command]
pub fn remote_control_key(st: tauri::State<'_, AppState>, on: bool) -> Res<Option<String>> {
    let key = on.then(wp_remote::random_key);
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    match &key {
        Some(k) => conn.execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('control_key', ?1)", [k]).map_err(err)?,
        None => conn.execute("DELETE FROM setting WHERE key = 'control_key'", []).map_err(err)?,
    };
    drop(conn);
    if let Some(x) = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref() {
        x.remote.set_control_key(key.clone());
    }
    Ok(key)
}

/// ProPresenter-compatible control (/v1/…) for button boxes set up for ProPresenter
/// (remembered). It has no key, so only devices on this network are answered.
#[tauri::command]
pub fn remote_pp_api(st: tauri::State<'_, AppState>, on: bool) -> Res<()> {
    st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('pp_api', ?1)", [if on { "1" } else { "0" }]).map_err(err)?;
    if let Some(x) = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref() {
        x.remote.set_pp_api(on);
    }
    Ok(())
}

#[tauri::command]
pub fn remote_control_key_get(st: tauri::State<'_, AppState>) -> Option<String> {
    st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).query_row("SELECT value FROM setting WHERE key = 'control_key'", [], |r| r.get::<_, String>(0)).ok()
}

/// Opens or closes lyrics on the congregation's phones (remembered).
#[tauri::command]
pub fn remote_follow(st: tauri::State<'_, AppState>, on: bool) -> Res<()> {
    st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('follow_enabled', ?1)", [if on { "1" } else { "0" }]).map_err(err)?;
    if let Some(x) = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref() {
        x.remote.set_follow(on);
    }
    Ok(())
}

#[tauri::command(async)]
pub fn remote_stop(st: tauri::State<'_, AppState>) {
    // switched off by hand: it stays off next time
    let _ = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner).execute("DELETE FROM setting WHERE key = 'remote_autostart'", []);
    *WAITING.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    if let Some(r) = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take() {
        let mut kept = PHONES_KEPT.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        r.remote.revoke_all();
        kept.clear();
        let _ = crate::secrets::set(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), PHONES, "");
        let _ = r.stop.send(());
    }
}

#[tauri::command(async)]
pub fn remote_new_pin(st: tauri::State<'_, AppState>) -> Res<String> {
    let pin = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().map(|r| r.remote.new_pin()).ok_or_else(|| err("The remote is off."))?;
    let _ = crate::secrets::set(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), "remote_pin", &pin);
    Ok(pin)
}

/// The joined phones, sealed like the other secrets (their sign-ins are in it).
const PHONES: &str = "remote_phones";

/// The list as last written; held while it is written, or emptied by stopping the remote.
static PHONES_KEPT: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());

/// Keeps the joined phones for the next start, when the list has changed.
pub fn save_phones(st: &AppState) {
    let Some(remote) = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().map(|r| r.remote.clone()) else { return };
    let mut last = PHONES_KEPT.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let list = remote.saved_sessions();
    let now = if list.is_empty() { String::new() } else { serde_json::to_string(&list).unwrap_or_default() };
    if *last != now && crate::secrets::set(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), PHONES, &now).is_ok() {
        *last = now;
    }
}

const NO_NETWORK: &str = "This computer is not on a network. Connect to the church Wi-Fi first.";

/// The remote is on: it starts with the app until it is stopped by hand.
fn remember(conn: &rusqlite::Connection, everywhere: bool, port: u16) {
    let _ = conn.execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('remote_autostart', ?1)", [format!("{}:{port}", if everywhere { "all" } else { "lan" })]);
}

/// Was the remote left on? (every network?, port)
fn wanted(conn: &rusqlite::Connection) -> Option<(bool, u16)> {
    let v: String = conn.query_row("SELECT value FROM setting WHERE key = 'remote_autostart'", [], |r| r.get(0)).ok()?;
    let (scope, port) = v.split_once(':').unwrap_or(("lan", "7300"));
    Some((scope == "all", port.parse().unwrap_or(7300)))
}

/// Another profile opens: the remote stays as it is on this computer, with the same PIN.
pub fn carry_over(from: &rusqlite::Connection, to: &rusqlite::Connection) {
    match wanted(from) {
        Some((everywhere, port)) => remember(to, everywhere, port),
        None => {
            let _ = to.execute("DELETE FROM setting WHERE key = 'remote_autostart'", []);
        }
    }
    if let Some(pin) = crate::secrets::get(from, "remote_pin") {
        let _ = crate::secrets::set(to, "remote_pin", &pin);
    }
    let _ = crate::secrets::set(to, PHONES, &crate::secrets::get(from, PHONES).unwrap_or_default());
}

/// The address to move to, when the computer's own address is no longer the one the remote
/// listens on (another Wi-Fi, or the router gave out a new one). Off the network for a
/// moment: stay, the same address usually comes back.
fn moved(everywhere: bool, listening: IpAddr, now: Option<IpAddr>) -> Option<IpAddr> {
    now.filter(|ip| !everywhere && *ip != listening)
}

/// From launch to close: a remote that was left on is started, tried again until it
/// succeeds (Wi-Fi can take minutes to come up; the port can still be held by the copy of
/// the app that just closed), and follows the computer to a new address. The PIN stays the
/// same; at a new address a phone scans the code and joins again, as its browser keeps the
/// sign-in for the old address only.
pub fn keep_on(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            keep_on_once(&app).await;
            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        }
    });
}

async fn keep_on_once(app: &AppHandle) {
    let st = app.state::<AppState>();
    let want = || wanted(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner));
    let Some((everywhere, port)) = want() else { return };
    let now = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref().map(|r| (r.remote.clone(), r.everywhere, r.addr));
    match now {
        None => match start(app, everywhere, port).await {
            Ok(()) => {
                // stopped by hand while it was starting: it stays off
                if want().is_none() {
                    remote_stop(app.state());
                    return;
                }
                crate::applog::write("Remote", &format!("started with the app on port {port}"));
            }
            Err(e) => {
                let mut w = WAITING.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                if w.as_deref() != Some(e.as_str()) {
                    crate::applog::write("Remote", &format!("not started yet, trying again: {e}"));
                    *w = Some(e);
                }
            }
        },
        Some((remote, all, addr)) => {
            save_phones(&st);
            let Some(ip) = moved(all, addr.ip(), lan_ip()) else { return };
            let (tx, rx) = tokio::sync::oneshot::channel();
            let Ok(new) = remote.clone().serve(SocketAddr::new(ip, addr.port()), rx).await else { return };
            let mut slot = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            // still the same remote (not stopped meanwhile): the old address closes
            if slot.as_ref().is_some_and(|r| Arc::ptr_eq(&r.remote, &remote)) {
                if let Some(old) = slot.replace(Running { remote, stop: tx, addr: new, everywhere: all }) {
                    let _ = old.stop.send(());
                }
                crate::applog::write("Remote", &format!("this computer's address changed: now on {new}"));
            }
        }
    }
}

#[tauri::command(async)]
pub fn remote_revoke(st: tauri::State<'_, AppState>, id: String) {
    if let Some(r) = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref() {
        r.remote.revoke(&id);
    }
    save_phones(&st); // at once: a phone signed out stays out, whatever happens next
}

/// End of service: every phone and tablet must join again.
#[tauri::command(async)]
pub fn remote_end_all(st: tauri::State<'_, AppState>) {
    if let Some(r) = st.remote.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref() {
        r.remote.revoke_all();
    }
    save_phones(&st);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_remote_left_on_is_remembered_with_its_pin_in_every_profile() {
        let (a, b) = (wp_core::db::open_memory().unwrap(), wp_core::db::open_memory().unwrap());
        assert_eq!(wanted(&a), None, "off until it is started");
        remember(&a, false, 7300);
        crate::secrets::set(&a, "remote_pin", "482913").unwrap();
        carry_over(&a, &b);
        assert_eq!(wanted(&b), Some((false, 7300)));
        assert_eq!(crate::secrets::get(&b, "remote_pin").as_deref(), Some("482913"));
        // stopped, then the other profile again: off there too
        a.execute("DELETE FROM setting WHERE key = 'remote_autostart'", []).unwrap();
        carry_over(&a, &b);
        assert_eq!(wanted(&b), None);
    }

    #[test]
    fn the_remote_follows_the_computer_to_a_new_address() {
        let ip = |n| IpAddr::V4(Ipv4Addr::new(192, 168, 1, n));
        assert_eq!(moved(false, ip(10), Some(ip(10))), None, "same address");
        assert_eq!(moved(false, ip(10), Some(ip(23))), Some(ip(23)), "another Wi-Fi");
        assert_eq!(moved(false, ip(10), None), None, "Wi-Fi gone for a moment: stay");
        assert_eq!(moved(true, IpAddr::V4(Ipv4Addr::UNSPECIFIED), Some(ip(23))), None, "listening everywhere");
    }

    #[test]
    fn songs_kept_in_a_service_only_are_told_apart() {
        let song = |id: i64, t: &str| serde_json::json!({ "kind": "song", "song_id": id, "title": t });
        assert!(super::same_item(&song(0, "Way Maker"), &song(0, "Way Maker")));
        assert!(!super::same_item(&song(0, "Way Maker"), &song(0, "Jesus Reigns")));
        assert!(super::same_item(&song(4, "Old title"), &song(4, "New title")));
        let web = |u: &str| serde_json::json!({ "kind": "web", "url": u, "title": "x" });
        assert!(!super::same_item(&web("a"), &web("b")));
    }
}
