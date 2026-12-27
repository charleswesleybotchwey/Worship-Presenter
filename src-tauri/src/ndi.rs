//! NDI sending. Any screen can be sent as an NDI stream instead of to a monitor
//! (Settings, Screens and outputs, Output monitor: NDI Stream). The source is named after
//! the screen. On Windows the real output page is drawn in a window off the desktop and
//! captured (Windows.Graphics.Capture); a lower third is drawn on pure green, which the
//! core keys to transparency. The built-in renderer is the fallback, and what runs on
//! other systems. A test pattern needs no capture at all.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use wp_core::ndi::pump::{self, Slot, Stats};
use wp_core::ndi::sdk::Runtime;

pub struct Job {
    pub name: String,
    pub stop: Arc<AtomicBool>,
    pub stats: Arc<Stats>,
    /// What is being sent (the stream monitor shows it).
    pub slot: Arc<Slot>,
    pub started: Instant,
    pub fps: u32,
    /// The NDI sender, shared by the video pump and the sound thread.
    pub sender: Arc<wp_core::ndi::sdk::Sender>,
    /// Set while the computer's sound is sent with this source.
    pub audio: Option<Arc<AtomicBool>>,
    /// The threads sending the frames, and drawing them (the built-in renderer).
    pub pump: Option<std::thread::JoinHandle<()>>,
    pub drawer: Option<std::thread::JoinHandle<()>>,
    /// The picture comes from an output page in a window (not the built-in renderer).
    pub page: bool,
    pub drawn: Instant,
    #[cfg(windows)]
    pub capture: Option<capture::Running>,
}

#[derive(Default)]
pub struct Ndi {
    runtime: Mutex<Option<Arc<Runtime>>>,
    pub jobs: Mutex<HashMap<String, Job>>,
    /// Held while a screen's stream is started, stopped or restarted: one at a time.
    pub switching: Mutex<()>,
    /// The screens to be sent, by role; the watchdog keeps them going.
    pub wanted: Mutex<HashMap<String, Want>>,
}

/// A screen the operator wants sent over NDI, and how that is going.
pub struct Want {
    /// Why it is not being sent now, in the operator's words.
    pub problem: Option<String>,
    fails: u32,
    next: Instant,
}

/// What of a stream has stopped: everything, or only the drawing of its picture (the
/// source then stays on the network with its last picture while it is drawn again).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Lost {
    Sender,
    Picture,
}

/// How a stream is doing.
#[derive(Debug, Clone, Copy, Default)]
pub struct Health {
    pub sending: bool,
    /// The capture or the built-in renderer ended by itself.
    pub draw_ended: bool,
    pub page: bool,
    pub window: bool,
    /// Seconds since the page last answered (None: not since it was made).
    pub answered: Option<f32>,
    pub drawn_secs: f32,
}

/// Whether a stream needs help. A page answers about once a second; it gets half a minute
/// to load, and 8 seconds of silence once it has answered.
pub fn lost(h: &Health) -> Option<Lost> {
    if !h.sending {
        return Some(Lost::Sender);
    }
    let silent = match h.answered {
        Some(s) => s > 8.0,
        None => h.drawn_secs > 30.0,
    };
    (h.draw_ended || (h.page && (!h.window || silent))).then_some(Lost::Picture)
}

/// Seconds before the next try: 5, 10, 20… and at most two minutes, so that a computer that
/// cannot send does not spend the service trying.
pub fn wait_secs(fails: u32) -> u64 {
    (5u64 << fails.min(5)).min(120)
}

/// `want`, or "want 2", "want 3"… when another stream has it (names ignore case).
pub fn free_name(want: &str, taken: &[String]) -> String {
    let used = |n: &str| taken.iter().any(|t| t.to_lowercase() == n.to_lowercase());
    let want = want.trim();
    if !used(want) {
        return want.to_string();
    }
    (2..).map(|i| format!("{want} {i}")).find(|n| !used(n)).unwrap_or_default()
}

impl Ndi {
    pub fn runtime(&self) -> Result<Arc<Runtime>, String> {
        let mut r = self.runtime.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(rt) = r.as_ref() {
            return Ok(rt.clone());
        }
        let rt = Arc::new(Runtime::load()?);
        *r = Some(rt.clone());
        Ok(rt)
    }

