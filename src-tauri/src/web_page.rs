//! The web page that is live. The page is open once, in a window of its own: over the main
//! screen when Main is on a display, else at 1920×1080 off the desktop. Every other screen
//! (NDI, the lower third, the stage, the virtual camera, the operator's monitors) shows
//! that window's picture, so its sound is heard once and all show the same moment.

use crate::{applog, stack_outputs, AppState};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use wp_core::live::Mode;
use wp_core::ndi::pump::{Frame, Slot};

pub const LABEL: &str = "web-main";
/// The see-through window over the page on the main screen: titles, alerts, the timer, props.
/// (An "output-…" name, so that it may talk to the app; the page itself may not.)
pub const OVER: &str = "output-web-over";
/// It has something to show. Else it is kept out of sight.
static OVER_SHOWS: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static OVER_BUILDING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// Its own engine and folder: a website must not get what the app's own windows may do (they
/// are let at the cameras and microphones without being asked).
const ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,CalculateNativeWinOcclusion --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --autoplay-policy=no-user-gesture-required";
/// The picture is taken only while somebody looks.
const IDLE: Duration = Duration::from_secs(5);

/// Where the page's window is.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Place {
    /// Over the main screen: x, y, width, height in real pixels.
    Over(i32, i32, u32, u32),
    Off,
}

#[derive(Default)]
struct Page {
    /// What was asked for (the site may have sent the page on to another address).
    url: Option<String>,
    place: Option<Place>,
    /// Being built: not twice.
    building: bool,
    slot: Arc<Slot>,
    #[cfg(windows)]
    running: Option<crate::ndi::capture::Running>,
    tried: Option<Instant>,
    asked: Option<Instant>,
    /// The newest picture as JPEG, made once for all who ask.
    jpeg: Option<(Arc<Frame>, Arc<Vec<u8>>)>,
}
static PAGE: std::sync::LazyLock<Mutex<Page>> = std::sync::LazyLock::new(Default::default);
fn page() -> std::sync::MutexGuard<'static, Page> {
    PAGE.lock().unwrap_or_else(PoisonError::into_inner)
}

fn wanted(s: &AppState) -> Option<String> {
    let item = s.item.lock().unwrap_or_else(PoisonError::into_inner).clone();
    let mode = s.live.lock().unwrap_or_else(PoisonError::into_inner).mode;
    let on = s.screens_off.lock().unwrap_or_else(PoisonError::into_inner).is_none();
    match item {
        Some(crate::ProgramItem::Web { url, .. }) if mode == Mode::Live && on && (url.starts_with("https://") || url.starts_with("http://")) => Some(url),
        _ => None,
    }
}

fn place(app: &AppHandle, s: &AppState) -> Place {
    let display = s.outputs.lock().unwrap_or_else(PoisonError::into_inner).get("main").copied().flatten();
    match display.and_then(|i| app.available_monitors().ok()?.into_iter().nth(i)) {
        Some(m) => Place::Over(m.position().x, m.position().y, m.size().width, m.size().height),
        None => Place::Off,
    }
}

/// Opens, moves or closes the window over the page. Only a page on a real screen needs it: NDI
/// and the other screens draw the page and what is over it themselves.
fn follow_over(app: &AppHandle, at: Option<Place>) {
    use std::sync::atomic::Ordering::SeqCst;
    let there = app.get_webview_window(OVER);
    let Some(at @ Place::Over(..)) = at else {
        if let Some(w) = there {
            OVER_SHOWS.store(false, SeqCst);
            let _ = w.destroy();
        }
        return;
    };
    if let Some(w) = there {
        put(&w, at);
        return;
    }
    if OVER_BUILDING.swap(true, SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        OVER_SHOWS.store(false, SeqCst);
        let b = tauri::WebviewWindowBuilder::new(&app, OVER, tauri::WebviewUrl::App("index.html#/output/main/over".into()))
            .additional_browser_args(crate::BROWSER_ARGS)
            .title("Over the web page")
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .resizable(false)
            .inner_size(1920.0, 1080.0);
        let built = crate::calm::build_aside(&app, b, (-24000, 0), (1920, 1080));
        OVER_BUILDING.store(false, SeqCst);
        match built {
            Ok(w) => {
                // clicks go through it, to the page
                let _ = w.set_ignore_cursor_events(true);
                show_over(&w, OVER_SHOWS.load(SeqCst));
                // the page may have moved or closed meanwhile
                let now = page().place;
                follow_over(&app, now);
                stack_outputs(&app);
            }
            Err(e) => applog::write("FAIL", &format!("window over the web page: {e}")),
        }
    });
}

/// Seen or not, without opening or closing it: that could take the keyboard from the operator.
fn show_over(w: &tauri::WebviewWindow, on: bool) {
    if !crate::calm::cloak(w, !on) {
        let _ = if on { w.show() } else { w.hide() };
    }
}

