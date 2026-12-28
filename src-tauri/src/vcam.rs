//! The virtual camera (crates/wp-camera): one of the screens as a webcam for Zoom, Teams and
//! Meet. The screen's own output page is drawn once more in a window off the desktop, at the
//! camera's size, and captured, as for NDI; the built-in renderer is the fallback. It needs
//! no NDI, and does not touch the screen itself, wherever that one goes.

use crate::{applog, ndi, AppState};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use wp_core::ndi::pump::{Slot, Stats};

/// Its page answers, and its window is found, under this name (never a screen's own).
pub const KEY: &str = "camera";

#[derive(Default)]
pub struct Vcam {
    now: Mutex<Option<Running>>,
    /// Held while it is started, stopped or drawn again: one at a time.
    switching: Mutex<()>,
    problem: Mutex<Option<String>>,
}

struct Running {
    role: String,
    stop: Arc<AtomicBool>,
    watched: Arc<AtomicBool>,
    slot: Arc<Slot>,
    stats: Arc<Stats>,
    sender: std::thread::JoinHandle<()>,
    drawer: Option<std::thread::JoinHandle<()>>,
    page: bool,
    drawn: Instant,
    #[cfg(windows)]
    capture: Option<ndi::capture::Running>,
}

#[derive(serde::Serialize)]
pub struct Status {
    /// Windows, and this copy of the app has the camera in it.
    included: bool,
    installed: bool,
    /// The screen it shows, while it is on.
    on: Option<String>,
    /// The screen chosen last.
    role: Option<String>,
    /// A program is showing it now.
    watched: bool,
    problem: Option<String>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}
fn setting(st: &AppState, key: &str) -> Option<String> {
    lock(&st.db).query_row("SELECT value FROM setting WHERE key = ?1", [key], |r| r.get(0)).ok()
}
fn keep(st: &AppState, key: &str, value: &str) {
    let _ = lock(&st.db).execute("INSERT OR REPLACE INTO setting (key, value) VALUES (?1, ?2)", [key, value]);
}

/// Another profile opens: the camera belongs to the computer, so it stays as it is now.
pub fn carry_over(from: &rusqlite::Connection, to: &rusqlite::Connection) {
    for key in ["vcam_on", "vcam_role"] {
        if let Ok(v) = from.query_row("SELECT value FROM setting WHERE key = ?1", [key], |r| r.get::<_, String>(0)) {
            let _ = to.execute("INSERT OR REPLACE INTO setting (key, value) VALUES (?1, ?2)", [key, v.as_str()]);
        }
    }
}

pub fn status(app: &AppHandle) -> Status {
    let st = app.state::<AppState>();
    let role = setting(&st, "vcam_role");
    let problem = lock(&st.vcam.problem).clone();
    let (on, watched) = lock(&st.vcam.now).as_ref().map_or((None, false), |r| (Some(r.role.clone()), r.watched.load(Ordering::Relaxed)));
    Status {
        included: cfg!(windows) && wp_camera::included(),
        installed: wp_camera::installed(),
        on,
        role,
        watched,
        problem,
    }
}

/// Turns it on for a screen, or off. Remembered for the next start.
pub fn set(app: &AppHandle, role: Option<&str>) -> Result<(), String> {
    let st = app.state::<AppState>();
    let _one = lock(&st.vcam.switching);
    halt(app, &st);
    keep(&st, "vcam_on", if role.is_some() { "1" } else { "0" });
    let Some(role) = role else { return Ok(()) };
    wp_core::options::output(&lock(&st.db), role).map_err(|_| "That screen is no longer there. Choose another one.")?;
    keep(&st, "vcam_role", role);
    let done = begin(app, &st, role);
    if let Err(e) = &done {
        applog::write("CAMERA", &format!("could not start: {e}"));
        *lock(&st.vcam.problem) = Some(e.clone());
    }
    done
}