    /// Starts the pump for a source; returns the slot frames should be put into.
    /// Restarting a source keeps its name: the old one is let go first.
    pub fn start_pump(&self, key: &str, name: &str, fps: u32) -> Result<(Arc<Slot>, Arc<Stats>, Arc<AtomicBool>), String> {
        self.stop(key);
        let rt = self.runtime()?;
        let mut taken: Vec<String> = self.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).values().map(|j| j.name.clone()).collect();
        let want = name;
        let mut name = free_name(want, &taken);
        // NDI refuses a name still in use on this computer (another program, or a copy of
        // this app closing): wait a moment for it, then take the next free one
        let mut tries = 0;
        let sender = loop {
            match rt.sender(&name, None) {
                Ok(s) => break Arc::new(s),
                Err(e) if tries >= 14 => return Err(e),
                Err(_) if tries < 10 => std::thread::sleep(std::time::Duration::from_millis(200)),
                Err(_) => {
                    taken.push(name);
                    name = free_name(want, &taken);
                }
            }
            tries += 1;
        };
        let name = name.as_str();
        let slot = Arc::new(Slot::default());
        let stats = Arc::new(Stats::default());
        let stop = Arc::new(AtomicBool::new(false));
        let (s, st, sp, snd) = (slot.clone(), stats.clone(), stop.clone(), sender.clone());
        let pump = std::thread::Builder::new()
            .name(format!("ndi-{key}"))
            .spawn(move || pump::run(Box::new(snd), s, st, fps, sp))
            .map_err(|e| e.to_string())?;
        self.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(
            key.to_string(),
            Job {
                name: name.to_string(),
                stop: stop.clone(),
                stats: stats.clone(),
                slot: slot.clone(),
                started: Instant::now(),
                fps,
                sender,
                audio: None,
                pump: Some(pump),
                drawer: None,
                page: false,
                drawn: Instant::now(),
                #[cfg(windows)]
                capture: None,
            },
        );
        Ok((slot, stats, stop))
    }

    /// Stops a source and waits until it has left the network, so that it can start again
    /// at once under the same name. (The threads sending its picture and sound finish
    /// their frame first; NDI holds the name until then.)
    pub fn stop(&self, key: &str) {
        let job = self.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(key);
        let Some(job) = job else { return };
        job.stop.store(true, Ordering::Relaxed);
        if let Some(a) = &job.audio {
            a.store(true, Ordering::Relaxed);
        }
        #[cfg(windows)]
        if let Some(c) = job.capture {
            c.stop();
        }
        let left = Arc::downgrade(&job.sender);
        drop(job.sender);
        let t = Instant::now();
        while left.strong_count() > 0 && t.elapsed().as_secs() < 5 {
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
    }

    /// Notes how a try to send a screen went, and when the next may be.
    pub fn note(&self, role: &str, problem: Option<String>) {
        let mut w = self.wanted.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let x = w.entry(role.to_string()).or_insert(Want { problem: None, fails: 0, next: Instant::now() });
        // where it looked for the NDI Runtime is for the log, not for the operator
        x.problem = problem.map(|p| p.split(" (Looked in").next().unwrap_or_default().to_string());
        x.next = Instant::now() + std::time::Duration::from_secs(wait_secs(x.fails));
        x.fails += 1;
    }

    /// The screens that may be helped now.
    pub fn due(&self) -> Vec<String> {
        let w = self.wanted.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        w.iter().filter(|(_, x)| Instant::now() >= x.next).map(|(r, _)| r.clone()).collect()
    }

    /// It has been well for a while: a later fault is helped at once again.
    pub fn well(&self, role: &str) {
        if let Some(x) = self.wanted.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get_mut(role) {
            x.fails = 0;
        }
    }

    pub fn wants(&self, role: &str) -> bool {
        self.wanted.lock().unwrap_or_else(std::sync::PoisonError::into_inner).contains_key(role)
    }

    /// How a source is doing; what only the app knows (its window, its page's answers) is
    /// passed in.
    pub fn health(&self, key: &str, window: bool, answered: Option<f32>) -> Health {
        let jobs = self.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let Some(j) = jobs.get(key) else { return Health::default() };
        let ended = |t: &Option<std::thread::JoinHandle<()>>| t.as_ref().is_some_and(|t| t.is_finished());
        #[cfg(windows)]
        let capture_ended = j.capture.as_ref().is_some_and(|c| c.ended());
        #[cfg(not(windows))]
        let capture_ended = false;
        Health { sending: !ended(&j.pump), draw_ended: capture_ended || ended(&j.drawer), page: j.page, window, answered, drawn_secs: j.drawn.elapsed().as_secs_f32() }
    }

    /// The name a source is really sent under now.
    pub fn name_of(&self, key: &str) -> Option<String> {
        self.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(key).map(|j| j.name.clone())
    }

    /// Sends this computer's sound with a source, or stops it; the picture is untouched.
    pub fn sound(&self, key: &str, on: bool) -> Result<(), String> {
        let sender = {
            let mut jobs = self.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            let Some(job) = jobs.get_mut(key) else { return Ok(()) };
            if on == job.audio.is_some() {
                return Ok(());
            }
            if let Some(a) = job.audio.take() {
                a.store(true, Ordering::Relaxed);
            }
            job.sender.clone()
        };
        if on {
            let stop = start_audio(sender)?;
            match self.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get_mut(key) {
                Some(job) => job.audio = Some(stop),
                None => stop.store(true, Ordering::Relaxed),
            }
        }
        Ok(())
    }
}

