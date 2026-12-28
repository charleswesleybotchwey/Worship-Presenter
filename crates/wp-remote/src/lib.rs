//! Worship Presenter LAN remote.
//!
//! A small web server on the church network: phones and tablets join with a PIN
//! (or by scanning the QR code), as an operator (can drive the screens), a stage
//! viewer (the stage display in a browser) or read-only (sees what is live).
//! Off by default; every control action is logged; sessions can be revoked.
//!
//! The server knows nothing about songs or outputs: the desktop app implements
//! `Host`, and calls `publish` whenever the live state changes.

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::broadcast;

const REMOTE_HTML: &str = include_str!("../web/remote.html");
/// A second person's desk, in the browser of another computer.
const DESK_HTML: &str = include_str!("../web/desk.html");
const STAGE_HTML: &str = include_str!("../web/stage.html");
const FOLLOW_HTML: &str = include_str!("../web/follow.html");
/// At most this many phones following along at once.
const MAX_FOLLOWERS: usize = 400;
const ICON_180: &[u8] = include_bytes!("../web/icon-180.png");
const ICON_64: &[u8] = include_bytes!("../web/icon-64.png");

fn png(bytes: &'static [u8]) -> Response {
    ([(header::CONTENT_TYPE, "image/png"), (header::CACHE_CONTROL, "max-age=86400")], bytes).into_response()
}