/// The window over the page says whether anything is on it.
#[tauri::command(async)]
pub fn web_over(app: AppHandle, shows: bool) {
    OVER_SHOWS.store(shows, std::sync::atomic::Ordering::SeqCst);
    if let Some(w) = app.get_webview_window(OVER) {
        show_over(&w, shows);
        // (Linux forgets where a hidden window was put)
        let at = page().place;
        if let Some(at) = at.filter(|_| shows && cfg!(not(windows))) {
            put(&w, at);
        }
    }
}

fn put(w: &tauri::WebviewWindow, p: Place) {
    let (x, y, ww, h) = match p {
        Place::Over(x, y, w, h) => (x, y, w, h),
        Place::Off => (-24000, 0, 1920, 1080),
    };
    let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    let _ = w.set_size(tauri::PhysicalSize::new(ww, h));
}

/// Lets go of the picture; what was running is stopped outside the lock.
fn forget(p: &mut Page) -> impl FnOnce() {
    p.slot = Arc::default();
    (p.jpeg, p.tried) = (None, None);
    #[cfg(windows)]
    let old = p.running.take();
    move || {
        #[cfg(windows)]
        if let Some(r) = old {
            r.stop();
        }
    }
}

/// Opens, moves or closes the page's window as what is live, and Main's display, ask.
pub fn follow(app: &AppHandle, s: &AppState) {
    let want = wanted(s);
    let existing = app.get_webview_window(LABEL);
    let mut p = page();
    let Some(url) = want else {
        (p.url, p.place) = (None, None);
        let stop = forget(&mut p);
        drop(p);
        stop();
        follow_over(app, None);
        if let Some(w) = existing {
            let _ = w.destroy();
        }
        return;
    };
    let Ok(parsed) = url.parse::<tauri::Url>() else { return };
    let at = place(app, s);
    if let Some(w) = existing {
        let (other, moved) = (p.url.as_ref() != Some(&url), p.place != Some(at));
        (p.url, p.place) = (Some(url), Some(at));
        // never while holding the page: these can wait for the window's own thread
        drop(p);
        if other {
            let _ = w.navigate(parsed);
        }
        if moved {
            put(&w, at);
            follow_over(app, Some(at));
            stack_outputs(app);
        }
        return;
    }
    if p.building {
        return;
    }
    (p.building, p.url, p.place) = (true, Some(url), Some(at));
    drop(p);
    let app = app.clone();
    let folder = s.profile_dir().join("web-pages");
    // built off the calling thread (a window built inside a command can stall on Windows)
    std::thread::spawn(move || {
        let over = at != Place::Off;
        let loaded = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let done = loaded.clone();
        let b = tauri::WebviewWindowBuilder::new(&app, LABEL, tauri::WebviewUrl::External(parsed))
            .additional_browser_args(ARGS)
            .data_directory(folder)
            .title("Web page")
            .decorations(false)
            .always_on_top(over)
            .skip_taskbar(true)
            .focused(false)
            .resizable(false)
            .on_page_load(move |_, p| {
                if p.event() == tauri::webview::PageLoadEvent::Finished {
                    done.store(true, std::sync::atomic::Ordering::SeqCst);
                }
            })
            .inner_size(1920.0, 1080.0);
        let built = crate::calm::build_aside(&app, b, (-24000, 0), (1920, 1080));
        if built.is_ok() {
            // it comes over the screen with its page on it, not as an empty white sheet
            let from = Instant::now();
            while !loaded.load(std::sync::atomic::Ordering::SeqCst) && from.elapsed() < Duration::from_secs(8) {
                std::thread::sleep(Duration::from_millis(50));
            }
        }
        page().building = false;
        match built {
            Ok(w) => {
                let at = page().place.unwrap_or(at);
                put(&w, at);
                follow_over(&app, Some(at));
                stack_outputs(&app);
                // what is live may have changed while it opened
                follow(&app, &app.state::<AppState>());
                keep_sound(&app);
            }
            Err(e) => applog::write("FAIL", &format!("web page window: {e}")),
        }
    });
}

/// What the page's own videos and sounds are set to. Written to the page again and again: it
/// may start another video, or go to another address, by itself.
fn sound_script(muted: bool, volume: f32) -> String {
    // a player set by its own buttons is left alone until the mixer asks for less than all
    format!(
        "(()=>{{const q={muted},v={:.3};document.querySelectorAll('video,audio').forEach(m=>{{if(q){{if(!m.muted){{m.muted=true;m.__wp=1}}}}else if(m.__wp){{m.muted=false;m.__wp=0}}if(v<1||m.__wpv){{if(Math.abs(m.volume-v)>.005)m.volume=v;m.__wpv=1}}}})}})()",
        volume.clamp(0.0, 1.0)
    )
}