/// A frame being sent, as a small JPEG for the stream monitor: at most `max_w` wide, its
/// see-through parts over a grey checkerboard (as picture editors show them).
pub fn preview_jpeg(f: &pump::Frame, max_w: usize) -> Vec<u8> {
    let (fw, fh) = (f.width as usize, f.height as usize);
    if fw == 0 || fh == 0 || f.data.len() < fw * fh * 4 {
        return vec![];
    }
    let step = fw.div_ceil(max_w).max(1);
    let (w, h) = ((fw / step).max(1), (fh / step).max(1));
    let mut rgb = Vec::with_capacity(w * h * 3);
    for y in 0..h {
        for x in 0..w {
            let i = ((y * step) * fw + x * step) * 4;
            let a = f.data[i + 3] as u32;
            let back = if (x / 10 + y / 10) % 2 == 0 { 58 } else { 82 };
            for c in [2, 1, 0] {
                rgb.push(((f.data[i + c] as u32 * a + back * (255 - a)) / 255) as u8);
            }
        }
    }
    let mut out = Vec::new();
    let _ = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 80).encode(&rgb, w as u32, h as u32, image::ExtendedColorType::Rgb8);
    out
}

/// What "Test NDI" found out, before it is put into words.
#[derive(Debug, Default, Clone)]
pub struct TestFacts {
    /// The test source was seen on the network by this computer.
    pub found: bool,
    /// Pictures that came back in a second, and whether they moved.
    pub per_second: f64,
    pub moving: bool,
    /// The app's own NDI outputs: name, receivers now.
    pub outputs: Vec<(String, u64)>,
}

pub const TEST_NAME: &str = "Worship Presenter Test";
/// The test picture stays up this long, so it can be looked for in OBS or vMix.
const TEST_SECONDS: u64 = 90;

/// The test's answers in the operator's words: (id, label, "ok" | "warn" | "bad", detail).
pub fn test_report(f: &TestFacts) -> Vec<(String, String, &'static str, String)> {
    let mut v = vec![];
    let mut add = |id: &str, label: &str, status, detail: String| v.push((id.to_string(), label.to_string(), status, detail));
    if !f.found {
        add("found", "Seen on the network", "bad", "The test picture was sent, but this computer cannot see it. Windows Firewall or a VPN is probably in the way: allow Worship Presenter on private networks, or switch the VPN off, then test again.".into());
        return v;
    }
    add("found", "Seen on the network", "ok", format!("“{TEST_NAME}” shows up as an NDI source."));
    let n = f.per_second.round();
    if f.per_second < 1.0 || !f.moving {
        add("picture", "Picture comes back", "bad", "The source is seen, but its picture does not arrive. A firewall or a VPN is probably stopping the video: allow Worship Presenter on private networks, then test again.".into());
        return v;
    }
    if f.per_second < 20.0 {
        add("picture", "Picture comes back", "warn", format!("The picture arrives, but only {n} of 30 times a second. This computer is busy: close other programs, or use fewer NDI outputs."));
    } else {
        add("picture", "Picture comes back", "ok", format!("Moving smoothly, {n} pictures a second."));
    }
    add("other", "In OBS or vMix", "ok", format!("Choose “{TEST_NAME}” there now: it stays on for {TEST_SECONDS} seconds. On another computer it must be on the same network."));
    if f.outputs.is_empty() {
        add("outputs", "Your own NDI outputs", "warn", "None is being sent now. To send a screen, set its Output monitor to NDI Stream in Settings, Screens and outputs.".into());
    }
    for (i, (name, receivers)) in f.outputs.iter().enumerate() {
        match receivers {
            0 => add(&format!("out-{i}"), name, "warn", "Being sent, but nothing is receiving it. In OBS or vMix, add an NDI source and choose this name.".into()),
            n => add(&format!("out-{i}"), name, "ok", format!("Being received by {n} program{}.", if *n == 1 { "" } else { "s" })),
        }
    }
    v
}

/// Sends the test picture, looks for it on the network and receives it back on this
/// computer. Takes a few seconds; the picture stays up for a while after.
pub fn test_facts(ndi: &Ndi) -> Result<TestFacts, String> {
    let rt = ndi.runtime()?;
    let outputs = ndi.jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().filter(|(k, j)| *k != "test" && !j.stop.load(Ordering::Relaxed)).map(|(_, j)| (j.name.clone(), j.stats.connections.load(Ordering::Relaxed))).collect();
    let mut facts = TestFacts { outputs, ..TestFacts::default() };
    let (slot, _, stop) = ndi.start_pump("test", TEST_NAME, 30)?;
    run_test_pattern(slot, stop, TEST_SECONDS);
    // sources are named "COMPUTER (Name)"
    let ending = format!("({TEST_NAME})");
    let host = std::env::var("COMPUTERNAME").unwrap_or_default().to_uppercase();
    let t = Instant::now();
    let source = loop {
        let seen: Vec<_> = rt.find_sources(None, 1000).into_iter().filter(|s| s.name.ends_with(&ending)).collect();
        // this computer's own, should another one be testing too
        if let Some(s) = seen.iter().find(|s| !host.is_empty() && s.name.to_uppercase().starts_with(&host)).or(seen.first()) {
            break s.clone();
        }
        if t.elapsed().as_secs() >= 8 {
            return Ok(facts);
        }
    };
    facts.found = true;
    let rx = rt.receiver(&source)?;
    let t = Instant::now();
    let first = loop {
        match rx.next_picture(500) {
            Some(p) => break p,
            None if t.elapsed().as_secs() >= 6 => return Ok(facts),
            None => {}
        }
    };
    // counted after a moment: a source nobody watches starts at one picture a second
    let settle = Instant::now();
    while settle.elapsed().as_millis() < 1500 {
        rx.next_picture(200);
    }
    let (t, mut n) = (Instant::now(), 0u32);
    while t.elapsed().as_millis() < 2000 {
        if let Some(p) = rx.next_picture(200) {
            n += 1;
            facts.moving |= p.data != first.data;
        }
    }
    facts.per_second = n as f64 / t.elapsed().as_secs_f64();
    Ok(facts)
}

