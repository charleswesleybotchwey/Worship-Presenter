//! The virtual camera: programs such as Zoom, Teams and Google Meet see "Worship Presenter
//! Camera" in their list of webcams, and it shows one of the app's screens.
//!
//! Windows needs a small camera file (a DirectShow source, see build.rs) put in Program Files
//! and registered once per computer, which takes an administrator's yes. The app then hands
//! its pictures to that file, which passes them on to whichever program uses the camera.
//! It works with programs of both kinds (64 and 32 bits), on Windows 10 and 11.

use std::path::PathBuf;

pub const NAME: &str = "Worship Presenter Camera";
pub const WIDTH: usize = 1280;
pub const HEIGHT: usize = 720;
pub const FPS: u32 = 30;

/// The word the app starts itself with, as administrator, to put the camera in or take it out.
pub const INSTALL: &str = "--camera-install";
pub const REMOVE: &str = "--camera-remove";

const DLL64: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/camera64.dll"));
const DLL32: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/camera32.dll"));
/// Raised when the camera files change: a program that has the old one open keeps it, so the
/// new ones get names of their own.
const VERSION: u32 = 1;

/// This copy of the app was built with the camera in it.
pub fn included() -> bool {
    !DLL64.is_empty()
}

fn folder() -> Option<PathBuf> {
    std::env::var_os("ProgramFiles").map(|p| PathBuf::from(p).join(NAME))
}
fn file(bits: u32) -> Option<PathBuf> {
    Some(folder()?.join(format!("camera-{VERSION}-{bits}.dll")))
}
/// The camera is set up on this computer.
pub fn installed() -> bool {
    cfg!(windows) && file(64).is_some_and(|f| f.exists())
}

/// regsvr32 of the right kind: a 32-bit camera is registered by the 32-bit one.
fn register(dll: &std::path::Path, bits: u32, on: bool) -> Result<(), String> {
    let root = std::env::var_os("SystemRoot").map(PathBuf::from).ok_or("Windows' own folder was not found.")?;
    let tool = root.join(if bits == 64 { "System32" } else { "SysWOW64" }).join("regsvr32.exe");
    let mut c = std::process::Command::new(tool);
    c.arg("/s");
    if !on {
        c.arg("/u");
    }
    let done = c.arg(dll).status().map_err(|e| e.to_string())?;
    if done.success() { Ok(()) } else { Err(format!("Windows did not accept the camera ({done}).")) }
}

/// The part that runs as administrator (the app started with INSTALL or REMOVE). Returns the
/// exit code.
pub fn as_administrator(what: &str) -> i32 {
    let run = || -> Result<(), String> {
        let dir = folder().ok_or("Program Files was not found.")?;
        let kinds = [(64, DLL64), (32, DLL32)];
        if what == REMOVE {
            for (bits, _) in kinds {
                if let Some(f) = file(bits).filter(|f| f.exists()) {
                    let _ = register(&f, bits, false);
                    // still open in Zoom or Teams: put aside, so that it no longer counts as set up
                    if std::fs::remove_file(&f).is_err() {
                        std::fs::rename(&f, f.with_extension("old")).map_err(|e| e.to_string())?;
                    }
                }
            }
            let _ = std::fs::remove_dir(&dir);
            return Ok(());
        }
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        // files of an earlier version, unless a program still has them open
        for old in std::fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
            let _ = std::fs::remove_file(old.path());
        }
        // the 64-bit one last: it is what "set up" is judged by
        for (bits, bytes) in kinds.into_iter().rev().filter(|(_, b)| !b.is_empty()) {
            let f = file(bits).ok_or("Program Files was not found.")?;
            if std::fs::write(&f, bytes).is_err() && !f.exists() {
                return Err("The camera could not be put in Program Files.".into());
            }
            let done = register(&f, bits, true);
            if bits == 64 && done.is_err() {
                let _ = std::fs::remove_file(&f);
                return done;
            }
        }
        Ok(())
    };
    match run() {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("{e}");
            3
        }
    }
}

/// Starts this app once more as administrator to do `what`; Windows asks the person first.
/// Waits for it.
pub fn ask_windows(what: &str) -> Result<(), String> {
    if !cfg!(windows) {
        return Err("The virtual camera works on Windows.".into());
    }
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut c = std::process::Command::new("powershell.exe");
    c.args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &elevate(&me.to_string_lossy(), what)]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // no console window
    }
    match c.status().map_err(|e| e.to_string())?.code() {
        Some(0) => Ok(()),
        Some(5) => Err("Windows was not given permission, so nothing was changed.".into()),
        _ => Err("Windows did not accept the camera. Restart the computer and try again; an antivirus program may also be stopping it.".into()),
    }
}
fn elevate(exe: &str, what: &str) -> String {
    format!("try {{ $p = Start-Process -FilePath '{}' -ArgumentList '{what}' -Verb RunAs -Wait -PassThru -ErrorAction Stop; exit $p.ExitCode }} catch {{ exit 5 }}", exe.replace('\'', "''"))
}

type Handle = *mut std::ffi::c_void;