/// When the app starts, or another profile opens: as it was left.
pub fn resume(app: &AppHandle) {
    let st = app.state::<AppState>();
    if setting(&st, "vcam_on").as_deref() == Some("1") && wp_camera::installed() {
        if let Some(role) = setting(&st, "vcam_role") {
            let _ = set(app, Some(&role));
        }
    } else {
        let _one = lock(&st.vcam.switching);
        halt(app, &st);
    }
}

/// Puts the camera in this computer, or takes it out; Windows asks for permission.
pub fn setup(app: &AppHandle, put_in: bool) -> Result<(), String> {
    if !put_in {
        set(app, None)?;
    }
    wp_camera::ask_windows(if put_in { wp_camera::INSTALL } else { wp_camera::REMOVE })?;
    applog::write("CAMERA", if put_in { "set up on this computer" } else { "taken out of this computer" });
    if put_in && !wp_camera::installed() {
        return Err("The camera file was put in, but Windows removed it again. An antivirus program may be stopping it.".into());
    }
    Ok(())
}

fn begin(app: &AppHandle, st: &AppState, role: &str) -> Result<(), String> {
    let (slot, stats, stop, watched) = (Arc::new(Slot::default()), Arc::new(Stats::default()), Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)));
    let (tell, told) = std::sync::mpsc::channel();
    let (s, sp, w) = (slot.clone(), stop.clone(), watched.clone());
    let sender = std::thread::Builder::new()
        .name("camera".into())
        .spawn(move || {
            let cam = match wp_camera::Camera::open() {
                Ok(c) => {
                    let _ = tell.send(Ok(()));
                    c
                }
                Err(e) => return drop(tell.send(Err(e))),
            };
            send(&cam, &s, &sp, &w);
        })
        .map_err(|e| e.to_string())?;
    told.recv_timeout(Duration::from_secs(10)).map_err(|_| "The virtual camera did not answer.".to_string())??;
    *lock(&st.vcam.now) = Some(Running {
        role: role.into(),
        stop,
        watched,
        slot,
        stats,
        sender,
        drawer: None,
        page: false,
        drawn: Instant::now(),
        #[cfg(windows)]
        capture: None,
    });
    *lock(&st.vcam.problem) = None;
    draw(app, st);
    applog::write("CAMERA", &format!("on, showing {role}"));
    Ok(())
}

/// Passes the newest picture on, again and again, as a webcam does. While no program looks,
/// a few a second keep it ready.
fn send(cam: &wp_camera::Camera, slot: &Slot, stop: &AtomicBool, watched: &AtomicBool) {
    let mut last: Option<(Arc<wp_core::ndi::pump::Frame>, Vec<u8>)> = None;
    while !stop.load(Ordering::Relaxed) {
        let on = cam.watched();
        watched.store(on, Ordering::Relaxed);
        if let Some(f) = slot.latest() {
            if !last.as_ref().is_some_and(|(l, _)| Arc::ptr_eq(l, &f)) {
                let picture = wp_camera::fit(&f.data, f.width as usize, f.height as usize);
                last = Some((f, picture));
            }
        }
        match &last {
            // the camera itself keeps the pace of 30 a second
            Some((_, picture)) => cam.send(picture),
            None => std::thread::sleep(Duration::from_millis(30)),
        }
        if !on {
            std::thread::sleep(Duration::from_millis(150));
        }
    }
}