/// A moving test pattern for checking OBS/vMix reception, for `seconds`.
pub fn run_test_pattern(slot: Arc<Slot>, stop: Arc<AtomicBool>, seconds: u64) {
    std::thread::spawn(move || {
        let t = Instant::now();
        let mut n = 0u64;
        while !stop.load(Ordering::Relaxed) && t.elapsed().as_secs() < seconds {
            slot.put(pump::test_pattern(1280, 720, n));
            n += 1;
            std::thread::sleep(std::time::Duration::from_millis(33));
        }
        stop.store(true, Ordering::Relaxed);
    });
}

#[cfg(windows)]
pub mod capture {
    use std::ffi::c_void;
    use std::sync::atomic::Ordering;
    use std::sync::Arc;
    use std::time::Instant;
    use windows_capture::capture::{CaptureControl, Context, GraphicsCaptureApiHandler};
    use windows_capture::frame::Frame as WFrame;
    use windows_capture::graphics_capture_api::InternalCaptureControl;
    use windows_capture::settings::{ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings, MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings};
    use windows_capture::window::Window;
    use wp_core::ndi::key;
    use wp_core::ndi::pump::{Frame, Slot, Stats};

    pub struct Flags {
        pub slot: Arc<Slot>,
        pub stats: Arc<Stats>,
        /// true: background is the green key colour; false: keep it opaque
        pub key: bool,
        /// a picture or video fills the frame: send it solid, not keyed
        pub solid: Arc<std::sync::atomic::AtomicBool>,
    }

    pub struct Handler {
        f: Flags,
        scratch: Vec<u8>,
    }

    impl GraphicsCaptureApiHandler for Handler {
        type Flags = Flags;
        type Error = String;

        fn new(ctx: Context<Self::Flags>) -> Result<Self, Self::Error> {
            Ok(Self { f: ctx.flags, scratch: Vec::new() })
        }

        fn on_frame_arrived(&mut self, frame: &mut WFrame, _control: InternalCaptureControl) -> Result<(), Self::Error> {
            let t = Instant::now();
            let fb = frame.buffer().map_err(|e| format!("{e:?}"))?;
            let (width, height) = (fb.width(), fb.height());
            let mut data = fb.as_nopadding_buffer(&mut self.scratch).to_vec();
            key::finish_frame(&mut data, self.f.key, self.f.solid.load(Ordering::Relaxed));
            self.f.slot.put(Frame { width, height, data, fade_ms: 0 });
            self.f.stats.captured.fetch_add(1, Ordering::Relaxed);
            self.f.stats.process_us.store(t.elapsed().as_micros() as u64, Ordering::Relaxed);
            Ok(())
        }
    }

    pub struct Running(CaptureControl<Handler, String>);

    impl Running {
        pub fn stop(self) {
            let _ = self.0.stop();
        }
        /// The window was closed, or the graphics card gave up.
        pub fn ended(&self) -> bool {
            self.0.is_finished()
        }
    }

    /// Captures one window (by its HWND) into the slot.
    pub fn start(hwnd: *mut c_void, slot: Arc<Slot>, stats: Arc<Stats>, key: bool, solid: Arc<std::sync::atomic::AtomicBool>) -> Result<Running, String> {
        let settings = Settings::new(
            Window::from_raw_hwnd(hwnd),
            CursorCaptureSettings::WithoutCursor,
            DrawBorderSettings::WithoutBorder,
            SecondaryWindowSettings::Default,
            MinimumUpdateIntervalSettings::Default,
            DirtyRegionSettings::Default,
            ColorFormat::Bgra8,
            Flags { slot, stats, key, solid },
        );
        Handler::start_free_threaded(settings).map(Running).map_err(|e| format!("Window capture could not start: {e:?}"))
    }
}