/// The camera, open for this app's pictures. Made, used and dropped on one thread.
pub struct Camera {
    lib: libloading::Library,
    cam: Handle,
}
impl Camera {
    pub fn open() -> Result<Camera, String> {
        let f = file(64).filter(|_| installed()).ok_or("The virtual camera is not set up on this computer.")?;
        // SAFETY: our own library, from Program Files (only administrators can write there);
        // the functions are those of softcam.h
        unsafe {
            let lib = libloading::Library::new(&f).map_err(|e| format!("The virtual camera could not be opened ({e})."))?;
            let make = lib.get::<unsafe extern "C" fn(i32, i32, f32) -> Handle>(b"scCreateCamera").map_err(|e| e.to_string())?;
            let cam = make(WIDTH as i32, HEIGHT as i32, FPS as f32);
            if cam.is_null() {
                return Err("The virtual camera is already in use by another copy of Worship Presenter.".into());
            }
            Ok(Camera { lib, cam })
        }
    }
    /// One picture of WIDTH x HEIGHT, B G R. Waits as needed for an even 30 a second.
    pub fn send(&self, bgr: &[u8]) {
        if bgr.len() != WIDTH * HEIGHT * 3 {
            return;
        }
        // SAFETY: as above; the picture has the size the camera was made with
        unsafe {
            if let Ok(send) = self.lib.get::<unsafe extern "C" fn(Handle, *const u8)>(b"scSendFrame") {
                send(self.cam, bgr.as_ptr());
            }
        }
    }
    /// Some program is showing the camera now.
    pub fn watched(&self) -> bool {
        // SAFETY: as above
        unsafe { self.lib.get::<unsafe extern "C" fn(Handle) -> bool>(b"scIsConnected").is_ok_and(|f| f(self.cam)) }
    }
}
impl Drop for Camera {
    fn drop(&mut self) {
        // SAFETY: as above; the handle is not used again
        unsafe {
            if let Ok(f) = self.lib.get::<unsafe extern "C" fn(Handle)>(b"scDeleteCamera") {
                f(self.cam);
            }
        }
    }
}

/// A screen's picture (B G R A, any size) as the camera wants it: on black where it is
/// see-through, whole, with black beside it when its shape is another.
pub fn fit(data: &[u8], w: usize, h: usize) -> Vec<u8> {
    let mut out = vec![0u8; WIDTH * HEIGHT * 3];
    if w == 0 || h == 0 || data.len() < w * h * 4 {
        return out;
    }
    let put = |o: &mut [u8], p: &[u8]| {
        let a = p[3] as u32;
        for c in 0..3 {
            o[c] = if a == 255 { p[c] } else { (p[c] as u32 * a / 255) as u8 };
        }
    };
    if (w, h) == (WIDTH, HEIGHT) {
        out.chunks_exact_mut(3).zip(data.chunks_exact(4)).for_each(|(o, p)| put(o, p));
        return out;
    }
    let k = (WIDTH as f64 / w as f64).min(HEIGHT as f64 / h as f64);
    let (nw, nh) = (((w as f64 * k).round() as usize).clamp(1, WIDTH), ((h as f64 * k).round() as usize).clamp(1, HEIGHT));
    let (left, top) = ((WIDTH - nw) / 2, (HEIGHT - nh) / 2);
    let mut px = [0u8; 4];
    for y in 0..nh {
        // each point is the mean of the four around it: letters stay smooth when made smaller
        let (y0, y1) = (y * h / nh, ((y * 2 + 1) * h / (nh * 2)).min(h - 1));
        for x in 0..nw {
            let (x0, x1) = (x * w / nw, ((x * 2 + 1) * w / (nw * 2)).min(w - 1));
            for (c, v) in px.iter_mut().enumerate() {
                let at = |x: usize, y: usize| data[(y * w + x) * 4 + c] as u32;
                *v = ((at(x0, y0) + at(x1, y0) + at(x0, y1) + at(x1, y1)) / 4) as u8;
            }
            let i = ((top + y) * WIDTH + left + x) * 3;
            put(&mut out[i..i + 3], &px);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_is_fitted_whole_on_black() {
        // the camera's own size: as it is, see-through on black
        let mut same = vec![0u8; WIDTH * HEIGHT * 4];
        same[..8].copy_from_slice(&[10, 20, 30, 255, 200, 100, 50, 128]);
        assert_eq!(&fit(&same, WIDTH, HEIGHT)[..6], &[10, 20, 30, 100, 50, 25]);
        // 4:3: black at both sides
        let square: Vec<u8> = [9u8, 8, 7, 255].repeat(1024 * 768);
        let f = fit(&square, 1024, 768);
        let at = |x: usize, y: usize| f[(y * WIDTH + x) * 3..][..3].to_vec();
        assert_eq!((at(100, 360), at(640, 360), at(1200, 360), at(170, 719)), (vec![0, 0, 0], vec![9, 8, 7], vec![0, 0, 0], vec![9, 8, 7]));
        // larger, and a frame cut short
        assert_eq!(fit(&[9u8, 8, 7, 255].repeat(1920 * 1080), 1920, 1080)[..3], [9, 8, 7]);
        assert!(fit(&[1, 2, 3], 1920, 1080).iter().all(|b| *b == 0));
    }

    #[test]
    fn windows_is_asked_with_the_apps_own_path() {
        let c = elevate(r"C:\Users\Kofi's PC\Worship Presenter.exe", INSTALL);
        assert!(c.contains(r"-FilePath 'C:\Users\Kofi''s PC\Worship Presenter.exe' -ArgumentList '--camera-install' -Verb RunAs -Wait"), "{c}");
    }
}