/// The mixer's Video strip and "Mute everything" work on the page too, as long as it is open.
fn keep_sound(app: &AppHandle) {
    static ON: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    use std::sync::atomic::Ordering::SeqCst;
    if ON.swap(true, SeqCst) {
        return;
    }
    while let Some(w) = app.get_webview_window(LABEL) {
        let (muted, volume) = {
            let s = app.state::<AppState>();
            let l = s.live.lock().unwrap_or_else(PoisonError::into_inner);
            (l.media_muted, l.media_volume)
        };
        let _ = w.eval(sound_script(muted, volume));
        std::thread::sleep(Duration::from_millis(400));
    }
    ON.store(false, SeqCst);
}

/// The page's picture for a screen (None: there is none, or this screen has the page itself).
pub fn picture(app: &AppHandle, role: &str) -> Option<Arc<Vec<u8>>> {
    let mut p = page();
    p.url.as_ref()?;
    if role == "main" && matches!(p.place, Some(Place::Over(..))) {
        return None;
    }
    p.asked = Some(Instant::now());
    #[cfg(windows)]
    {
        let ended = p.running.as_ref().is_none_or(|r| r.ended());
        let rest = p.tried.is_none_or(|t| t.elapsed() > Duration::from_secs(3));
        if ended && rest && !p.building {
            p.tried = Some(Instant::now());
            let slot = p.slot.clone();
            drop(p);
            // not while holding the page: this asks the window's own thread
            let hwnd = app.get_webview_window(LABEL).and_then(|w| w.hwnd().ok());
            let run = hwnd.map(|h| crate::ndi::capture::start(h.0 as *mut std::ffi::c_void, slot.clone(), Default::default(), false, Default::default()));
            p = page();
            match run {
                // closed meanwhile: this one is not wanted any more
                Some(Ok(r)) if !Arc::ptr_eq(&slot, &p.slot) => {
                    drop(p);
                    r.stop();
                    return None;
                }
                Some(Ok(r)) => p.running = Some(r),
                Some(Err(e)) => applog::write("FAIL", &format!("web page picture: {e}")),
                None => {}
            }
        }
    }
    let _ = app;
    let f = p.slot.latest()?;
    if let Some((of, j)) = &p.jpeg {
        if Arc::ptr_eq(of, &f) {
            return Some(j.clone());
        }
    }
    drop(p);
    let j = Arc::new(jpeg(&f));
    page().jpeg = Some((f, j.clone()));
    (!j.is_empty()).then_some(j)
}

fn jpeg(f: &Frame) -> Vec<u8> {
    let (w, h) = (f.width as usize, f.height as usize);
    if w == 0 || h == 0 || f.data.len() < w * h * 4 {
        return vec![];
    }
    let step = w.div_ceil(1920).max(1);
    let (nw, nh) = (w / step, h / step);
    let mut rgb = Vec::with_capacity(nw * nh * 3);
    for y in 0..nh {
        let row = &f.data[y * step * w * 4..][..w * 4];
        rgb.extend(row.chunks_exact(4).step_by(step).take(nw).flat_map(|c| [c[2], c[1], c[0]]));
    }
    let mut out = Vec::new();
    let _ = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85).encode(&rgb, nw as u32, nh as u32, image::ExtendedColorType::Rgb8);
    out
}

/// Twice a second: Main may have been opened, moved or closed; nobody may be looking.
pub fn tend(app: &AppHandle, s: &AppState) {
    let (on, idle) = {
        let p = page();
        (p.url.is_some() && !p.building, p.asked.is_some_and(|t| t.elapsed() > IDLE))
    };
    if on {
        follow(app, s);
    }
    if idle {
        let stop = {
            let mut p = page();
            p.asked = None;
            forget(&mut p)
        };
        stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_mixer_reaches_the_page() {
        let s = sound_script(true, 0.5);
        assert!(s.contains("q=true,v=0.500") && s.matches('{').count() == s.matches('}').count(), "{s}");
        assert!(sound_script(false, 7.0).contains("q=false,v=1.000"));
    }

    #[test]
    fn the_picture_is_a_jpeg_in_the_right_colours() {
        let px = [200u8, 40, 10, 255].repeat(3840 * 20);
        let j = jpeg(&Frame { width: 3840, height: 20, data: px, fade_ms: 0 });
        let i = image::load_from_memory(&j).unwrap().to_rgb8();
        assert_eq!(i.dimensions(), (1920, 10));
        let c = i.get_pixel(900, 5).0;
        assert!((c[0] as i32 - 10).abs() < 8 && (c[2] as i32 - 200).abs() < 8, "{c:?}");
        assert!(jpeg(&Frame { width: 5, height: 5, data: vec![], fade_ms: 0 }).is_empty());
    }
}