/// The built-in renderer for an output sent as an NDI stream (EasyWorship's "NDI Stream"
/// output monitor). A lower third draws the lower-third theme; with its media layer on it
/// sends the live picture, video or announcement full frame too. A full screen draws
/// everything. Videos move when FFmpeg is installed (else their picture is sent).
#[allow(clippy::too_many_arguments)]
pub fn run_builtin_as(app: tauri::AppHandle, slot: Arc<Slot>, stats: Arc<Stats>, stop: Arc<AtomicBool>, role: String, lower: bool, width: u32, height: u32, fps: u32) -> Option<std::thread::JoinHandle<()>> {
    use tauri::Manager;
    std::thread::Builder::new()
        .name("ndi-render".into())
        .spawn(move || {
            let mut r = wp_render::Renderer::new();
            let mut last = String::new();
            let mut last_at = Instant::now();
            let mut player = crate::ndi_video::Player::default();
            let mut seen = 0u64;
            let mut overlay: Option<Vec<u8>> = None;
            let mut fade_next = 0u32;
            let size = (width * height * 4) as usize;
            // a title over everything: its picture, what it shows, and whether the words step aside
            let mut title: Option<(String, Vec<u8>, bool)> = None;
            let lay = |data: Vec<u8>, title: &Option<(String, Vec<u8>, bool)>| match title {
                Some((_, over, aside)) => {
                    let part = |bgra: Vec<u8>| wp_render::Part { x: 0, y: 0, w: width, h: height, bgra, opacity: 1.0 };
                    let under = if *aside && lower { vec![0u8; size] } else { data };
                    wp_render::compose(width, height, "#00000000", &[part(under), part(over.clone())])
                }
                None => data,
            };
            while !stop.load(Ordering::Relaxed) {
                let Some(st) = app.try_state::<crate::AppState>() else { break };
                let was = title.as_ref().map(|t| t.0.clone()).unwrap_or_default();
                match crate::title_frame(&st, &role, &mut r, width, height, &was) {
                    Some((_, None, _)) => {}
                    Some((sig, Some(px), aside)) => (title, last) = (Some((sig, px, aside)), String::new()),
                    None if title.is_some() => (title, last) = (None, String::new()),
                    None => {}
                }
                // a screen canvas: its views, drawn here
                if let Some(frame) = crate::canvas_frame(&st, &role, &mut r, width, height, &last) {
                    player.want(None);
                    if let Some((data, sig)) = frame {
                        let before = |s: &str| s.rsplit_once('\u{1}').map(|(a, _)| a.to_string()).unwrap_or_default();
                        let fade_ms = if last.is_empty() || before(&last) == before(&sig) { 0 } else { 300 };
                        slot.put(pump::Frame { width, height, data: lay(data, &title), fade_ms });
                        stats.captured.fetch_add(1, Ordering::Relaxed);
                        last = sig;
                    }
                    drop(st);
                    std::thread::sleep(std::time::Duration::from_millis(50));
                    continue;
                }
                let media = lower && crate::lower_shows_media(&st, &role);
                let (content, theme, sig, clock) = if !lower || media { crate::full_content(&st, &role) } else { crate::ndi_content(&st, &role) };
                // the operator's transition (Live → Transition) before the theme's own
                let chosen = st.live.lock().unwrap_or_else(std::sync::PoisonError::into_inner).transition.clone();
                let (kind, ms) = match &chosen {
                    Some(t) => (Some(t.kind.as_str()), t.ms as u64),
                    None => (theme["transition"]["kind"].as_str(), theme["transition"]["ms"].as_u64().unwrap_or(300)),
                };
                let fade = if kind != Some("cut") { ms.min(1500) as u32 } else { 0 };
                // a moving video: FFmpeg's frames, with any message drawn over them
                let video = if !lower || media { crate::ndi_video_spec(&app, &st, &role, width, height, fps) } else { None };
                player.want(video);
                if player.active() {
                    if sig != last {
                        let mut t = theme.clone();
                        t["background"] = serde_json::json!({ "kind": "transparent" });
                        let o = r.render(&t, &content, width, height, &st.profile_dir().join("media"));
                        overlay = o.chunks_exact(4).any(|p| p[3] != 0).then_some(o);
                        fade_next = if last.is_empty() { 0 } else { fade };
                        last = sig;
                    }
                    drop(st);
                    // the frames are passed on as they come (looked for every 5 ms); what is
                    // live is read again only every 50 ms, as for still slides, so the
                    // database is left free for the operator
                    for _ in 0..10 {
                        let n = player.latest.count.load(Ordering::Relaxed);
                        if n != seen {
                            seen = n;
                            let mut data = player.latest.frame.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
                            if data.len() == size {
                                if let Some(o) = &overlay {
                                    crate::ndi_video::over(&mut data, o);
                                }
                                if let Some((_, o, _)) = &title {
                                    crate::ndi_video::over(&mut data, o);
                                }
                                slot.put(pump::Frame { width, height, data, fade_ms: std::mem::take(&mut fade_next) });
                                stats.captured.fetch_add(1, Ordering::Relaxed);
                            }
                        }
                        if stop.load(Ordering::Relaxed) {
                            break;
                        }
                        std::thread::sleep(std::time::Duration::from_millis(5));
                    }
                    continue;
                }
                if sig != last || (clock && last_at.elapsed().as_secs() >= 1) {
                    let t = Instant::now();
                    let data = r.render(&theme, &content, width, height, &st.profile_dir().join("media"));
                    // a new slide fades in as the theme says ("cut": at once); the clock's
                    // ticks do not fade
                    let fade_ms = if sig != last { fade } else { 0 };
                    let data = if media { lay(data, &title.clone().map(|t| (t.0, t.1, false))) } else { lay(data, &title) };
                    slot.put(pump::Frame { width, height, data, fade_ms });
                    stats.captured.fetch_add(1, Ordering::Relaxed);
                    stats.process_us.store(t.elapsed().as_micros() as u64, Ordering::Relaxed);
                    last = sig;
                    last_at = Instant::now();
                }
                drop(st);
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
        })
        .ok()
}

/// Sends what this computer plays (music, video sound, everything heard from its
/// speakers) with an NDI source. Windows records it as "loopback" from the default
/// sound output; the sound keeps playing in the room as before.
pub fn start_audio(sender: Arc<wp_core::ndi::sdk::Sender>) -> Result<Arc<AtomicBool>, String> {
    let stop = Arc::new(AtomicBool::new(false));
    let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let s2 = stop.clone();
    std::thread::Builder::new()
        .name("ndi-audio".into())
        .spawn(move || {
            use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
            let open = || -> Result<(cpal::Stream, std::sync::mpsc::Receiver<Vec<f32>>, u32, u32), String> {
                if !cfg!(windows) {
                    return Err("Sending the computer's sound over NDI works on Windows.".into());
                }
                let host = cpal::default_host();
                let dev = host.default_output_device().ok_or("This computer has no sound output to send.")?;
                let cfg = dev.default_output_config().map_err(|e| format!("The sound output cannot be recorded ({e})."))?;
                let (rate, channels) = (cfg.sample_rate(), cfg.channels() as u32);
                let (tx, rx) = std::sync::mpsc::sync_channel::<Vec<f32>>(64);
                let err = |e: cpal::Error| eprintln!("ndi audio: {e}");
                // an input stream on an output device records it (WASAPI loopback)
                let stream = match cfg.sample_format() {
                    cpal::SampleFormat::F32 => dev.build_input_stream::<f32, _, _>(cfg.config(), move |d: &[f32], _| drop(tx.try_send(d.to_vec())), err, None),
                    cpal::SampleFormat::I16 => dev.build_input_stream::<i16, _, _>(cfg.config(), move |d: &[i16], _| drop(tx.try_send(d.iter().map(|v| *v as f32 / 32768.0).collect())), err, None),
                    other => return Err(format!("The sound output's format ({other:?}) is not supported.")),
                }
                .map_err(|e| format!("The computer's sound could not be recorded ({e})."))?;
                stream.play().map_err(|e| format!("The computer's sound could not be recorded ({e})."))?;
                Ok((stream, rx, rate, channels))
            };
            match open() {
                Ok((stream, rx, rate, channels)) => {
                    let _ = ready_tx.send(Ok(()));
                    while !s2.load(Ordering::Relaxed) {
                        let Ok(chunk) = rx.recv_timeout(std::time::Duration::from_millis(200)) else { continue };
                        // interleaved (L R L R…) → planar (L L … R R …), as NDI wants
                        let n = chunk.len() / channels as usize;
                        let mut planar = vec![0f32; n * channels as usize];
                        for (i, v) in chunk.iter().enumerate() {
                            let (frame, ch) = (i / channels as usize, i % channels as usize);
                            if frame < n {
                                planar[ch * n + frame] = *v;
                            }
                        }
                        sender.send_audio(rate, channels, &planar);
                    }
                    drop(stream);
                }
                Err(e) => {
                    let _ = ready_tx.send(Err(e));
                }
            }
        })
        .map_err(|e| e.to_string())?;
    ready_rx.recv().map_err(|_| "The sound thread stopped.".to_string())??;
    Ok(stop)
}

// ---------- NDI sources as inputs ----------

/// One NDI source being received: the newest picture, encoded on demand for screens.
pub struct Input {
    latest: Mutex<Option<(u64, wp_core::ndi::sdk::Picture)>>,
    jpeg: Mutex<Option<(u64, Vec<u8>)>>,
    asked: Mutex<Instant>,
    stop: AtomicBool,
}

#[derive(Default)]
pub struct Inputs {
    pub map: Mutex<HashMap<String, Arc<Input>>>,
}

impl Inputs {
    /// The newest picture of `name` as JPEG (at most 1280 wide); starts receiving the
    /// source on first use and stops it 10 s after screens stop asking.
    pub fn frame(&self, ndi: &Ndi, name: &str, url: &str) -> Option<Vec<u8>> {
        let input = {
            let mut map = self.map.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            if let Some(i) = map.get(name).filter(|i| !i.stop.load(Ordering::Relaxed)) {
                i.clone()
            } else {
                let rt = ndi.runtime().ok()?;
                let rx = rt.receiver(&wp_core::ndi::sdk::Source { name: name.to_string(), url: url.to_string() }).ok()?;
                let input = Arc::new(Input { latest: Mutex::new(None), jpeg: Mutex::new(None), asked: Mutex::new(Instant::now()), stop: AtomicBool::new(false) });
                let me = input.clone();
                std::thread::Builder::new()
                    .name("ndi-input".into())
                    .spawn(move || {
                        let mut seq = 0u64;
                        while !me.stop.load(Ordering::Relaxed) {
                            if me.asked.lock().unwrap_or_else(std::sync::PoisonError::into_inner).elapsed().as_secs() > 10 {
                                me.stop.store(true, Ordering::Relaxed);
                                break;
                            }
                            if let Some(p) = rx.next_picture(200) {
                                seq += 1;
                                *me.latest.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some((seq, p));
                            }
                        }
                    })
                    .ok()?;
                map.insert(name.to_string(), input.clone());
                input
            }
        };
        *input.asked.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Instant::now();
        // wait briefly for the first picture of a new connection
        for _ in 0..20 {
            if input.latest.lock().unwrap_or_else(std::sync::PoisonError::into_inner).is_some() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        let latest = input.latest.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let (seq, pic) = latest.as_ref()?;
        if let Some((s, j)) = input.jpeg.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref() {
            if s == seq {
                return Some(j.clone());
            }
        }
        let jpeg = to_jpeg(pic);
        *input.jpeg.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some((*seq, jpeg.clone()));
        Some(jpeg)
    }
}

/// BGRA picture → JPEG, scaled down to at most 1280 pixels wide.
pub fn to_jpeg(p: &wp_core::ndi::sdk::Picture) -> Vec<u8> {
    let step = (p.width as usize).div_ceil(1280).max(1);
    let (w, h) = (p.width as usize / step, p.height as usize / step);
    let mut rgb = Vec::with_capacity(w * h * 3);
    for y in 0..h {
        for x in 0..w {
            let i = ((y * step) * p.width as usize + x * step) * 4;
            rgb.extend_from_slice(&[p.data[i + 2], p.data[i + 1], p.data[i]]);
        }
    }
    let mut out = Vec::new();
    let _ = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 82).encode(&rgb, w as u32, h as u32, image::ExtendedColorType::Rgb8);
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn jpeg_of_a_received_picture_is_scaled_and_valid() {
        let p = wp_core::ndi::sdk::Picture { width: 1920, height: 1080, data: vec![128u8; 1920 * 1080 * 4] };
        let j = super::to_jpeg(&p);
        assert!(j.starts_with(&[0xFF, 0xD8]), "a JPEG");
        let img = image::load_from_memory(&j).unwrap();
        assert_eq!((img.width(), img.height()), (960, 540), "at most 1280 wide");
    }

    #[test]
    fn the_monitor_picture_shows_see_through_parts_as_a_checkerboard() {
        // left half solid red, right half clear
        let (w, h) = (1280u32, 720u32);
        let data = (0..w * h).flat_map(|i| if i % w < w / 2 { [0, 0, 255, 255] } else { [0, 0, 255, 0] }).collect();
        let j = super::preview_jpeg(&wp_core::ndi::pump::Frame { width: w, height: h, data, fade_ms: 0 }, 480);
        let img = image::load_from_memory(&j).unwrap().to_rgb8();
        assert_eq!(img.dimensions(), (426, 240));
        let p = img.get_pixel(50, 100);
        assert!(p[0] > 200 && p[1] < 60, "red: {p:?}");
        let greys: Vec<u8> = (0..4).map(|k| img.get_pixel(305 + k * 10, 105)[1]).collect();
        assert!(greys.windows(2).all(|g| g[0].abs_diff(g[1]) > 12), "squares alternate: {greys:?}");
        assert!(super::preview_jpeg(&wp_core::ndi::pump::Frame { width: 4, height: 4, data: vec![], fade_ms: 0 }, 480).is_empty());
    }

    #[test]
    fn the_ndi_test_says_what_is_wrong_in_plain_words() {
        use super::{test_report, TestFacts};
        let good = TestFacts { found: true, per_second: 29.6, moving: true, outputs: vec![("Stream".into(), 1), ("Lower".into(), 0)] };
        let status = |f: &TestFacts| test_report(f).into_iter().map(|(id, _, s, _)| format!("{id}:{s}")).collect::<Vec<_>>().join(" ");
        assert_eq!(status(&good), "found:ok picture:ok other:ok out-0:ok out-1:warn");
        assert_eq!(status(&TestFacts::default()), "found:bad", "nothing else is claimed");
        assert_eq!(status(&TestFacts { per_second: 0.0, ..good.clone() }), "found:ok picture:bad");
        assert_eq!(status(&TestFacts { moving: false, ..good.clone() }), "found:ok picture:bad", "a frozen picture is not a pass");
        assert_eq!(status(&TestFacts { per_second: 12.0, outputs: vec![], ..good }), "found:ok picture:warn other:ok outputs:warn");
    }

    #[test]
    fn a_stream_that_stops_is_noticed_and_a_healthy_one_left_alone() {
        use super::{lost, wait_secs, Health, Lost};
        let ok = Health { sending: true, draw_ended: false, page: true, window: true, answered: Some(1.0), drawn_secs: 600.0 };
        assert_eq!(lost(&ok), None);
        assert_eq!(lost(&Health { answered: Some(9.0), ..ok }), Some(Lost::Picture), "the page hangs");
        assert_eq!(lost(&Health { window: false, ..ok }), Some(Lost::Picture), "its window is gone");
        assert_eq!(lost(&Health { draw_ended: true, ..ok }), Some(Lost::Picture));
        assert_eq!(lost(&Health { answered: None, drawn_secs: 12.0, ..ok }), None, "still loading");
        assert_eq!(lost(&Health { answered: None, drawn_secs: 31.0, ..ok }), Some(Lost::Picture));
        let built_in = Health { page: false, window: false, answered: None, ..ok };
        assert_eq!(lost(&built_in), None, "no window and no page: it needs none");
        assert_eq!(lost(&Health::default()), Some(Lost::Sender), "not running at all");
        assert_eq!((0..7).map(wait_secs).collect::<Vec<_>>(), [5, 10, 20, 40, 80, 120, 120]);
    }

    #[test]
    fn a_failed_stream_is_remembered_with_its_reason() {
        let ndi = super::Ndi::default();
        ndi.note("main", Some("The NDI Runtime is not installed.".into()));
        assert!(ndi.wants("main") && ndi.due().is_empty(), "not tried again at once");
        assert_eq!(super::lost(&ndi.health("out-main", false, None)), Some(super::Lost::Sender));
        assert!(!ndi.wants("alternate"), "a screen never asked for is left alone");
    }

    #[test]
    fn two_streams_never_ask_for_the_same_name() {
        use super::free_name;
        let taken = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(free_name(" Livestream ", &[]), "Livestream");
        assert_eq!(free_name("Livestream", &taken(&["Main"])), "Livestream");
        assert_eq!(free_name("Livestream", &taken(&["livestream", "Livestream 2"])), "Livestream 3");
    }

    /// With a real NDI Runtime: a stream restarts under its own name, again and again.
    #[test]
    #[ignore]
    fn real_ndi_restarts_under_the_same_name() {
        let ndi = super::Ndi::default();
        for i in 0..8u32 {
            let t = std::time::Instant::now();
            let (slot, _, _) = ndi.start_pump("out-main", "Livestream", if i % 2 == 0 { 30 } else { 60 }).unwrap();
            slot.put(wp_core::ndi::pump::test_pattern(640, 360, 0));
            println!("start {i}: {:?} as {:?}", t.elapsed(), ndi.name_of("out-main"));
            assert_eq!(ndi.name_of("out-main").as_deref(), Some("Livestream"));
            std::thread::sleep(std::time::Duration::from_millis(150));
        }
        // a second screen with the same name gets a number, without a complaint
        ndi.start_pump("out-screen-4", "Livestream", 30).unwrap();
        assert_eq!(ndi.name_of("out-screen-4").as_deref(), Some("Livestream 2"));
        let seen = ndi.runtime().unwrap().find_sources(None, 3000);
        println!("{seen:?}");
        assert_eq!(seen.iter().filter(|s| s.name.ends_with("(Livestream)")).count(), 1);
        // another program holding the name: still no complaint
        let other = super::Ndi::default();
        other.start_pump("out-main", "Livestream", 30).unwrap();
        assert_eq!(other.name_of("out-main").as_deref(), Some("Livestream 3"));
        ndi.stop("out-main");
        ndi.stop("out-screen-4");
        other.stop("out-main");
    }

    /// With a real NDI Runtime (NDI_RUNTIME_DIR_V6): cargo test … -- --ignored real_ndi
    #[test]
    #[ignore]
    fn real_ndi_sends_and_comes_back() {
        let ndi = super::Ndi::default();
        let f = super::test_facts(&ndi).unwrap();
        println!("{f:?}");
        assert!(super::test_report(&f).iter().any(|r| r.0 == "picture" && r.2 == "ok"));
        ndi.stop("test");
    }

    #[test]
    fn addresses_decode() {
        assert_eq!(crate::pct_decode("PTZ-CAM-1%20(Stage)"), "PTZ-CAM-1 (Stage)");
        assert_eq!(crate::pct_decode("192.168.1.31%3A5961"), "192.168.1.31:5961");
        assert_eq!(crate::pct_decode("bad%2"), "bad%2");
    }
}