/// What the phones may ask for. Every one goes through the desktop app's own
/// checks (held output, rehearsal…), exactly as if pressed at the desk.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub enum Command {
    Next,
    Previous,
    Show { index: usize },
    Blank,
    Logo,
    Clear,
    Resume,
    /// Send service-order item `index` live from its first slide.
    GoLiveItem { index: usize, #[serde(default)] slide: usize },
    /// Send what is in Preview live (Stream Deck, Companion, MIDI).
    GoLivePreview,
    /// The next / previous item of the service order.
    NextItem,
    PreviousItem,
    /// Runs a macro (Stream Deck / Companion: /api/v1/macro/N).
    Macro { id: i64 },
    /// A squeeze back on (its id; the same one again: off), or off (None).
    Squeeze { id: Option<i64> },
    /// A title on with a line of its list (from 0; the same one again: off), or off (None).
    Title { id: Option<i64>, #[serde(default)] row: usize },
    /// A score in that line up or down, or to a number.
    Score { id: i64, row: usize, field: usize, #[serde(default)] by: Option<i64>, #[serde(default)] to: Option<i64> },
    /// A camera or layout onto the screens ("camera:3", "layout:2"), or None: off.
    /// `how`: "cut", "fade" or "sweep" (else as set in the switcher).
    Camera { source: Option<String>, #[serde(default)] how: Option<String> },
    /// The same by its place in the list, from 1 (button boxes).
    CameraAt { kind: String, place: usize },
    /// Clear All, the media layer on/off, and props off (as ProPresenter).
    ClearAll,
    MediaToggle,
    PropsClear,
    /// One layer off (ProPresenter's clear buttons): slide, media, props, messages, audio.
    ClearLayer { layer: String },
    /// A clear group or a look, by name or number (from 1), carried out by the service window.
    ClearGroup { id: String },
    Look { id: String },
    /// A song from the library (the phone's song search): straight to the screens,
    /// into the desk's Preview, or onto the end of the service order.
    GoLiveSong { song_id: i64, #[serde(default)] slide: usize },
    PreviewSong { song_id: i64 },
    AddSong { song_id: i64 },
    /// A Bible passage, straight to the screens.
    Scripture { reference: String, version: String, #[serde(default)] slide: usize },
    /// The last seconds of the camera again (while one plays: back to the camera).
    Replay,
    /// A line for the stage screen (None: taken away), one on every screen for a while, and
    /// a countdown ("5:00"; None: stopped).
    StageMessage { text: Option<String> },
    Alert { text: String },
    Timer { length: Option<String> },
}

/// What a second desk looks at before it goes live.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Peek {
    Song(i64),
    /// An item of the service order, from 0.
    Item(usize),
    Scripture { reference: String, version: String },
}

pub trait Host: Send + Sync + 'static {
    /// Current state for phones: live item, slides, mode, service order, timers.
    fn snapshot(&self) -> serde_json::Value;
    fn command(&self, cmd: &Command) -> Result<(), String>;
    /// A note sent from the pulpit; it waits for the operator (never shown by itself).
    fn note(&self, device: &str, text: &str) -> Result<(), String>;
    /// Songs matching what was typed on a phone (number, title or words), best first:
    /// [{ "id", "title", "numbers", "first_line" }].
    fn songs(&self, _query: &str) -> serde_json::Value {
        serde_json::json!([])
    }
    /// An item's slides as Go live would make them: { "title", "slides": [{ "label", "primary", "second" }] }.
    fn peek(&self, _what: &Peek) -> Result<serde_json::Value, String> {
        Err("Not here.".into())
    }
    /// "dark" or "light": the desk's own colours, so the phones match it.
    fn look(&self) -> String {
        "dark".into()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Operator,
    Stage,
    Viewer,
    /// Sends sermon points to the operator.
    Preacher,
}

#[derive(Debug, Clone, Serialize)]
pub struct SessionInfo {
    pub id: String,
    pub role: Role,
    pub device: String,
    pub ip: String,
    pub joined_secs_ago: u64,
    pub idle_secs: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct LogLine {
    /// Seconds since 1970.
    pub at: u64,
    pub device: String,
    pub action: String,
    pub ok: bool,
}

struct Session {
    role: Role,
    device: String,
    ip: IpAddr,
    /// Seconds since 1970, so they still mean something after the app restarts.
    joined: u64,
    seen: u64,
    last_cmd: Option<Instant>,
}

/// A joined phone, kept while the app is closed (the token is a secret: keep it sealed).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SavedSession {
    pub token: String,
    pub role: Role,
    pub device: String,
    pub ip: IpAddr,
    pub joined: u64,
    pub seen: u64,
}

fn since(t: u64) -> u64 {
    now_secs().saturating_sub(t)
}

/// Sessions end after this long without contact (a service, with room to spare).
const IDLE_LIMIT: Duration = Duration::from_secs(6 * 3600);
/// Wrong PINs allowed per address before a pause.
const MAX_FAILURES: u32 = 5;
/// Wrong PINs from all devices together per minute before joining pauses for everyone
/// (stops guessing spread over many addresses).
const MAX_FAILURES_ALL: u32 = 20;
/// Devices joined at once.
const MAX_SESSIONS: usize = 30;
const LOCKOUT: Duration = Duration::from_secs(60);
/// At most this many commands per second from one phone.
const MIN_GAP: Duration = Duration::from_millis(150);

pub struct Remote {
    host: Arc<dyn Host>,
    pin: Mutex<String>,
    sessions: Mutex<HashMap<String, Session>>,
    failures: Mutex<HashMap<IpAddr, (u32, Instant)>>,
    failures_all: Mutex<(u32, Instant)>,
    log: Mutex<VecDeque<LogLine>>,
    tx: broadcast::Sender<String>,
    /// Lyrics on the congregation's phones (no PIN, read-only): only while switched on.
    follow: std::sync::atomic::AtomicBool,
    followers: std::sync::atomic::AtomicUsize,
    /// The key for button boxes (Bitfocus Companion, Stream Deck); None: switched off.
    control_key: Mutex<Option<String>>,
    /// ProPresenter's API (/v1/...) for button boxes set up for ProPresenter: it has no key,
    /// so it answers only devices on the church's own network, and only while switched on.
    pp_api: std::sync::atomic::AtomicBool,
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// A long random key for button boxes (36 hex characters, from the system's secure source).
pub fn random_key() -> String {
    use rand::RngCore;
    let mut b = [0u8; 18];
    rand::rngs::OsRng.fill_bytes(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn random_pin() -> String {
    use rand::Rng;
    format!("{:06}", rand::thread_rng().gen_range(0..1_000_000))
}

/// Compares without stopping at the first different character (no timing hint).
fn same_secret(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn random_token() -> String {
    use rand::RngCore;
    let mut b = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

impl Remote {
    pub fn new(host: Arc<dyn Host>) -> Arc<Remote> {
        let (tx, _) = broadcast::channel(64);
        Arc::new(Remote {
            host,
            pin: Mutex::new(random_pin()),
            sessions: Mutex::new(HashMap::new()),
            failures: Mutex::new(HashMap::new()),
            failures_all: Mutex::new((0, Instant::now())),
            log: Mutex::new(VecDeque::new()),
            tx,
            follow: std::sync::atomic::AtomicBool::new(false),
            followers: std::sync::atomic::AtomicUsize::new(0),
            control_key: Mutex::new(None),
            pp_api: std::sync::atomic::AtomicBool::new(false),
        })
    }

    pub fn pin(&self) -> String {
        self.pin.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()
    }

    /// Keeps a PIN from before (the remote restarted with the app), if it looks like one.
    pub fn set_pin(&self, pin: &str) {
        if pin.len() == self.pin().len() && pin.chars().all(|c| c.is_ascii_digit()) {
            *self.pin.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = pin.to_string();
        }
    }

    /// New PIN; phones already joined stay joined.
    pub fn new_pin(&self) -> String {
        let p = random_pin();
        *self.pin.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = p.clone();
        p
    }

    /// Tell every connected phone the state changed.
    pub fn publish(&self) {
        let _ = self.tx.send(self.host.snapshot().to_string());
    }

    pub fn sessions(&self) -> Vec<SessionInfo> {
        let mut v: Vec<SessionInfo> = self
            .sessions
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .iter()
            .map(|(id, s)| SessionInfo {
                id: id[..8].to_string(),
                role: s.role,
                device: s.device.clone(),
                ip: s.ip.to_string(),
                joined_secs_ago: since(s.joined),
                idle_secs: since(s.seen),
            })
            .collect();
        v.sort_by_key(|s| s.joined_secs_ago);
        v
    }

    /// Revokes by the short id shown in the desktop app.
    pub fn revoke(&self, short_id: &str) {
        self.sessions.lock().unwrap_or_else(std::sync::PoisonError::into_inner).retain(|k, _| !k.starts_with(short_id));
        self.publish();
    }

    /// "End of service": every phone must join again.
    pub fn revoke_all(&self) {
        self.sessions.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
        self.publish();
    }

    /// The joined phones, to keep while the app is closed. "Last seen" is rounded to five
    /// minutes, so an unchanged list stays the same (nothing to write again).
    pub fn saved_sessions(&self) -> Vec<SavedSession> {
        let s = self.sessions.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut v: Vec<SavedSession> = s
            .iter()
            .filter(|(_, x)| since(x.seen) < IDLE_LIMIT.as_secs())
            .map(|(t, x)| SavedSession { token: t.clone(), role: x.role, device: x.device.clone(), ip: x.ip, joined: x.joined, seen: x.seen.div_ceil(300) * 300 })
            .collect();
        v.sort_by(|a, b| a.token.cmp(&b.token));
        v
    }

    /// Phones that had joined before the app restarted stay joined, unless they have been
    /// away too long.
    pub fn restore_sessions(&self, saved: Vec<SavedSession>) {
        let mut s = self.sessions.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        for x in saved.into_iter().filter(|x| x.token.len() == 32 && x.token.is_ascii() && since(x.seen) < IDLE_LIMIT.as_secs()).take(MAX_SESSIONS) {
            s.insert(x.token, Session { role: x.role, device: x.device, ip: x.ip, joined: x.joined, seen: x.seen.min(now_secs()), last_cmd: None });
        }
    }

    pub fn log(&self) -> Vec<LogLine> {
        self.log.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().cloned().collect()
    }

    fn record(&self, device: &str, action: String, ok: bool) {
        let mut l = self.log.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        l.push_back(LogLine { at: now_secs(), device: device.to_string(), action, ok });
        while l.len() > 200 {
            l.pop_front();
        }
    }

    fn session(&self, token: &str) -> Option<(Role, String)> {
        let mut s = self.sessions.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        s.retain(|_, x| since(x.seen) < IDLE_LIMIT.as_secs());
        let x = s.get_mut(token)?;
        x.seen = now_secs();
        Some((x.role, x.device.clone()))
    }

    /// Opens or closes the follow-along page (lyrics on the congregation's phones).
    pub fn set_follow(&self, on: bool) {
        self.follow.store(on, std::sync::atomic::Ordering::Relaxed);
        if !on {
            // phones following along notice and stop
            let _ = self.tx.send(self.host.snapshot().to_string());
        }
    }

    /// Switches button-box control on with this key (None switches it off).
    pub fn set_control_key(&self, key: Option<String>) {
        *self.control_key.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = key.filter(|k| k.len() >= 16);
    }

    /// Switches the ProPresenter-compatible API on or off.
    pub fn set_pp_api(&self, on: bool) {
        self.pp_api.store(on, std::sync::atomic::Ordering::Relaxed);
    }

    pub fn follow_on(&self) -> bool {
        self.follow.load(std::sync::atomic::Ordering::Relaxed)
    }

    pub fn router(self: &Arc<Self>) -> Router {
        Router::new()
            .route("/", get(|| async { Html(REMOTE_HTML) }))
            .route("/desk", get(|| async { Html(DESK_HTML) }))
            .route("/api/peek", get(peek))
            .route("/stage", get(|| async { Html(STAGE_HTML) }))
            .route("/icon-180.png", get(|| async { png(ICON_180) }))
            .route("/icon-64.png", get(|| async { png(ICON_64) }))
            .route("/api/join", post(join))
            .route("/api/snapshot", get(snapshot))
            .route("/api/command", post(command))
            .route("/api/note", post(note))
            .route("/api/songs", get(songs))
            .route("/api/look", get(look))
            .route("/ws", get(ws))
            .route("/api/v1/{action}", get(control).post(control))
            .route("/api/v1/item/{n}", get(control_item).post(control_item))
            .route("/api/v1/macro/{n}", get(control_macro).post(control_macro))
            .route("/api/v1/squeeze/{n}", get(control_squeeze).post(control_squeeze))
            .route("/api/v1/title/{n}/{row}", get(control_title).post(control_title))
            .route("/api/v1/score/{n}/{row}/{field}/{by}", get(control_score).post(control_score))
            .route("/api/v1/camera/{n}", get(control_camera).post(control_camera))
            .route("/api/v1/layout/{n}", get(control_layout).post(control_layout))
            .route("/v1/version", get(pp_version))
            .route("/v1/status/slide", get(pp_slide))
            .route("/v1/trigger/{dir}", get(pp_trigger).put(pp_trigger).post(pp_trigger))
            .route("/v1/presentation/{which}/{n}/trigger", get(pp_presentation).put(pp_presentation).post(pp_presentation))
            .route("/v1/clear/layer/{layer}", get(pp_clear_layer).put(pp_clear_layer).post(pp_clear_layer))
            .route("/v1/clear/group/{id}/trigger", get(pp_clear_group).put(pp_clear_group).post(pp_clear_group))
            .route("/v1/look/{id}/trigger", get(pp_look).put(pp_look).post(pp_look))
            .route("/v1/macro/{id}/trigger", get(pp_macro).put(pp_macro).post(pp_macro))
            .route("/follow", get(follow_page))
            .route("/follow/ws", get(follow_ws))
            .with_state(self.clone())
    }

    /// Serves on `addr` until `stop` resolves. Returns the bound address.
    pub async fn serve(self: Arc<Self>, addr: SocketAddr, stop: tokio::sync::oneshot::Receiver<()>) -> std::io::Result<SocketAddr> {
        let listener = tokio::net::TcpListener::bind(addr).await?;
        let bound = listener.local_addr()?;
        let app = self.router().into_make_service_with_connect_info::<SocketAddr>();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async move {
                    let _ = stop.await;
                })
                .await;
        });
        Ok(bound)
    }
}

/// QR code (SVG) for the join address, shown in the desktop app.
pub fn qr_svg(url: &str) -> String {
    match qrcode::QrCode::new(url.as_bytes()) {
        Ok(code) => code.render::<qrcode::render::svg::Color>().min_dimensions(200, 200).quiet_zone(true).build(),
        Err(_) => String::new(),
    }
}

/// A QR code as its squares, row by row (true: dark), and how many there are in a row.
pub fn qr_squares(text: &str) -> Option<(usize, Vec<bool>)> {
    let code = qrcode::QrCode::new(text.trim().as_bytes()).ok()?;
    Some((code.width(), code.to_colors().into_iter().map(|c| c == qrcode::Color::Dark).collect()))
}

/// Browsers send Origin on POST and WebSocket; it must be this server, so another
/// web page open on a phone cannot drive the screens.
fn same_origin(h: &HeaderMap) -> bool {
    let Some(origin) = h.get(header::ORIGIN).and_then(|v| v.to_str().ok()) else { return true };
    let Some(host) = h.get(header::HOST).and_then(|v| v.to_str().ok()) else { return false };
    origin.strip_prefix("http://").or_else(|| origin.strip_prefix("https://")) == Some(host)
}

fn bearer(h: &HeaderMap) -> String {
    h.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")).unwrap_or("").to_string()
}

fn fail(code: StatusCode, msg: &str) -> Response {
    (code, Json(serde_json::json!({ "error": msg }))).into_response()
}

#[derive(Deserialize)]
struct JoinReq {
    pin: String,
    role: Role,
    #[serde(default)]
    device: String,
}

async fn join(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Json(req): Json<JoinReq>) -> Response {
    if !same_origin(&h) {
        return fail(StatusCode::FORBIDDEN, "Open the remote from the address shown on the computer.");
    }
    let ip = addr.ip();
    {
        let mut f = r.failures.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some((n, since)) = f.get(&ip) {
            if *n >= MAX_FAILURES && since.elapsed() < LOCKOUT {
                return fail(StatusCode::TOO_MANY_REQUESTS, "Too many wrong PINs. Wait a minute, then try again.");
            }
            if since.elapsed() >= LOCKOUT {
                f.remove(&ip);
            }
        }
    }
    {
        let mut all = r.failures_all.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if all.1.elapsed() >= LOCKOUT {
            *all = (0, Instant::now());
        }
        if all.0 >= MAX_FAILURES_ALL {
            return fail(StatusCode::TOO_MANY_REQUESTS, "Too many wrong PINs on this network. Joining is paused for a minute.");
        }
    }
    if !same_secret(req.pin.trim(), &r.pin()) {
        r.failures_all.lock().unwrap_or_else(std::sync::PoisonError::into_inner).0 += 1;
        let mut f = r.failures.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let e = f.entry(ip).or_insert((0, Instant::now()));
        e.0 += 1;
        e.1 = Instant::now();
        drop(f);
        r.record(&req.device, format!("wrong PIN from {ip}"), false);
        return fail(StatusCode::UNAUTHORIZED, "That PIN is not right. It is shown on the computer under Settings, Remote.");
    }
    r.failures.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(&ip);
    if r.sessions.lock().unwrap_or_else(std::sync::PoisonError::into_inner).len() >= MAX_SESSIONS {
        return fail(StatusCode::TOO_MANY_REQUESTS, "Too many devices are joined. Sign some out on the computer first.");
    }
    let token = random_token();
    let device: String = req.device.chars().filter(|c| !c.is_control()).take(40).collect();
    let device = if device.trim().is_empty() { format!("Phone at {ip}") } else { device.trim().to_string() };
    r.sessions.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(token.clone(), Session { role: req.role, device: device.clone(), ip, joined: now_secs(), seen: now_secs(), last_cmd: None });
    r.record(&device, format!("joined as {:?}", req.role).to_lowercase(), true);
    Json(serde_json::json!({ "token": token, "role": req.role })).into_response()
}

async fn snapshot(State(r): State<Arc<Remote>>, h: HeaderMap) -> Response {
    match r.session(&bearer(&h)) {
        Some(_) => Json(r.host.snapshot()).into_response(),
        None => fail(StatusCode::UNAUTHORIZED, "Join again with the PIN."),
    }
}

#[derive(Deserialize)]
struct SongQuery {
    #[serde(default)]
    q: String,
}

/// The phone's song search (operators only).
async fn songs(State(r): State<Arc<Remote>>, h: HeaderMap, Query(q): Query<SongQuery>) -> Response {
    match r.session(&bearer(&h)) {
        Some((Role::Operator, _)) => {
            let q: String = q.q.chars().take(80).collect();
            if q.trim().is_empty() {
                return Json(serde_json::json!([])).into_response();
            }
            Json(r.host.songs(q.trim())).into_response()
        }
        Some(_) => fail(StatusCode::FORBIDDEN, "Join as an operator to choose songs."),
        None => fail(StatusCode::UNAUTHORIZED, "Join again with the PIN."),
    }
}

#[derive(Deserialize)]
struct PeekQuery {
    song: Option<i64>,
    item: Option<usize>,
    scripture: Option<String>,
    version: Option<String>,
}

/// The words of a song, a passage or an item, before it goes live (operators only).
async fn peek(State(r): State<Arc<Remote>>, h: HeaderMap, Query(q): Query<PeekQuery>) -> Response {
    match r.session(&bearer(&h)) {
        Some((Role::Operator, _)) => {}
        Some(_) => return fail(StatusCode::FORBIDDEN, "Join as an operator to choose what goes live."),
        None => return fail(StatusCode::UNAUTHORIZED, "Join again with the PIN."),
    }
    let what = match (q.song, q.item, q.scripture) {
        (Some(n), ..) => Peek::Song(n),
        (_, Some(n), _) => Peek::Item(n),
        (_, _, Some(t)) => Peek::Scripture { reference: t.chars().take(80).collect(), version: q.version.unwrap_or_default() },
        _ => return fail(StatusCode::BAD_REQUEST, "Nothing was chosen."),
    };
    match r.host.peek(&what) {
        Ok(v) => Json(v).into_response(),
        Err(e) => fail(StatusCode::CONFLICT, &e),
    }
}

/// The desk's colours (dark or light), for the PIN page before joining. Nothing else.
async fn look(State(r): State<Arc<Remote>>) -> Response {
    Json(serde_json::json!({ "theme": r.host.look() })).into_response()
}

async fn command(State(r): State<Arc<Remote>>, h: HeaderMap, Json(cmd): Json<Command>) -> Response {
    if !same_origin(&h) {
        return fail(StatusCode::FORBIDDEN, "Open the remote from the address shown on the computer.");
    }
    let token = bearer(&h);
    let Some((role, device)) = r.session(&token) else { return fail(StatusCode::UNAUTHORIZED, "Join again with the PIN.") };
    if role != Role::Operator {
        return fail(StatusCode::FORBIDDEN, "This phone can watch but not control. Join as an operator.");
    }
    {
        let mut s = r.sessions.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let Some(x) = s.get_mut(&token) else { return fail(StatusCode::UNAUTHORIZED, "Join again with the PIN.") };
        // a score is tapped quickly on purpose
        if !matches!(cmd, Command::Score { .. }) && x.last_cmd.map_or(false, |t| t.elapsed() < MIN_GAP) {
            return fail(StatusCode::TOO_MANY_REQUESTS, "Too fast. Press once.");
        }
        x.last_cmd = Some(Instant::now());
    }
    let label = serde_json::to_value(&cmd).ok().and_then(|v| v.get("cmd").and_then(|c| c.as_str()).map(str::to_string)).unwrap_or_default();
    let detail = match &cmd {
        Command::Show { index } | Command::GoLiveItem { index, .. } => format!("{label} {}", index + 1),
        Command::GoLiveSong { song_id, .. } | Command::PreviewSong { song_id } | Command::AddSong { song_id } => format!("{label} {song_id}"),
        _ => label,
    };
    match r.host.command(&cmd) {
        Ok(()) => {
            r.record(&device, detail, true);
            Json(serde_json::json!({ "ok": true })).into_response()
        }
        Err(e) => {
            r.record(&device, format!("{detail}: {e}"), false);
            fail(StatusCode::CONFLICT, &e)
        }
    }
}

#[derive(Deserialize)]
struct NoteReq {
    text: String,
}

/// The preacher (or an operator) sends a point; it goes to the desk to be shown or not.
async fn note(State(r): State<Arc<Remote>>, h: HeaderMap, Json(req): Json<NoteReq>) -> Response {
    if !same_origin(&h) {
        return fail(StatusCode::FORBIDDEN, "Open the remote from the address shown on the computer.");
    }
    let token = bearer(&h);
    let Some((role, device)) = r.session(&token) else { return fail(StatusCode::UNAUTHORIZED, "Join again with the PIN.") };
    if !matches!(role, Role::Preacher | Role::Operator) {
        return fail(StatusCode::FORBIDDEN, "Join as Pastor's notes to send points.");
    }
    let text: String = req.text.chars().filter(|c| !c.is_control() || *c == '\n').take(600).collect();
    if text.trim().is_empty() {
        return fail(StatusCode::BAD_REQUEST, "Write something first.");
    }
    {
        let mut s = r.sessions.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(x) = s.get_mut(&token) {
            if x.last_cmd.map_or(false, |t| t.elapsed() < Duration::from_secs(2)) {
                return fail(StatusCode::TOO_MANY_REQUESTS, "Sent already. Wait a moment.");
            }
            x.last_cmd = Some(Instant::now());
        }
    }
    match r.host.note(&device, text.trim()) {
        Ok(()) => {
            r.record(&device, format!("sent a note ({} letters)", text.trim().chars().count()), true);
            Json(serde_json::json!({ "ok": true })).into_response()
        }
        Err(e) => fail(StatusCode::CONFLICT, &e),
    }
}

#[derive(Deserialize)]
struct WsQuery {
    token: String,
}

async fn ws(State(r): State<Arc<Remote>>, h: HeaderMap, Query(q): Query<WsQuery>, up: WebSocketUpgrade) -> Response {
    if !same_origin(&h) {
        return fail(StatusCode::FORBIDDEN, "Wrong origin.");
    }
    if r.session(&q.token).is_none() {
        return fail(StatusCode::UNAUTHORIZED, "Join again with the PIN.");
    }
    up.on_upgrade(move |socket| push(r, q.token, socket))
}

#[derive(Deserialize)]
struct KeyQuery {
    key: Option<String>,
}

/// Button boxes (Bitfocus Companion, Stream Deck through Companion): one address per
/// action, with the control key in "?key=" or the X-Key header.
async fn control(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path(action): Path<String>, Query(q): Query<KeyQuery>) -> Response {
    let cmd = match action.as_str() {
        "go-live" => Command::GoLivePreview,
        "next" => Command::Next,
        "previous" => Command::Previous,
        "next-item" => Command::NextItem,
        "previous-item" => Command::PreviousItem,
        "blank" => Command::Blank,
        "logo" => Command::Logo,
        "clear" => Command::Clear,
        "resume" => Command::Resume,
        "clear-all" => Command::ClearAll,
        "media" => Command::MediaToggle,
        "props-clear" => Command::PropsClear,
        "squeeze-off" => Command::Squeeze { id: None },
        "camera-off" => Command::Camera { source: None, how: None },
        "replay" => Command::Replay,
        "title-off" => Command::Title { id: None, row: 0 },
        _ => return fail(StatusCode::NOT_FOUND, "Unknown action. Use go-live, next, previous, next-item, previous-item, blank, logo, clear, resume, clear-all, media, props-clear, squeeze-off, title-off, camera-off, replay, camera/N, layout/N, item/N, macro/N, squeeze/N, title/N/LINE or score/N/LINE/TEXT/up."),
    };
    run_control(r, addr, h, q, cmd, &action)
}

async fn control_macro(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path(n): Path<i64>, Query(q): Query<KeyQuery>) -> Response {
    run_control(r, addr, h, q, Command::Macro { id: n }, &format!("macro {n}"))
}

async fn control_squeeze(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path(n): Path<i64>, Query(q): Query<KeyQuery>) -> Response {
    run_control(r, addr, h, q, Command::Squeeze { id: Some(n) }, &format!("squeeze {n}"))
}

async fn control_camera(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path(n): Path<usize>, Query(q): Query<KeyQuery>) -> Response {
    run_control(r, addr, h, q, Command::CameraAt { kind: "camera".into(), place: n }, &format!("camera {n}"))
}

async fn control_layout(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path(n): Path<usize>, Query(q): Query<KeyQuery>) -> Response {
    run_control(r, addr, h, q, Command::CameraAt { kind: "layout".into(), place: n }, &format!("camera layout {n}"))
}

/// A title with a line of its list, counted from 1.
async fn control_title(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path((n, row)): Path<(i64, usize)>, Query(q): Query<KeyQuery>) -> Response {
    run_control(r, addr, h, q, Command::Title { id: Some(n), row: row.saturating_sub(1) }, &format!("title {n} line {row}"))
}

/// A score: "up", "down", "reset", or an amount such as 3 or -2. Line and text count from 1.
async fn control_score(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path((n, row, field, by)): Path<(i64, usize, usize, String)>, Query(q): Query<KeyQuery>) -> Response {
    let (add, to) = match by.as_str() {
        "up" => (Some(1), None),
        "down" => (Some(-1), None),
        "reset" => (None, Some(0)),
        x => match x.parse() {
            Ok(k) => (Some(k), None),
            Err(_) => return fail(StatusCode::BAD_REQUEST, "End the address with up, down, reset or a number."),
        },
    };
    run_control(r, addr, h, q, Command::Score { id: n, row: row.saturating_sub(1), field: field.saturating_sub(1), by: add, to }, &format!("score {n} line {row} {by}"))
}

async fn control_item(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path(n): Path<usize>, Query(q): Query<KeyQuery>) -> Response {
    // people count from 1
    run_control(r, addr, h, q, Command::GoLiveItem { index: n.saturating_sub(1), slide: 0 }, &format!("item {n}"))
}

// ---------- ProPresenter's API (a subset), for button boxes set up for ProPresenter ----------

/// Only while switched on, and only from this computer or the church's own network.
fn pp_allowed(r: &Remote, addr: &SocketAddr, h: &HeaderMap) -> Result<(), Response> {
    // a web page in a browser on this network must not be able to move the screens: button
    // boxes send no Origin and no Sec-Fetch-Site; a browser on another site does
    let site = h.get("sec-fetch-site").and_then(|v| v.to_str().ok());
    if h.contains_key(header::ORIGIN) && !same_origin(h) || site.is_some_and(|s| s != "same-origin" && s != "none") {
        return Err(fail(StatusCode::FORBIDDEN, "Not from a web page."));
    }
    if !r.pp_api.load(std::sync::atomic::Ordering::Relaxed) {
        return Err(fail(StatusCode::FORBIDDEN, "ProPresenter-compatible control is switched off (Settings → Phone remote)."));
    }
    let local = match addr.ip() {
        IpAddr::V4(a) => a.is_loopback() || a.is_private() || a.is_link_local(),
        IpAddr::V6(a) => a.is_loopback() || (a.segments()[0] & 0xfe00) == 0xfc00 || (a.segments()[0] & 0xffc0) == 0xfe80,
    };
    if !local {
        return Err(fail(StatusCode::FORBIDDEN, "Only devices on this network may control the screens."));
    }
    Ok(())
}

fn pp_run(r: Arc<Remote>, addr: SocketAddr, h: HeaderMap, cmd: Command, what: String) -> Response {
    if let Err(e) = pp_allowed(&r, &addr, &h) {
        return e;
    }
    let ok = r.host.command(&cmd);
    r.record("ProPresenter API", what, ok.is_ok());
    match ok {
        Ok(()) => {
            let _ = r.tx.send(r.host.snapshot().to_string());
            StatusCode::NO_CONTENT.into_response()
        }
        Err(e) => fail(StatusCode::CONFLICT, &e),
    }
}

async fn pp_version(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap) -> Response {
    if let Err(e) = pp_allowed(&r, &addr, &h) {
        return e;
    }
    Json(serde_json::json!({ "name": "Worship Presenter", "platform": "win", "os_version": "", "host_description": "Worship Presenter (ProPresenter-compatible API)", "api_version": "v1" })).into_response()
}

/// The words on the screens now and next, as ProPresenter's /v1/status/slide.
async fn pp_slide(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap) -> Response {
    if let Err(e) = pp_allowed(&r, &addr, &h) {
        return e;
    }
    let snap = r.host.snapshot();
    let i = snap["slide_idx"].as_u64().unwrap_or(0) as usize;
    let text = |k: usize| -> serde_json::Value {
        match snap["slides"].get(k) {
            Some(s) => {
                let lines: Vec<String> = ["primary", "second"].iter().flat_map(|f| s[*f].as_array().cloned().unwrap_or_default()).filter_map(|l| l.as_str().map(str::to_string)).collect();
                serde_json::json!({ "text": lines.join("\n"), "notes": "", "uuid": format!("slide-{k}") })
            }
            None => serde_json::Value::Null,
        }
    };
    Json(serde_json::json!({ "current": text(i), "next": text(i + 1) })).into_response()
}

async fn pp_trigger(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path(dir): Path<String>) -> Response {
    let cmd = match dir.as_str() {
        "next" => Command::Next,
        "previous" => Command::Previous,
        _ => return fail(StatusCode::NOT_FOUND, "Use /v1/trigger/next or /v1/trigger/previous."),
    };
    pp_run(r, addr, h, cmd, format!("trigger {dir}"))
}

/// /v1/presentation/{active|focused}/{next|previous|N}/trigger
async fn pp_presentation(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path((which, n)): Path<(String, String)>) -> Response {
    if which != "active" && which != "focused" {
        return fail(StatusCode::NOT_FOUND, "Use /v1/presentation/active/… or /v1/presentation/focused/….");
    }
    let cmd = match n.as_str() {
        "next" => Command::Next,
        "previous" => Command::Previous,
        k => match k.parse::<usize>() {
            // ProPresenter counts slides from 0
            Ok(i) => Command::Show { index: i },
            Err(_) => return fail(StatusCode::NOT_FOUND, "Use next, previous or a slide number."),
        },
    };
    pp_run(r, addr, h, cmd, format!("presentation {n}"))
}

async fn pp_clear_layer(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path(layer): Path<String>) -> Response {
    let ours = match layer.as_str() {
        "slide" | "announcements" => "slide",
        "media" | "video_input" => "media",
        "props" => "props",
        "messages" => "messages",
        "audio" => "audio",
        _ => return fail(StatusCode::NOT_FOUND, "Layers: slide, media, props, messages, audio, announcements, video_input."),
    };
    pp_run(r, addr, h, Command::ClearLayer { layer: ours.into() }, format!("clear {layer}"))
}

fn pp_name(id: &str) -> Option<String> {
    let t = id.trim();
    (!t.is_empty() && t.len() <= 80 && !t.chars().any(char::is_control)).then(|| t.to_string())
}

async fn pp_clear_group(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path(id): Path<String>) -> Response {
    let Some(id) = pp_name(&id) else { return fail(StatusCode::BAD_REQUEST, "Name the clear group.") };
    pp_run(r, addr, h, Command::ClearGroup { id: id.clone() }, format!("clear group {id}"))
}

async fn pp_look(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path(id): Path<String>) -> Response {
    let Some(id) = pp_name(&id) else { return fail(StatusCode::BAD_REQUEST, "Name the look.") };
    pp_run(r, addr, h, Command::Look { id: id.clone() }, format!("look {id}"))
}

async fn pp_macro(State(r): State<Arc<Remote>>, ConnectInfo(addr): ConnectInfo<SocketAddr>, h: HeaderMap, Path(id): Path<String>) -> Response {
    match id.trim().parse::<i64>() {
        Ok(n) => pp_run(r, addr, h, Command::Macro { id: n }, format!("macro {n}")),
        Err(_) => fail(StatusCode::NOT_FOUND, "Macros are called by their number."),
    }
}

fn run_control(r: Arc<Remote>, addr: SocketAddr, h: HeaderMap, q: KeyQuery, cmd: Command, what: &str) -> Response {
    let Some(want) = r.control_key.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone() else {
        return fail(StatusCode::FORBIDDEN, "Button-box control is switched off (Settings → Phone remote).");
    };
    let given = q.key.or_else(|| h.get("x-key").and_then(|v| v.to_str().ok()).map(str::to_string)).unwrap_or_default();
    if !constant_eq(given.as_bytes(), want.as_bytes()) {
        r.record("button box", format!("wrong key from {}", addr.ip()), false);
        return fail(StatusCode::UNAUTHORIZED, "Wrong control key.");
    }
    let ok = r.host.command(&cmd);
    r.record("button box", what.to_string(), ok.is_ok());
    match ok {
        Ok(()) => {
            let _ = r.tx.send(r.host.snapshot().to_string());
            Json(serde_json::json!({ "ok": true })).into_response()
        }
        Err(e) => fail(StatusCode::CONFLICT, &e),
    }
}

fn constant_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// What the congregation's phones may see: exactly what is on the screens (the item's
/// title and its words, both languages), never the service order, notes, timers or chords.
/// Lyrics lines without the rich-text markers (**bold**, *italic*, __u__, {gold}…{/}).
fn plain_lines(v: &serde_json::Value) -> serde_json::Value {
    let strip = |l: &str| -> String {
        let mut t = l.replace("**", "").replace("__", "").replace("{/}", "");
        while let Some(a) = t.find('{') {
            match t[a..].find('}') {
                Some(b) if b <= 10 && t[a + 1..a + b].chars().all(|c| c.is_ascii_alphanumeric() || c == '#') && b > 3 => t.replace_range(a..=a + b, ""),
                _ => break,
            }
        }
        t.replace('*', "")
    };
    v.as_array().map(|a| serde_json::Value::Array(a.iter().map(|l| serde_json::Value::String(strip(l.as_str().unwrap_or("")))).collect())).unwrap_or(serde_json::Value::Array(vec![]))
}

pub fn public_view(snap: &serde_json::Value, open: bool) -> serde_json::Value {
    if !open {
        return serde_json::json!({ "closed": true });
    }
    let kind = snap["item"]["kind"].as_str().unwrap_or("");
    let words = matches!(kind, "song" | "scripture" | "announcement");
    let showing = snap["mode"].as_str() == Some("live") && words;
    let slides: Vec<serde_json::Value> = if showing {
        snap["slides"]
            .as_array()
            .map(|a| a.iter().map(|s| serde_json::json!({ "label": s["label"], "primary": plain_lines(&s["primary"]), "second": plain_lines(&s["second"]) })).collect())
            .unwrap_or_default()
    } else {
        vec![]
    };
    serde_json::json!({
        "title": if showing { snap["item"]["title"].clone() } else { serde_json::Value::Null },
        "kind": if showing { kind } else { "" },
        "slide_idx": if showing { snap["slide_idx"].clone() } else { serde_json::Value::Null },
        "slides": slides,
    })
}

async fn follow_page(State(r): State<Arc<Remote>>) -> Response {
    if !r.follow_on() {
        return (StatusCode::NOT_FOUND, Html("<!doctype html><meta name=viewport content='width=device-width'><body style='font:18px sans-serif;padding:2em'>Following along is not open right now.")).into_response();
    }
    Html(FOLLOW_HTML).into_response()
}

async fn follow_ws(State(r): State<Arc<Remote>>, h: HeaderMap, up: WebSocketUpgrade) -> Response {
    if !same_origin(&h) {
        return fail(StatusCode::FORBIDDEN, "Wrong origin.");
    }
    if !r.follow_on() {
        return fail(StatusCode::FORBIDDEN, "Following along is not open.");
    }
    if r.followers.load(std::sync::atomic::Ordering::Relaxed) >= MAX_FOLLOWERS {
        return fail(StatusCode::SERVICE_UNAVAILABLE, "Too many phones are following along.");
    }
    up.on_upgrade(move |socket| push_public(r, socket))
}

/// The follow-along page: the public view on connect and on every change.
async fn push_public(r: Arc<Remote>, mut socket: WebSocket) {
    use std::sync::atomic::Ordering;
    r.followers.fetch_add(1, Ordering::Relaxed);
    let mut rx = r.tx.subscribe();
    let send_now = |r: &Arc<Remote>| public_view(&r.host.snapshot(), r.follow_on()).to_string();
    if socket.send(Message::Text(send_now(&r).into())).await.is_ok() {
        let mut tick = tokio::time::interval(Duration::from_secs(20));
        loop {
            tokio::select! {
                msg = rx.recv() => {
                    let text = match msg {
                        Ok(t) => serde_json::from_str::<serde_json::Value>(&t).map(|v| public_view(&v, r.follow_on()).to_string()).unwrap_or_else(|_| send_now(&r)),
                        Err(broadcast::error::RecvError::Lagged(_)) => send_now(&r),
                        Err(_) => break,
                    };
                    if socket.send(Message::Text(text.into())).await.is_err() || !r.follow_on() {
                        break;
                    }
                }
                _ = tick.tick() => {
                    if !r.follow_on() || socket.send(Message::Ping(Vec::new().into())).await.is_err() {
                        break;
                    }
                }
                incoming = socket.recv() => if !matches!(incoming, Some(Ok(_))) { break },
            }
        }
    }
    r.followers.fetch_sub(1, Ordering::Relaxed);
}

/// Sends a full snapshot on connect and on every change; ends when the session is revoked.
async fn push(r: Arc<Remote>, token: String, mut socket: WebSocket) {
    let mut rx = r.tx.subscribe();
    if socket.send(Message::Text(r.host.snapshot().to_string().into())).await.is_err() {
        return;
    }
    let mut tick = tokio::time::interval(Duration::from_secs(15));
    loop {
        tokio::select! {
            msg = rx.recv() => match msg {
                Ok(text) => {
                    if r.session(&token).is_none() || socket.send(Message::Text(text.into())).await.is_err() {
                        break;
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    // a slow phone skips to the newest state
                    if socket.send(Message::Text(r.host.snapshot().to_string().into())).await.is_err() {
                        break;
                    }
                }
                Err(_) => break,
            },
            _ = tick.tick() => {
                if r.session(&token).is_none() || socket.send(Message::Ping(Vec::new().into())).await.is_err() {
                    break;
                }
            }
            incoming = socket.recv() => if !matches!(incoming, Some(Ok(_))) { break },
        }
    }
    let _ = socket.send(Message::Close(None)).await;
}

#[cfg(test)]
mod follow_tests {
    #[test]
    fn phones_see_only_the_words_on_the_screens() {
        let snap = serde_json::json!({
            "item": { "kind": "song", "title": "MHB 1" }, "mode": "live", "slide_idx": 0,
            "slides": [{ "label": "V1", "primary": ["O for a thousand tongues"], "second": ["Meenya ngyiram\u{e1}"], "chords": ["[G]O for"] }],
            "service": [{ "title": "Sermon notes" }], "timer": { "label": "Sermon" }, "song_key": "G",
        });
        let v = super::public_view(&snap, true);
        assert_eq!(v["title"], "MHB 1");
        assert_eq!(v["slides"][0]["primary"][0], "O for a thousand tongues");
        let text = v.to_string();
        for private in ["Sermon notes", "chords", "timer", "service", "song_key", "[G]"] {
            assert!(!text.contains(private), "{private} must not reach phones: {text}");
        }
        let blank = serde_json::json!({ "item": { "kind": "song", "title": "MHB 1" }, "mode": "blank", "slides": [{ "primary": ["x"] }] });
        assert_eq!(super::public_view(&blank, true)["slides"].as_array().unwrap().len(), 0, "blank screens: nothing on phones");
        let media = serde_json::json!({ "item": { "kind": "media", "title": "video.mp4" }, "mode": "live", "slides": [] });
        assert!(super::public_view(&media, true)["title"].is_null());
        assert_eq!(super::public_view(&snap, false), serde_json::json!({ "closed": true }), "closed unless switched on");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::extract::connect_info::MockConnectInfo;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    struct Fake(Mutex<Vec<Command>>);
    impl Host for Fake {
        fn snapshot(&self) -> serde_json::Value {
            serde_json::json!({ "title": "MHB 1", "slide": 0 })
        }
        fn note(&self, _device: &str, text: &str) -> Result<(), String> {
            self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(Command::Show { index: text.len() });
            Ok(())
        }
        fn command(&self, cmd: &Command) -> Result<(), String> {
            if *cmd == Command::Next && self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner).contains(&Command::Blank) {
                return Err("Output is held. Choose Resume output first.".into());
            }
            self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push(cmd.clone());
            Ok(())
        }
        fn songs(&self, q: &str) -> serde_json::Value {
            serde_json::json!([{ "id": 7, "title": format!("found {q}"), "numbers": ["MHB 1"], "first_line": null }])
        }
        fn peek(&self, what: &Peek) -> Result<serde_json::Value, String> {
            Ok(serde_json::json!({ "title": format!("{what:?}"), "slides": [] }))
        }
        fn look(&self) -> String {
            "light".into()
        }
    }

    #[tokio::test]
    async fn operators_search_songs_and_send_one_live_and_the_pin_page_knows_the_colours() {
        let (r, fake, app) = app();
        let (c, v) = call(&app, "GET", "/api/look", None, None, serde_json::json!(null)).await;
        assert_eq!((c, v["theme"].as_str()), (StatusCode::OK, Some("light")));
        let (c, _) = call(&app, "GET", "/api/songs?q=mhb", None, None, serde_json::json!(null)).await;
        assert_eq!(c, StatusCode::UNAUTHORIZED, "no PIN, no songs");
        let pin = r.pin();
        let (_, v) = call(&app, "POST", "/api/join", None, None, serde_json::json!({ "pin": pin, "role": "viewer" })).await;
        let viewer = v["token"].as_str().unwrap().to_string();
        let (c, _) = call(&app, "GET", "/api/songs?q=mhb", Some(&viewer), None, serde_json::json!(null)).await;
        assert_eq!(c, StatusCode::FORBIDDEN, "watching phones cannot choose songs");
        let (_, v) = call(&app, "POST", "/api/join", None, None, serde_json::json!({ "pin": pin, "role": "operator" })).await;
        let op = v["token"].as_str().unwrap().to_string();
        let (c, v) = call(&app, "GET", "/api/songs?q=mhb%201", Some(&op), None, serde_json::json!(null)).await;
        assert_eq!((c, v[0]["title"].as_str()), (StatusCode::OK, Some("found mhb 1")));
        let (c, _) = call(&app, "POST", "/api/command", Some(&op), Some("http://192.168.1.10:7300"), serde_json::json!({ "cmd": "go_live_song", "song_id": 7 })).await;
        assert_eq!(c, StatusCode::OK);
        assert_eq!(fake.0.lock().unwrap().last(), Some(&Command::GoLiveSong { song_id: 7, slide: 0 }));
    }

    #[tokio::test]
    async fn a_second_desk_sees_the_words_first_and_sends_what_a_phone_cannot() {
        let (r, fake, app) = app();
        let (c, _) = call(&app, "GET", "/api/peek?song=7", None, None, serde_json::json!(null)).await;
        assert_eq!(c, StatusCode::UNAUTHORIZED);
        let mut t = vec![];
        for role in ["viewer", "operator"] {
            let (_, v) = call(&app, "POST", "/api/join", None, None, serde_json::json!({ "pin": r.pin(), "role": role })).await;
            t.push(v["token"].as_str().unwrap().to_string());
        }
        let (c, _) = call(&app, "GET", "/api/peek?song=7", Some(&t[0]), None, serde_json::json!(null)).await;
        assert_eq!(c, StatusCode::FORBIDDEN);
        let (c, v) = call(&app, "GET", "/api/peek?scripture=John%203:16&version=WEB", Some(&t[1]), None, serde_json::json!(null)).await;
        assert_eq!((c, v["title"].as_str()), (StatusCode::OK, Some("Scripture { reference: \"John 3:16\", version: \"WEB\" }")));
        assert!(DESK_HTML.contains("/api/peek?") && DESK_HTML.contains("Second desk"));
        let sent = [
            (serde_json::json!({ "cmd": "scripture", "reference": "John 3:16", "version": "WEB", "slide": 1 }), Command::Scripture { reference: "John 3:16".into(), version: "WEB".into(), slide: 1 }),
            (serde_json::json!({ "cmd": "camera", "source": "camera:3", "how": "cut" }), Command::Camera { source: Some("camera:3".into()), how: Some("cut".into()) }),
            (serde_json::json!({ "cmd": "replay" }), Command::Replay),
            (serde_json::json!({ "cmd": "stage_message", "text": null }), Command::StageMessage { text: None }),
            (serde_json::json!({ "cmd": "timer", "length": "5:00" }), Command::Timer { length: Some("5:00".into()) }),
        ];
        for (j, want) in sent {
            tokio::time::sleep(MIN_GAP + std::time::Duration::from_millis(20)).await;
            let (c, v) = call(&app, "POST", "/api/command", Some(&t[1]), Some("http://192.168.1.10:7300"), j).await;
            assert_eq!(c, StatusCode::OK, "{v}");
            assert_eq!(fake.0.lock().unwrap().last(), Some(&want));
        }
    }

    #[tokio::test]
    async fn phones_stay_joined_when_the_app_restarts_unless_signed_out_or_long_away() {
        let (r, _, a) = app();
        let mut tokens = vec![];
        for d in ["Kofi", "Ama"] {
            let (_, v) = call(&a, "POST", "/api/join", None, None, serde_json::json!({ "pin": r.pin(), "role": "operator", "device": d })).await;
            tokens.push(v["token"].as_str().unwrap().to_string());
        }
        r.revoke(&tokens[1][..8]); // Ama is signed out at the desk
        let mut saved = r.saved_sessions();
        assert_eq!(saved, r.saved_sessions(), "unchanged: nothing new to write");
        saved.push(SavedSession { token: "f".repeat(32), role: Role::Operator, device: "Last week".into(), ip: IpAddr::from([192, 168, 1, 9]), joined: 1, seen: now_secs() - 7 * 3600 });
        // as written and read back
        let saved: Vec<SavedSession> = serde_json::from_str(&serde_json::to_string(&saved).unwrap()).unwrap();
        let (r2, _, b) = app();
        r2.restore_sessions(saved);
        for (t, want) in [(tokens[0].as_str(), StatusCode::OK), (tokens[1].as_str(), StatusCode::UNAUTHORIZED), (&"f".repeat(32), StatusCode::UNAUTHORIZED)] {
            assert_eq!(call(&b, "GET", "/api/songs?q=a", Some(t), None, serde_json::json!(null)).await.0, want);
        }
        assert_eq!(r2.sessions()[0].device, "Kofi");
    }

    /// The computer got another address: the same remote is served there with the same PIN
    /// and sessions, and the old address closes.
    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn moving_to_another_address_keeps_phones_joined() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        async fn ask(at: SocketAddr, token: &str) -> std::io::Result<String> {
            let mut s = tokio::net::TcpStream::connect(at).await?;
            s.write_all(format!("GET /api/songs?q=a HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n").as_bytes()).await?;
            let mut t = String::new();
            s.read_to_string(&mut t).await?;
            Ok(t.lines().next().unwrap_or_default().to_string())
        }
        let (r, _, app) = app();
        let (stop, rx) = tokio::sync::oneshot::channel();
        let old = r.clone().serve(SocketAddr::from(([127, 0, 0, 1], 0)), rx).await.unwrap();
        let (_, v) = call(&app, "POST", "/api/join", None, None, serde_json::json!({ "pin": r.pin(), "role": "operator" })).await;
        let token = v["token"].as_str().unwrap().to_string();
        assert!(ask(old, &token).await.unwrap().contains("200"));
        let (_stop2, rx2) = tokio::sync::oneshot::channel();
        let new = r.clone().serve(SocketAddr::from(([127, 0, 0, 2], old.port())), rx2).await.unwrap();
        stop.send(()).unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        assert!(ask(new, &token).await.unwrap().contains("200"), "still joined at the new address");
        assert!(ask(old, &token).await.is_err(), "the old address is closed");
    }

    fn app() -> (Arc<Remote>, Arc<Fake>, Router) {
        let fake = Arc::new(Fake(Mutex::new(vec![])));
        let r = Remote::new(fake.clone());
        let router = r.router().layer(MockConnectInfo(SocketAddr::from(([192, 168, 1, 20], 5555))));
        (r, fake, router)
    }

    async fn call(app: &Router, method: &str, uri: &str, token: Option<&str>, origin: Option<&str>, body: serde_json::Value) -> (StatusCode, serde_json::Value) {
        let mut b = Request::builder().method(method).uri(uri).header(header::HOST, "192.168.1.10:7300").header(header::CONTENT_TYPE, "application/json");
        if let Some(t) = token {
            b = b.header(header::AUTHORIZATION, format!("Bearer {t}"));
        }
        if let Some(o) = origin {
            b = b.header(header::ORIGIN, o);
        }
        let res = app.clone().oneshot(b.body(Body::from(body.to_string())).unwrap()).await.unwrap();
        let code = res.status();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (code, serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null))
    }

    #[tokio::test]
    async fn join_roles_and_commands() {
        let (r, fake, app) = app();
        let pin = r.pin();
        let (c, _) = call(&app, "POST", "/api/join", None, None, serde_json::json!({ "pin": "000000x", "role": "operator" })).await;
        assert_eq!(c, StatusCode::UNAUTHORIZED);
        let (c, v) = call(&app, "POST", "/api/join", None, Some("http://192.168.1.10:7300"), serde_json::json!({ "pin": pin, "role": "operator", "device": "Kofi's phone" })).await;
        assert_eq!(c, StatusCode::OK);
        let op = v["token"].as_str().unwrap().to_string();
        let (_, v) = call(&app, "POST", "/api/join", None, None, serde_json::json!({ "pin": pin, "role": "viewer" })).await;
        let viewer = v["token"].as_str().unwrap().to_string();

        let (c, v) = call(&app, "GET", "/api/snapshot", Some(&viewer), None, serde_json::json!(null)).await;
        assert_eq!((c, v["title"].as_str()), (StatusCode::OK, Some("MHB 1")));
        let (c, _) = call(&app, "POST", "/api/command", Some(&viewer), None, serde_json::json!({ "cmd": "next" })).await;
        assert_eq!(c, StatusCode::FORBIDDEN, "read-only cannot control");
        let (c, _) = call(&app, "POST", "/api/command", Some(&op), None, serde_json::json!({ "cmd": "show", "index": 2 })).await;
        assert_eq!(c, StatusCode::OK);
        let (c, _) = call(&app, "POST", "/api/command", Some(&op), None, serde_json::json!({ "cmd": "next" })).await;
        assert_eq!(c, StatusCode::TOO_MANY_REQUESTS, "two presses within 150 ms");
        tokio::time::sleep(MIN_GAP).await;
        call(&app, "POST", "/api/command", Some(&op), None, serde_json::json!({ "cmd": "blank" })).await;
        tokio::time::sleep(MIN_GAP).await;
        let (c, v) = call(&app, "POST", "/api/command", Some(&op), None, serde_json::json!({ "cmd": "next" })).await;
        assert_eq!(c, StatusCode::CONFLICT, "the desktop's own rules still apply");
        assert!(v["error"].as_str().unwrap().contains("Resume"));
        assert_eq!(*fake.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner), vec![Command::Show { index: 2 }, Command::Blank]);
        let log = r.log();
        assert!(log.iter().any(|l| l.device == "Kofi's phone" && l.action == "show 3" && l.ok));
        assert!(log.iter().any(|l| !l.ok && l.action.starts_with("wrong PIN")));

        r.revoke_all();
        let (c, _) = call(&app, "GET", "/api/snapshot", Some(&op), None, serde_json::json!(null)).await;
        assert_eq!(c, StatusCode::UNAUTHORIZED, "End of service signs every phone out");
    }

    #[tokio::test]
    async fn propresenter_api_for_button_boxes_set_up_for_propresenter() {
        let (r, fake, app) = app();
        let (c, _) = call(&app, "GET", "/v1/trigger/next", None, None, serde_json::json!(null)).await;
        assert_eq!(c, StatusCode::FORBIDDEN, "switched off until chosen");
        r.set_pp_api(true);
        for (path, code) in [
            ("/v1/trigger/next", StatusCode::NO_CONTENT),
            ("/v1/presentation/active/previous/trigger", StatusCode::NO_CONTENT),
            ("/v1/presentation/focused/3/trigger", StatusCode::NO_CONTENT),
            ("/v1/clear/layer/props", StatusCode::NO_CONTENT),
            ("/v1/clear/layer/video_input", StatusCode::NO_CONTENT),
            ("/v1/clear/group/End%20of%20worship/trigger", StatusCode::NO_CONTENT),
            ("/v1/look/Stream%20the%20video/trigger", StatusCode::NO_CONTENT),
            ("/v1/macro/4/trigger", StatusCode::NO_CONTENT),
            ("/v1/clear/layer/everything", StatusCode::NOT_FOUND),
            ("/v1/presentation/other/next/trigger", StatusCode::NOT_FOUND),
        ] {
            let (c, _) = call(&app, "GET", path, None, None, serde_json::json!(null)).await;
            assert_eq!(c, code, "{path}");
        }
        assert_eq!(
            *fake.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner),
            vec![
                Command::Next,
                Command::Previous,
                Command::Show { index: 3 },
                Command::ClearLayer { layer: "props".into() },
                Command::ClearLayer { layer: "media".into() },
                Command::ClearGroup { id: "End of worship".into() },
                Command::Look { id: "Stream the video".into() },
                Command::Macro { id: 4 },
            ]
        );
        let (c, v) = call(&app, "GET", "/v1/version", None, None, serde_json::json!(null)).await;
        assert_eq!((c, v["api_version"].as_str()), (StatusCode::OK, Some("v1")));
        // a web page in a browser on this network cannot move the screens
        let req = axum::http::Request::builder().uri("/v1/trigger/next").header("sec-fetch-site", "cross-site").body(axum::body::Body::empty()).unwrap();
        let res = tower::ServiceExt::oneshot(app.clone(), req).await.unwrap();
        assert_eq!(res.status(), StatusCode::FORBIDDEN);
        // a device outside the church's network is refused even when switched on
        let outside = r.router().layer(MockConnectInfo(SocketAddr::from(([8, 8, 8, 8], 5555))));
        let (c, _) = call(&outside, "GET", "/v1/trigger/next", None, None, serde_json::json!(null)).await;
        assert_eq!(c, StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn button_boxes_need_the_control_key() {
        let (r, fake, app) = app();
        let (c, _) = call(&app, "POST", "/api/v1/next?key=anything", None, None, serde_json::json!({})).await;
        assert_eq!(c, StatusCode::FORBIDDEN, "switched off until a key is made");
        r.set_control_key(Some("k3y-for-the-media-desk-0001".into()));
        let (c, _) = call(&app, "POST", "/api/v1/next?key=wrong", None, None, serde_json::json!({})).await;
        assert_eq!(c, StatusCode::UNAUTHORIZED);
        assert!(fake.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_empty(), "a wrong key does nothing");
        for path in ["/api/v1/next", "/api/v1/go-live", "/api/v1/blank", "/api/v1/item/3", "/api/v1/squeeze/2", "/api/v1/squeeze-off", "/api/v1/title/4/2", "/api/v1/score/4/1/2/down", "/api/v1/title-off", "/api/v1/camera/2", "/api/v1/layout/1", "/api/v1/camera-off"] {
            let (c, _) = call(&app, "POST", &format!("{path}?key=k3y-for-the-media-desk-0001"), None, None, serde_json::json!({})).await;
            assert_eq!(c, StatusCode::OK, "{path}");
        }
        assert_eq!(*fake.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner), vec![Command::Next, Command::GoLivePreview, Command::Blank, Command::GoLiveItem { index: 2, slide: 0 }, Command::Squeeze { id: Some(2) }, Command::Squeeze { id: None }, Command::Title { id: Some(4), row: 1 }, Command::Score { id: 4, row: 0, field: 1, by: Some(-1), to: None }, Command::Title { id: None, row: 0 }, Command::CameraAt { kind: "camera".into(), place: 2 }, Command::CameraAt { kind: "layout".into(), place: 1 }, Command::Camera { source: None, how: None }], "item/3 counts from 1");
        let (c, _) = call(&app, "POST", "/api/v1/explode?key=k3y-for-the-media-desk-0001", None, None, serde_json::json!({})).await;
        assert_eq!(c, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn preacher_sends_notes_but_cannot_drive() {
        let (r, fake, app) = app();
        let (_, v) = call(&app, "POST", "/api/join", None, None, serde_json::json!({ "pin": r.pin(), "role": "preacher", "device": "Pastor" })).await;
        let t = v["token"].as_str().unwrap().to_string();
        let (c, _) = call(&app, "POST", "/api/note", Some(&t), None, serde_json::json!({ "text": "Point 1: God is faithful" })).await;
        assert_eq!(c, StatusCode::OK);
        let (c, _) = call(&app, "POST", "/api/note", Some(&t), None, serde_json::json!({ "text": "again" })).await;
        assert_eq!(c, StatusCode::TOO_MANY_REQUESTS, "two notes within 2 s");
        let (c, _) = call(&app, "POST", "/api/command", Some(&t), None, serde_json::json!({ "cmd": "next" })).await;
        assert_eq!(c, StatusCode::FORBIDDEN, "notes only, no driving the screens");
        assert_eq!(fake.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner).len(), 1);
    }

    #[tokio::test]
    async fn wrong_pins_lock_out_and_foreign_pages_are_refused() {
        let (r, _f, app) = app();
        for _ in 0..MAX_FAILURES {
            call(&app, "POST", "/api/join", None, None, serde_json::json!({ "pin": "1", "role": "operator" })).await;
        }
        let (c, _) = call(&app, "POST", "/api/join", None, None, serde_json::json!({ "pin": r.pin(), "role": "operator" })).await;
        assert_eq!(c, StatusCode::TOO_MANY_REQUESTS, "even the right PIN waits after 5 wrong ones");
        let (c, _) = call(&app, "POST", "/api/join", None, Some("http://evil.example"), serde_json::json!({ "pin": r.pin(), "role": "operator" })).await;
        assert_eq!(c, StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn guessing_from_many_addresses_is_paused() {
        let fake = Arc::new(Fake(Mutex::new(vec![])));
        let r = Remote::new(fake);
        for n in 0..MAX_FAILURES_ALL {
            let app = r.router().layer(MockConnectInfo(SocketAddr::from(([10, 0, 0, n as u8 + 1], 5555))));
            call(&app, "POST", "/api/join", None, None, serde_json::json!({ "pin": "999999x", "role": "operator" })).await;
        }
        let app = r.router().layer(MockConnectInfo(SocketAddr::from(([10, 0, 1, 1], 5555))));
        let (c, _) = call(&app, "POST", "/api/join", None, None, serde_json::json!({ "pin": r.pin(), "role": "operator" })).await;
        assert_eq!(c, StatusCode::TOO_MANY_REQUESTS);
        assert!(same_secret("123456", "123456") && !same_secret("123456", "123457") && !same_secret("12345", "123456"));
    }

    #[test]
    fn pins_and_qr() {
        let r = Remote::new(Arc::new(Fake(Mutex::new(vec![]))));
        let a = r.pin();
        assert_eq!(a.len(), 6);
        assert!(a.chars().all(|c| c.is_ascii_digit()));
        let svg = qr_svg("http://192.168.1.10:7300/");
        assert!(svg.starts_with("<?xml") || svg.contains("<svg"));
    }
}