/// Draws the screen for the camera (again, after its page was lost).
fn draw(app: &AppHandle, st: &AppState) {
    lock(&st.acks).remove(KEY);
    let found = {
        let mut now = lock(&st.vcam.now);
        now.as_mut().map(|r| {
            (r.page, r.drawn) = (false, Instant::now());
            #[cfg(windows)]
            let old = r.capture.take();
            #[cfg(not(windows))]
            let old: Option<()> = None;
            (r.role.clone(), r.slot.clone(), r.stats.clone(), r.stop.clone(), r.drawer.is_some(), old)
        })
    };
    let Some((role, slot, stats, stop, drawing, old)) = found else { return };
    // the built-in renderer, once it draws, goes on until the camera is turned off
    if drawing {
        return;
    }
    #[cfg(windows)]
    {
        if let Some(c) = old {
            c.stop();
        }
        let f = wp_core::options::NdiFormat { width: wp_camera::WIDTH as u32, height: wp_camera::HEIGHT as u32, fps: wp_camera::FPS, sound: false };
        let solid = Arc::new(AtomicBool::new(true));
        match crate::ndi_window(app, KEY, &format!("{role}/camera"), f).and_then(|hwnd| ndi::capture::start(hwnd, slot.clone(), stats.clone(), false, solid)) {
            Ok(running) => {
                if let Some(r) = lock(&st.vcam.now).as_mut() {
                    (r.capture, r.page, r.drawn) = (Some(running), true, Instant::now());
                }
                return;
            }
            Err(e) => applog::write("CAMERA", &format!("the screen's page could not be captured ({e}); using the built-in renderer")),
        }
    }
    #[cfg(not(windows))]
    let _ = old;
    let lower = wp_core::options::output(&lock(&st.db), &role).is_ok_and(|c| c.look == "lower");
    let drawer = ndi::run_builtin_as(app.clone(), slot, stats, stop, role, lower, wp_camera::WIDTH as u32, wp_camera::HEIGHT as u32, wp_camera::FPS);
    if let Some(r) = lock(&st.vcam.now).as_mut() {
        r.drawer = drawer;
    }
}

fn halt(app: &AppHandle, st: &AppState) {
    let was = lock(&st.vcam.now).take();
    *lock(&st.vcam.problem) = None;
    if let Some(r) = was {
        r.stop.store(true, Ordering::Relaxed);
        #[cfg(windows)]
        if let Some(c) = r.capture {
            c.stop();
        }
        // it must have let go before it can be opened again
        let t = Instant::now();
        while !r.sender.is_finished() && t.elapsed() < Duration::from_secs(5) {
            std::thread::sleep(Duration::from_millis(10));
        }
        applog::write("CAMERA", "off");
    }
    if let Some(w) = app.get_webview_window(&format!("output-ndi-{KEY}")) {
        let _ = w.destroy();
    }
}

/// The watchdog's look at it: a picture that stopped is drawn again by itself.
pub fn tend(app: &AppHandle, st: &AppState) {
    let health = {
        let now = lock(&st.vcam.now);
        let Some(r) = now.as_ref() else { return };
        #[cfg(windows)]
        let ended = r.capture.as_ref().is_some_and(|c| c.ended());
        #[cfg(not(windows))]
        let ended = false;
        ndi::Health {
            sending: !r.sender.is_finished(),
            draw_ended: ended || r.drawer.as_ref().is_some_and(|d| d.is_finished()),
            page: r.page,
            window: app.get_webview_window(&format!("output-ndi-{KEY}")).is_some(),
            answered: lock(&st.acks).get(KEY).map(|(t, _)| t.elapsed().as_secs_f32()),
            drawn_secs: r.drawn.elapsed().as_secs_f32(),
        }
    };
    // a new page gets a moment; and one that keeps failing is not tried all the time
    if ndi::lost(&health).is_none() || health.drawn_secs < 10.0 {
        return;
    }
    let Ok(free) = st.vcam.switching.try_lock() else { return };
    drop(free);
    if let Some(r) = lock(&st.vcam.now).as_mut() {
        r.drawn = Instant::now();
        if r.drawer.as_ref().is_some_and(|d| d.is_finished()) {
            r.drawer = None;
        }
    }
    let app = app.clone();
    // off this thread: the watchdog's heartbeat keeps the screens going
    std::thread::spawn(move || {
        let st = app.state::<AppState>();
        let _one = lock(&st.vcam.switching);
        applog::write("CAMERA", "its picture stopped, drawing it again");
        draw(&app, &st);
    });
}
