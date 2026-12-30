//! One copy of the app at a time. A second double-click brings up the one that is already
//! open: two copies on one library would each think they are the one on the screens.
//!
//! The first copy holds a lock on a small file for as long as it runs (Windows lets it go by
//! itself, also after a crash) and listens on this computer only. The next copy asks it to
//! come to the front, waits for its answer and leaves. If the first is closing, the next
//! waits its turn; if it is stuck, or anything here goes wrong, the app opens as it always did.

use std::fs::{File, OpenOptions, TryLockError};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

/// How long a new copy waits for one that is closing or does not answer.
const PATIENCE: Duration = Duration::from_secs(12);
const ASKING: Duration = Duration::from_secs(4);

static HELD: Mutex<Option<File>> = Mutex::new(None);
static LEAVING: AtomicBool = AtomicBool::new(false);
static APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

/// The app's own folder, as Tauri names it (it is not there to ask yet).
fn folder() -> Option<PathBuf> {
    let env = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty()).map(PathBuf::from);
    let base = if cfg!(windows) {
        env("APPDATA")?
    } else if cfg!(target_os = "macos") {
        env("HOME")?.join("Library/Application Support")
    } else {
        env("XDG_DATA_HOME").or_else(|| Some(env("HOME")?.join(".local/share")))?
    };
    Some(base.join("app.worshippresenter.desktop"))
}

/// Before anything opens. False: the open copy has come to the front, and this one leaves.
pub fn may_open() -> bool {
    match folder() {
        Some(dir) => settle(&dir, PATIENCE, come_forward),
        None => true,
    }
}

fn settle(dir: &Path, patience: Duration, forward: fn() -> bool) -> bool {
    if std::fs::create_dir_all(dir).is_err() {
        return true;
    }
    let Ok(file) = OpenOptions::new().create(true).truncate(false).write(true).open(dir.join("open.lock")) else { return true };
    let door = dir.join("open.port");
    let start = Instant::now();
    loop {
        match file.try_lock() {
            Ok(()) => {
                hold(file, &door, forward);
                return true;
            }
            // this drive has no locks
            Err(TryLockError::Error(_)) => return true,
            Err(TryLockError::WouldBlock) if ask(&door) => return false,
            Err(TryLockError::WouldBlock) if start.elapsed() > patience => {
                // once the stuck one is ended, this is the open copy
                std::thread::spawn(move || {
                    if file.lock().is_ok() {
                        hold(file, &door, forward);
                    }
                });
                return true;
            }
            Err(TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(150)),
        }
    }
}

fn hold(file: File, door: &Path, forward: fn() -> bool) {
    let mut held = HELD.lock().unwrap_or_else(PoisonError::into_inner);
    if !LEAVING.load(SeqCst) {
        listen(door, forward);
        *held = Some(file);
    }
}

/// Asks the open copy to come to the front. True once it has.
fn ask(door: &Path) -> bool {
    let Ok(text) = std::fs::read_to_string(door) else { return false };
    let Some((port, word)) = text.trim().split_once(' ') else { return false };
    let Ok(port) = port.parse::<u16>() else { return false };
    let Ok(mut s) = TcpStream::connect_timeout(&(Ipv4Addr::LOCALHOST, port).into(), Duration::from_secs(1)) else { return false };
    let _ = s.set_read_timeout(Some(ASKING));
    let _ = s.set_write_timeout(Some(ASKING));
    // Windows lets only the app the person just started put a window in front: pass that on
    #[cfg(windows)]
    unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow(u32::MAX);
    }
    let mut answer = String::new();
    s.write_all(format!("{word}\n").as_bytes()).is_ok() && s.take(16).read_to_string(&mut answer).is_ok() && answer == "open"
}

fn listen(door: &Path, forward: fn() -> bool) {
    let Ok(l) = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)) else { return };
    let Ok(port) = l.local_addr().map(|a| a.port()) else { return };
    // a word only this copy's file holds: nothing else that finds the port can ask
    let word = format!("{:x}{:x}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
    if std::fs::write(door, format!("{port} {word}")).is_err() {
        return;
    }
    std::thread::spawn(move || {
        for s in l.incoming() {
            let Ok(mut s) = s else {
                std::thread::sleep(Duration::from_millis(200));
                continue;
            };
            let _ = s.set_read_timeout(Some(Duration::from_secs(1)));
            let _ = s.set_write_timeout(Some(Duration::from_secs(1)));
            let mut got = vec![0u8; word.len() + 1];
            if s.read_exact(&mut got).is_ok() && got == format!("{word}\n").as_bytes() && !LEAVING.load(SeqCst) && forward() {
                let _ = s.write_all(b"open");
            }
        }
    });
}

/// The app is running: its window can be brought up from now on.
pub fn ready(app: &tauri::AppHandle) {
    let _ = APP.set(app.clone());
}

/// This copy is closing or starting itself again: the next one may open.
pub fn leave() {
    LEAVING.store(true, SeqCst);
    HELD.lock().unwrap_or_else(PoisonError::into_inner).take();
}

/// The service window to the front. False when the app does not answer.
fn come_forward() -> bool {
    use tauri::Manager;
    // still opening: its window comes by itself in a moment
    let Some(app) = APP.get().filter(|_| crate::SHOWN.load(SeqCst)) else { return true };
    let (done, answer) = std::sync::mpsc::channel();
    let a = app.clone();
    let asked = app.run_on_main_thread(move || {
        if let Some(w) = a.get_webview_window("main") {
            if w.is_minimized().unwrap_or(false) {
                let _ = w.unminimize();
            }
            let _ = w.show();
            let _ = w.set_focus();
            let _ = done.send(());
        }
    });
    let came = asked.is_ok() && answer.recv_timeout(Duration::from_secs(3)).is_ok();
    crate::applog::write("START", if came { "started a second time: brought this window to the front" } else { "started a second time, but this window does not answer" });
    came
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("wp-only-one-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    /// Another copy that holds the lock.
    fn other(d: &Path) -> File {
        let f = OpenOptions::new().create(true).truncate(false).write(true).open(d.join("open.lock")).unwrap();
        f.try_lock().unwrap();
        f
    }

    #[test]
    fn the_second_leaves_only_when_the_first_has_come_forward() {
        let d = dir("ask");
        let first = other(&d);
        listen(&d.join("open.port"), || true);
        assert!(!settle(&d, Duration::from_secs(5), || true), "the open one answered: leave");
        // a stuck one: open anyway, never lock the operator out
        listen(&d.join("open.port"), || false);
        assert!(settle(&d, Duration::from_millis(400), || true));
        // another program has the port now, or the file is rubbish
        std::fs::write(d.join("open.port"), "not a port").unwrap();
        assert!(!ask(&d.join("open.port")));
        std::fs::write(d.join("open.port"), "1 word").unwrap();
        assert!(!ask(&d.join("open.port")));
        drop(first);
    }

    #[test]
    fn the_next_one_waits_for_one_that_is_closing() {
        let d = dir("wait");
        let first = other(&d);
        let t = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(600));
            drop(first);
        });
        let start = Instant::now();
        assert!(settle(&d, Duration::from_secs(10), || true));
        assert!(start.elapsed() >= Duration::from_millis(500) && start.elapsed() < Duration::from_secs(5));
        t.join().unwrap();
        // and now it is the one that is open
        assert!(!settle(&d, Duration::from_secs(5), || true));
    }
}
