//! Windows that open without a flash. Flashing can hurt people who are sensitive to light, and
//! it makes the app look broken; the first start of a day is the slowest, so it shows most then.
//!
//! What to know (tao, Windows): a window asked for at a place that is on no monitor is made in
//! the middle of the *main* monitor, visible, and only moves away once its page engine has
//! started, a second or more later. Unless given a colour, it is white all that time. So:
//! - a window nobody should see is made just past the last monitor's edge (`outside`);
//! - a window people see is black from its first moment, and is made where it belongs;
//! - windows are never made full screen again, or drawn again, without need.

use crate::{err, Res};
use tauri::window::Color;
use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};

pub const BLACK: Color = Color(0, 0, 0, 255);
/// Behind a see-through NDI picture (ndi/key.rs takes it out).
#[cfg_attr(not(windows), allow(dead_code))]
pub const KEY: Color = Color(0, 255, 0, 255);

/// A monitor: its corner, its size (pixels) and its scale.
#[derive(Clone, Copy, Debug)]
pub struct Screen {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub scale: f64,
}

pub fn screens(app: &AppHandle) -> Vec<Screen> {
    let all = app.available_monitors().unwrap_or_default();
    all.iter().map(|m| Screen { x: m.position().x, y: m.position().y, w: m.size().width as i32, h: m.size().height as i32, scale: m.scale_factor() }).collect()
}

/// Where tao makes a window asked for at this place: the first monitor that takes it, edges
/// included. None: it is on no monitor, and lands in the middle of the main one.
fn made_at(all: &[Screen], at: (f64, f64)) -> Option<(i32, i32)> {
    all.iter().find_map(|m| {
        let (x, y) = ((at.0 * m.scale).round() as i32, (at.1 * m.scale).round() as i32);
        (m.x <= x && x <= m.x + m.w && m.y <= y && y <= m.y + m.h).then_some((x, y))
    })
}

/// A place just past the monitors that tao still accepts: nothing made there is ever seen.
/// None where the monitors' scales leave no such place.
pub fn outside(all: &[Screen]) -> Option<(f64, f64)> {
    let past = |(x, y): (i32, i32)| all.iter().all(|m| x >= m.x + m.w || y >= m.y + m.h);
    all.iter()
        .flat_map(|m| [(m.x + m.w, m.y, m.scale), (m.x, m.y + m.h, m.scale), (m.x + m.w, m.y + m.h, m.scale)])
        .map(|(x, y, s)| (x as f64 / s, y as f64 / s))
        .find(|p| made_at(all, *p).is_some_and(past))
}

/// Makes a window that nobody is to see, and puts it far off the desktop.
pub fn build_aside(app: &AppHandle, b: WebviewWindowBuilder<'_, tauri::Wry, AppHandle>, (x, y): (i32, i32), (w, h): (u32, u32)) -> Res<WebviewWindow> {
    let spot = outside(&screens(app));
    let b = match spot {
        Some((x, y)) => b.position(x, y),
        None => b.visible(false),
    };
    let win = b.build().map_err(err)?;
    let _ = win.set_size(tauri::PhysicalSize::new(w, h));
    let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
    if spot.is_none() {
        // it has to be shown to be drawn (and captured), out there
        let had = app.get_webview_window("main").filter(|m| m.is_focused().unwrap_or(false));
        let _ = win.show();
        if let Some(m) = had {
            let _ = m.set_focus();
        }
    }
    Ok(win)
}

/// Is the window exactly there already (then nothing about it needs to change)?
pub fn is_at(w: &WebviewWindow, (x, y, ww, h): (i32, i32, u32, u32)) -> bool {
    let near = |a: i64, b: i64| (a - b).abs() <= 1;
    w.inner_position().is_ok_and(|p| near(p.x as i64, x as i64) && near(p.y as i64, y as i64)) && w.inner_size().is_ok_and(|s| near(s.width as i64, ww as i64) && near(s.height as i64, h as i64))
}

/// Windows' cloak: the window is open and draws, and nobody sees it. False: it could not be put
/// on (or this is not Windows).
pub fn cloak(w: &WebviewWindow, on: bool) -> bool {
    #[cfg(windows)]
    {
        #[link(name = "dwmapi")]
        extern "system" {
            fn DwmSetWindowAttribute(hwnd: *mut std::ffi::c_void, attribute: u32, value: *const std::ffi::c_void, size: u32) -> i32;
        }
        const DWMWA_CLOAK: u32 = 13;
        let Ok(h) = w.hwnd() else { return false };
        let v: i32 = on as i32;
        // SAFETY: the window is ours and open; the value is a BOOL that outlives the call
        unsafe { DwmSetWindowAttribute(h.0 as *mut std::ffi::c_void, DWMWA_CLOAK, (&v as *const i32).cast(), 4) == 0 }
    }
    #[cfg(not(windows))]
    {
        let _ = (w, on);
        false
    }
}

/// The service window's own colour (its floor in tokens.css), so that it does not change shade
/// as it is drawn.
pub fn floor(dark: bool) -> Color {
    if dark { Color(0x0c, 0x12, 0x1d, 255) } else { Color(0xdf, 0xe6, 0xf0, 255) }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(x: i32, y: i32, w: i32, h: i32, scale: f64) -> Screen {
        Screen { x, y, w, h, scale }
    }

    #[test]
    fn a_window_nobody_should_see_is_never_made_on_a_monitor() {
        let desks: Vec<Vec<Screen>> = vec![
            vec![s(0, 0, 1366, 768, 1.0)],
            vec![s(0, 0, 1920, 1080, 1.25), s(1920, 0, 1920, 1080, 1.0)],
            // the projector on the left, above, below; three in a row; a 4K laptop
            vec![s(0, 0, 1920, 1080, 1.0), s(-1280, 0, 1280, 720, 1.0)],
            vec![s(0, 0, 1920, 1080, 1.5), s(200, -1080, 1920, 1080, 1.0)],
            vec![s(0, 0, 1366, 768, 1.0), s(0, 768, 1920, 1080, 1.0)],
            vec![s(0, 0, 3840, 2160, 2.0), s(3840, 0, 1920, 1080, 1.0), s(5760, 0, 1024, 768, 1.0)],
        ];
        for d in desks {
            let p = outside(&d).unwrap_or_else(|| panic!("no place: {d:?}"));
            let (x, y) = made_at(&d, p).expect("tao takes it");
            for (w, h) in [(1920, 1080), (3840, 2160)] {
                for m in &d {
                    let over = x < m.x + m.w && x + w > m.x && y < m.y + m.h && y + h > m.y;
                    assert!(!over, "{w}x{h} at {x},{y} is seen on {m:?} of {d:?}");
                }
            }
        }
        // the old place was on no monitor: that is what put the white windows on the desk
        assert_eq!(made_at(&[s(0, 0, 1920, 1080, 1.0)], (-20000.0, 0.0)), None);
        assert_eq!(outside(&[]), None);
    }
}
