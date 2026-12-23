//! EasyWorship's Options dialog: per-output settings (monitor, full screen or a
//! custom position and size, screen margins, alpha channel, the output's own song
//! and scripture themes, logo/blank behaviour, show on startup), service intervals
//! and the song usage report for CCLI.

use crate::{Error, Result};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Margins {
    pub left: u32,
    pub right: u32,
    pub top: u32,
    pub bottom: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OutputConfig {
    pub role: String,
    pub name: String,
    /// Index and name of the monitor; the name lets it be found again if Windows
    /// numbers the monitors differently next time.
    pub display_index: Option<usize>,
    pub display_name: Option<String>,
    /// None = fill the monitor. Otherwise pixels from the monitor's top-left.
    pub custom: Option<Rect>,
    pub margins: Margins,
    /// See-through background (for keying hardware or capture); otherwise black.
    pub alpha: bool,
    /// Older settings: the songs theme and scripture theme chosen separately (read, and kept,
    /// but `theme_id` is what counts now).
    pub song_theme_id: Option<i64>,
    pub scripture_theme_id: Option<i64>,
    /// The one theme this screen shows: its songs layout for songs, its scripture layout for
    /// readings. None: the service's theme (the lower-third theme on a lower-third screen).
    #[serde(default)]
    pub theme_id: Option<i64>,
    /// Takes the background picked from the Backgrounds panel (None: a full screen does, the
    /// others do not).
    #[serde(default)]
    pub takes_backgrounds: Option<bool>,
    /// logo | blank | transparent | ignore
    pub on_logo: String,
    /// blank | transparent | ignore
    pub on_blank: String,
    pub show_on_startup: bool,
    /// EasyWorship's "NDI Stream" output monitor: this output is sent over NDI in this
    /// format instead of opening on a monitor (None = a monitor or custom position).
    #[serde(default)]
    pub ndi: Option<NdiFormat>,
    /// What the screen shows (as ProPresenter's looks): full | lower | stage | words | media | board
    #[serde(default = "full_look")]
    pub look: String,
    /// A stage screen's own layout (JSON, as Settings → Stage display); None = the shared one.
    #[serde(default)]
    pub stage_layout: Option<String>,
    /// Corner pin (keystone): how far each corner moves, in % of the width and height —
    /// [top-left x, y, top-right x, y, bottom-right x, y, bottom-left x, y]; positive is inward.
    #[serde(default)]
    pub pin: Option<[f32; 8]>,
    /// Edge blending: the part of the whole picture this screen shows (a projector wall).
    #[serde(default)]
    pub region: Option<Region>,
    #[serde(default)]
    pub blend: Option<Blend>,
    /// An alignment grid over the picture while setting up corners and blends.
    #[serde(default)]
    pub grid: bool,
    /// Large print on this screen: bigger, bold, white on black (older members, a far wall).
    #[serde(default)]
    pub large_print: bool,
    /// Which layers this screen shows (as ProPresenter's screens in a look, FreeShow's
    /// style layers); None = what its look shows (a lower third: no media).
    #[serde(default)]
    pub layers: Option<Layers>,
    /// ProPresenter's mask: only this part of the screen shows (an odd-shaped wall, a
    /// round screen); the rest stays black.
    #[serde(default)]
    pub mask: Option<Mask>,
    /// The look "canvas": the screen split into views (see `canvas`).
    #[serde(default)]
    pub canvas: Option<crate::canvas::Canvas>,
}

/// A screen's mask: the edges kept black, in % of the screen, with rounded corners or an
/// ellipse.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Mask {
    /// "rect" or "ellipse"
    #[serde(default = "rect")]
    pub shape: MaskShape,
    pub top: f32,
    pub right: f32,
    pub bottom: f32,
    pub left: f32,
    /// corner rounding, % of the smaller side (rect only)
    #[serde(default)]
    pub radius: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MaskShape {
    Rect,
    Ellipse,
}

fn rect() -> MaskShape {
    MaskShape::Rect
}

/// A screen's layers: pictures and videos, the words, props (logos, bugs), and messages
/// (alerts, subtitles).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Layers {
    pub media: bool,
    pub words: bool,
    pub props: bool,
    pub messages: bool,
}

/// What each look shows when the screen has not chosen its own layers.
pub fn look_layers(look: &str) -> Layers {
    match look {
        "lower" => Layers { media: true, words: true, props: true, messages: true },
        "words" => Layers { media: false, words: true, props: false, messages: true },
        "media" => Layers { media: true, words: false, props: true, messages: false },
        "stage" | "board" => Layers { media: false, words: true, props: false, messages: false },
        _ => Layers { media: true, words: true, props: true, messages: true },
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct NdiFormat {
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    /// Everything this computer plays goes out with the picture.
    #[serde(default)]
    pub sound: bool,
}

/// Sent over NDI with real transparency: a lower third always, and any screen of slides or a
/// canvas with its alpha channel on (the stage display and the hymn board are solid).
pub fn see_through(look: &str, alpha: bool) -> bool {
    look == "lower" || (alpha && !matches!(look, "stage" | "board"))
}

/// What saving a screen means for its NDI stream.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum NdiStep {
    /// Nothing the stream needs to know (or no stream).
    Keep,
    Start,
    /// Its name, size, rate or see-through drawing changed: stop, then start again.
    Restart,
    /// Only the sound is switched on or off.
    Sound,
    Stop,
}

/// Compares a screen before and after saving; `sending` = its stream runs now. A stream the
/// operator closed stays closed until he opens it.
pub fn ndi_step(before: Option<&OutputConfig>, after: &OutputConfig, sending: bool) -> NdiStep {
    let Some(f) = after.ndi else { return if sending { NdiStep::Stop } else { NdiStep::Keep } };
    let Some((b, old)) = before.and_then(|b| b.ndi.map(|n| (b, n))) else { return NdiStep::Start };
    if !sending {
        return NdiStep::Keep;
    }
    let drawn = |c: &OutputConfig, n: NdiFormat| (c.name.trim().to_string(), n.width, n.height, n.fps, see_through(&c.look, c.alpha));
    if drawn(b, old) != drawn(after, f) {
        NdiStep::Restart
    } else if old.sound != f.sound {
        NdiStep::Sound
    } else {
        NdiStep::Keep
    }
}

#[derive(Serialize, Deserialize, Default)]
struct Extra {
    #[serde(default)]
    ndi: Option<NdiFormat>,
    display_index: Option<usize>,
    custom: Option<Rect>,
    #[serde(default)]
    margins: Margins,
    #[serde(default)]
    alpha: bool,
    song_theme_id: Option<i64>,
    scripture_theme_id: Option<i64>,
    #[serde(default)]
    theme_id: Option<i64>,
    #[serde(default)]
    takes_backgrounds: Option<bool>,
    #[serde(default)]
    show_on_startup: bool,
    #[serde(default)]
    look: Option<String>,
    #[serde(default)]
    stage_layout: Option<String>,
    #[serde(default)]
    pin: Option<[f32; 8]>,
    #[serde(default)]
    region: Option<Region>,
    #[serde(default)]
    blend: Option<Blend>,
    #[serde(default)]
    grid: bool,
    #[serde(default)]
    large_print: bool,
    #[serde(default)]
    layers: Option<Layers>,
    #[serde(default)]
    mask: Option<Mask>,
    #[serde(default)]
    canvas: Option<crate::canvas::Canvas>,
}

/// The part of the whole picture a screen shows, in % (left 0, width 55 = the left projector).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Region {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// How wide the soft edge is on each side (% of this screen), and the projectors' gamma.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Blend {
    pub left: f32,
    pub right: f32,
    pub top: f32,
    pub bottom: f32,
    pub gamma: f32,
}

fn full_look() -> String {
    "full".into()
}

/// The looks a screen can have.
pub const LOOKS: [&str; 7] = ["full", "lower", "stage", "words", "media", "board", "canvas"];

/// The look of the first three screens when none is saved (as before screens).
fn default_look(role: &str) -> &'static str {
    match role {
        "alternate" => "lower",
        "foldback" => "stage",
        _ => "full",
    }
}

fn bad(msg: impl Into<String>) -> Error {
    Error::Format("Output".into(), "output", msg.into())
}

pub fn outputs(conn: &Connection) -> Result<Vec<OutputConfig>> {
    // every screen: the first three in their usual order, then the added ones
    let mut st = conn.prepare("SELECT role, name, display_name, bounds_json, on_logo, on_blank FROM output WHERE role NOT IN ('ndi', 'stage_web') ORDER BY CASE role WHEN 'main' THEN 0 WHEN 'alternate' THEN 1 WHEN 'foldback' THEN 2 ELSE 3 END, id")?;
    let v = st
        .query_map([], |r| {
            let extra: Extra = r.get::<_, Option<String>>(3)?.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default();
            Ok(OutputConfig {
                role: r.get(0)?,
                name: r.get(1)?,
                display_name: r.get(2)?,
                display_index: extra.display_index,
                custom: extra.custom,
                margins: extra.margins,
                alpha: extra.alpha,
                song_theme_id: extra.song_theme_id,
                scripture_theme_id: extra.scripture_theme_id,
                // a screen set up before themes went one per screen: its songs theme
                theme_id: extra.theme_id.or(extra.song_theme_id),
                takes_backgrounds: extra.takes_backgrounds,
                on_logo: r.get(4)?,
                on_blank: r.get(5)?,
                show_on_startup: extra.show_on_startup,
                ndi: extra.ndi,
                look: extra.look.clone().filter(|l| LOOKS.contains(&l.as_str())).unwrap_or_else(|| default_look(&r.get::<_, String>(0).unwrap_or_default()).to_string()),
                stage_layout: extra.stage_layout.clone(),
                pin: extra.pin,
                region: extra.region,
                blend: extra.blend,
                grid: extra.grid,
                large_print: extra.large_print,
                layers: extra.layers,
                mask: extra.mask,
                canvas: extra.canvas.clone(),
            })
        })?
        .collect::<std::result::Result<_, _>>()?;
    Ok(v)
}

pub fn output(conn: &Connection, role: &str) -> Result<OutputConfig> {
    outputs(conn)?.into_iter().find(|o| o.role == role).ok_or_else(|| bad(format!("No output called {role}.")))
}

pub fn save_output(conn: &Connection, c: &OutputConfig) -> Result<()> {
    if let Some(r) = c.custom {
        if r.w < 64 || r.h < 64 {
            return Err(bad("The output must be at least 64 × 64 pixels."));
        }
    }
    let m = c.margins;
    if m.left + m.right > 2000 || m.top + m.bottom > 2000 {
        return Err(bad("Those margins leave no room for the slides."));
    }
    if !["logo", "blank", "transparent", "ignore"].contains(&c.on_logo.as_str()) || !["blank", "transparent", "ignore"].contains(&c.on_blank.as_str()) {
        return Err(bad("Unknown logo or blank behaviour."));
    }
    if let Some(f) = c.ndi {
        let ok = matches!((f.width, f.height), (1280, 720) | (1920, 1080) | (1024, 768) | (3840, 2160)) && matches!(f.fps, 24 | 25 | 30 | 50 | 60);
        if !ok {
            return Err(bad("Choose one of the listed NDI formats."));
        }
    }
    let extra = Extra {
        ndi: c.ndi,
        display_index: c.display_index,
        custom: c.custom,
        margins: c.margins,
        alpha: c.alpha,
        song_theme_id: c.song_theme_id,
        scripture_theme_id: c.scripture_theme_id,
        theme_id: c.theme_id,
        takes_backgrounds: c.takes_backgrounds,
        show_on_startup: c.show_on_startup,
        look: Some(c.look.clone()),
        stage_layout: c.stage_layout.clone().filter(|l| !l.trim().is_empty()),
        pin: c.pin,
        region: c.region,
        blend: c.blend,
        grid: c.grid,
        large_print: c.large_print,
        layers: c.layers,
        mask: c.mask,
        canvas: c.canvas.clone(),
    };
    if let Some(cv) = &c.canvas {
        crate::canvas::check(cv).map_err(bad)?;
    }
    if let Some(m) = c.mask {
        let edges = [m.top, m.right, m.bottom, m.left, m.radius];
        if edges.iter().any(|v| !v.is_finite() || *v < 0.0 || *v > 50.0) || m.left + m.right >= 95.0 || m.top + m.bottom >= 95.0 {
            return Err(bad("A mask keeps each edge 0–50 % and leaves some of the screen showing."));
        }
    }
    if let Some(p) = c.pin {
        if p.iter().any(|v| !v.is_finite() || v.abs() > 45.0) {
            return Err(bad("Corner pins move a corner at most 45 % of the screen."));
        }
    }
    if let Some(r) = c.region {
        let ok = [r.x, r.y, r.w, r.h].iter().all(|v| v.is_finite()) && r.w >= 5.0 && r.h >= 5.0 && r.x >= 0.0 && r.y >= 0.0 && r.x + r.w <= 100.01 && r.y + r.h <= 100.01;
        if !ok {
            return Err(bad("The part of the picture must lie inside it (at least 5 % wide and high)."));
        }
    }
    if let Some(b) = c.blend {
        if [b.left, b.right, b.top, b.bottom].iter().any(|v| !v.is_finite() || *v < 0.0 || *v > 50.0) || !(1.0..=3.0).contains(&b.gamma) {
            return Err(bad("Blend widths are 0–50 % and the gamma 1.0–3.0 (usually 2.2)."));
        }
    }
    if let Some(l) = &c.stage_layout {
        if !l.trim().is_empty() && serde_json::from_str::<serde_json::Value>(l).is_err() {
            return Err(bad("That stage layout is damaged."));
        }
    }
    if !LOOKS.contains(&c.look.as_str()) {
        return Err(bad("Unknown look for the screen."));
    }
    if c.name.trim().is_empty() {
        return Err(bad("Give the screen a name."));
    }
    let n = conn.execute(
        "UPDATE output SET name = ?2, display_name = ?3, bounds_json = ?4, on_logo = ?5, on_blank = ?6 WHERE role = ?1",
        params![c.role, c.name.trim(), c.display_name, serde_json::to_string(&extra)?, c.on_logo, c.on_blank],
    )?;
    if n == 0 {
        return Err(bad(format!("No output called {}.", c.role)));
    }
    Ok(())
}

/// Adds a screen (as ProPresenter): a name and a look; returns its id ("screen-4").
pub fn add_output(conn: &Connection, name: &str, look: &str) -> Result<String> {
    if !LOOKS.contains(&look) {
        return Err(bad("Unknown look for the screen."));
    }
    if name.trim().is_empty() {
        return Err(bad("Give the screen a name."));
    }
    let next: i64 = conn.query_row("SELECT coalesce(max(id), 0) + 1 FROM output", [], |r| r.get(0))?;
    let role = format!("screen-{next}");
    let (on_logo, on_blank) = match look {
        "lower" => ("transparent", "transparent"),
        "stage" => ("blank", "blank"),
        _ => ("logo", "blank"),
    };
    let extra = serde_json::json!({ "look": look });
    conn.execute(
        "INSERT INTO output (name, role, bounds_json, on_logo, on_blank) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![name.trim(), role, extra.to_string(), on_logo, on_blank],
    )?;
    Ok(role)
}

/// Removes an added screen (the main screen stays).
pub fn remove_output(conn: &Connection, role: &str) -> Result<()> {
    if role == "main" {
        return Err(bad("The main screen cannot be removed."));
    }
    conn.execute("DELETE FROM output WHERE role = ?1", [role])?;
    Ok(())
}

/// Which monitor to use: the saved name if that monitor is still connected
/// (Windows may renumber monitors), else the saved index if it exists.
pub fn pick_display(c: &OutputConfig, connected: &[String]) -> Option<usize> {
    if let Some(name) = &c.display_name {
        if let Some(i) = connected.iter().position(|n| n == name) {
            return Some(i);
        }
    }
    c.display_index.filter(|i| *i < connected.len())
}

// ---------- service intervals ----------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Interval {
    pub id: Option<i64>,
    pub name: String,
    /// 0 Sunday … 6 Saturday, -1 every day
    pub weekday: i32,
    pub start: String,
    pub end: String,
}

fn hhmm(s: &str) -> Option<u32> {
    let (h, m) = s.trim().split_once(':')?;
    let (h, m): (u32, u32) = (h.parse().ok()?, m.parse().ok()?);
    (h < 24 && m < 60).then_some(h * 60 + m)
}

pub fn intervals(conn: &Connection) -> Result<Vec<Interval>> {
    let mut st = conn.prepare("SELECT id, name, weekday, start, end FROM service_interval ORDER BY weekday, start")?;
    let v = st.query_map([], |r| Ok(Interval { id: r.get(0)?, name: r.get(1)?, weekday: r.get(2)?, start: r.get(3)?, end: r.get(4)? }))?.collect::<std::result::Result<_, _>>()?;
    Ok(v)
}

pub fn save_interval(conn: &Connection, i: &Interval) -> Result<i64> {
    let (Some(a), Some(b)) = (hhmm(&i.start), hhmm(&i.end)) else { return Err(bad("Times are like 07:00 and 09:30.")) };
    if a >= b {
        return Err(bad("The service must end after it starts."));
    }
    if i.name.trim().is_empty() {
        return Err(bad("Give the service a name, e.g. First service."));
    }
    match i.id {
        Some(id) => {
            conn.execute("UPDATE service_interval SET name=?2, weekday=?3, start=?4, end=?5 WHERE id=?1", params![id, i.name.trim(), i.weekday, i.start.trim(), i.end.trim()])?;
            Ok(id)
        }
        None => {
            conn.execute("INSERT INTO service_interval (name, weekday, start, end) VALUES (?1, ?2, ?3, ?4)", params![i.name.trim(), i.weekday, i.start.trim(), i.end.trim()])?;
            Ok(conn.last_insert_rowid())
        }
    }
}

pub fn delete_interval(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM service_interval WHERE id = ?1", [id])?;
    Ok(())
}

/// The interval covering a local weekday and minute of the day.
pub fn interval_at(list: &[Interval], weekday: i32, minute: u32) -> Option<String> {
    list.iter()
        .find(|i| (i.weekday == -1 || i.weekday == weekday) && hhmm(&i.start).map_or(false, |a| minute >= a) && hhmm(&i.end).map_or(false, |b| minute < b))
        .map(|i| i.name.clone())
}

/// The interval happening now, by this computer's local time.
pub fn current_interval(conn: &Connection) -> Result<Option<String>> {
    let (wd, hm): (String, String) = conn.query_row("SELECT strftime('%w','now','localtime'), strftime('%H:%M','now','localtime')", [], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(interval_at(&intervals(conn)?, wd.parse().unwrap_or(0), hhmm(&hm).unwrap_or(0)))
}

/// Records a song going live, with the service interval it happened in.
pub fn log_song_use(conn: &Connection, schedule_id: Option<i64>, song_id: i64) -> Result<()> {
    let interval = current_interval(conn)?;
    conn.execute("INSERT INTO usage_log (song_id, schedule_id, interval_name) VALUES (?1, ?2, ?3)", params![song_id, schedule_id, interval])?;
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
pub struct UsageRow {
    pub title: String,
    pub numbers: String,
    pub author: String,
    pub copyright: String,
    pub ccli: String,
    pub interval: String,
    pub uses: i64,
    pub first: String,
    pub last: String,
}

/// Songs used between two dates (inclusive, YYYY-MM-DD), grouped by service interval.
/// A song shown several times in one service counts once.
pub fn usage_report(conn: &Connection, from: &str, to: &str) -> Result<Vec<UsageRow>> {
    let mut st = conn.prepare(
        "SELECT s.title,
                coalesce((SELECT group_concat(h.code || ' ' || n.number, ', ') FROM song_number n JOIN hymnal h ON h.id = n.hymnal_id WHERE n.song_id = s.id), ''),
                coalesce(s.author, ''), coalesce(s.copyright, ''), coalesce(s.ccli, ''),
                coalesce(u.interval_name, 'Other times'),
                count(DISTINCT date(u.used_at, 'localtime') || coalesce(u.interval_name, '') || coalesce(u.schedule_id, '')),
                min(date(u.used_at, 'localtime')), max(date(u.used_at, 'localtime'))
         FROM usage_log u JOIN song s ON s.id = u.song_id
         WHERE date(u.used_at, 'localtime') BETWEEN ?1 AND ?2
         GROUP BY s.id, u.interval_name ORDER BY 6, 7 DESC, s.title",
    )?;
    let v = st
        .query_map(params![from, to], |r| {
            Ok(UsageRow {
                title: r.get(0)?,
                numbers: r.get(1)?,
                author: r.get(2)?,
                copyright: r.get(3)?,
                ccli: r.get(4)?,
                interval: r.get(5)?,
                uses: r.get(6)?,
                first: r.get(7)?,
                last: r.get(8)?,
            })
        })?
        .collect::<std::result::Result<_, _>>()?;
    Ok(v)
}

/// The report as CSV, ready for a spreadsheet or the CCLI website.
pub fn usage_csv(rows: &[UsageRow]) -> String {
    let q = |s: &str| format!("\"{}\"", s.replace('"', "\"\""));
    let mut out = String::from("Service,Title,Hymn numbers,Author,Copyright,CCLI song number,Times used,First used,Last used\r\n");
    for r in rows {
        out.push_str(&format!("{},{},{},{},{},{},{},{},{}\r\n", q(&r.interval), q(&r.title), q(&r.numbers), q(&r.author), q(&r.copyright), q(&r.ccli), r.uses, r.first, r.last));
    }
    out
}

#[cfg(test)]
mod ndi_tests {
    #[test]
    fn ndi_stream_is_kept_with_the_output() {
        let c = crate::db::open_memory().unwrap();
        let mut main = super::output(&c, "main").unwrap();
        assert_eq!(main.ndi, None);
        main.ndi = Some(super::NdiFormat { width: 1280, height: 720, fps: 60, sound: false });
        super::save_output(&c, &main).unwrap();
        assert_eq!(super::output(&c, "main").unwrap().ndi, Some(super::NdiFormat { width: 1280, height: 720, fps: 60, sound: false }));
        main.ndi = Some(super::NdiFormat { width: 777, height: 720, fps: 60, sound: false });
        assert!(super::save_output(&c, &main).is_err());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn output_settings_round_trip() {
        let c = crate::db::open_memory().unwrap();
        let all = outputs(&c).unwrap();
        assert_eq!(all.iter().map(|o| o.role.as_str()).collect::<Vec<_>>(), vec!["main", "alternate", "foldback"]);
        let mut m = output(&c, "main").unwrap();
        m.display_index = Some(1);
        m.display_name = Some("EPSON PJ".into());
        m.custom = Some(Rect { x: 0, y: 0, w: 1920, h: 1080 });
        m.margins = Margins { left: 40, right: 40, top: 20, bottom: 60 };
        m.song_theme_id = Some(3);
        m.theme_id = Some(3);
        m.show_on_startup = true;
        save_output(&c, &m).unwrap();
        assert_eq!(output(&c, "main").unwrap(), m);
        m.custom = Some(Rect { x: 0, y: 0, w: 10, h: 10 });
        assert!(save_output(&c, &m).is_err());
        m.on_logo = "sparkle".into();
        assert!(save_output(&c, &output(&c, "main").unwrap()).is_ok());
        assert!(save_output(&c, &m).is_err());
    }

    #[test]
    fn a_canvas_is_saved_with_the_screen_and_checked() {
        let c = crate::db::open_memory().unwrap();
        let mut m = output(&c, "main").unwrap();
        m.look = "canvas".into();
        m.canvas = Some(crate::canvas::templates()[2].canvas.clone());
        save_output(&c, &m).unwrap();
        let back = output(&c, "main").unwrap();
        assert_eq!(back.look, "canvas");
        assert_eq!(back.canvas.as_ref().unwrap().views.len(), 3);
        m.canvas.as_mut().unwrap().views[0].w = 0.5;
        assert!(save_output(&c, &m).is_err(), "a view too small is refused");
    }

    #[test]
    fn monitor_found_again_by_name() {
        let mut c = OutputConfig {
            role: "main".into(), name: "Main".into(), display_index: Some(1), display_name: Some("EPSON PJ".into()), custom: None,
            margins: Margins::default(), alpha: false, song_theme_id: None, scripture_theme_id: None, theme_id: None, takes_backgrounds: None, on_logo: "logo".into(), on_blank: "blank".into(), show_on_startup: true,
            look: "full".into(),
            stage_layout: None,
            pin: None,
            region: None,
            blend: None,
            grid: false,
            large_print: false,
            layers: None,
            mask: None,
            canvas: None,
            ndi: None,
        };
        let now = vec!["EPSON PJ".to_string(), "Laptop".to_string()];
        assert_eq!(pick_display(&c, &now), Some(0), "renumbered: found by name");
        assert_eq!(pick_display(&c, &["Laptop".to_string()]), None, "projector unplugged: not the laptop screen");
        c.display_name = None;
        assert_eq!(pick_display(&c, &now), Some(1));
    }

    #[test]
    fn intervals_and_usage_report() {
        let c = crate::db::open_memory().unwrap();
        let first = Interval { id: None, name: "First service".into(), weekday: 0, start: "07:00".into(), end: "09:30".into() };
        save_interval(&c, &first).unwrap();
        save_interval(&c, &Interval { id: None, name: "Bible study".into(), weekday: 3, start: "18:30".into(), end: "20:00".into() }).unwrap();
        assert!(save_interval(&c, &Interval { start: "10:00".into(), end: "09:00".into(), ..first.clone() }).is_err());
        let list = intervals(&c).unwrap();
        assert_eq!(interval_at(&list, 0, 8 * 60), Some("First service".into()));
        assert_eq!(interval_at(&list, 0, 10 * 60), None);
        assert_eq!(interval_at(&list, 3, 19 * 60), Some("Bible study".into()));

        c.execute("INSERT INTO song (id, title, author, copyright, ccli) VALUES (1, 'MHB 1', 'Charles Wesley', 'Public Domain', NULL), (2, 'Way Maker', 'Sinach', '© 2016 Integrity', '7115744')", []).unwrap();
        for (song, sched, when, iv) in [(1, 10, "2026-11-08 07:30:00", "First service"), (1, 10, "2026-11-08 07:45:00", "First service"), (2, 10, "2026-11-08 08:00:00", "First service"), (2, 11, "2026-11-11 19:00:00", "Bible study")] {
            c.execute("INSERT INTO usage_log (song_id, schedule_id, used_at, interval_name) VALUES (?1, ?2, ?3, ?4)", params![song, sched, when, iv]).unwrap();
        }
        let rows = usage_report(&c, "2026-11-01", "2026-11-30").unwrap();
        let mhb = rows.iter().find(|r| r.title == "MHB 1").unwrap();
        assert_eq!(mhb.uses, 1, "shown twice in one service counts once");
        assert_eq!(rows.iter().filter(|r| r.title == "Way Maker").count(), 2, "one row per service interval");
        let csv = usage_csv(&rows);
        assert!(csv.starts_with("Service,Title") && csv.contains("\"7115744\""));
    }
}

#[cfg(test)]
mod screen_tests {
    use super::*;

    #[test]
    fn screens_as_propresenter() {
        let c = crate::db::open_memory().unwrap();
        let all = outputs(&c).unwrap();
        assert_eq!(all.iter().map(|o| (o.role.as_str(), o.look.as_str())).collect::<Vec<_>>(), vec![("main", "full"), ("alternate", "lower"), ("foldback", "stage")], "the first three keep their looks");
        let r = add_output(&c, "Overflow room", "words").unwrap();
        let r2 = add_output(&c, "Side screens", "media").unwrap();
        let all = outputs(&c).unwrap();
        assert_eq!(all.len(), 5);
        assert_eq!((all[3].role.as_str(), all[3].name.as_str(), all[3].look.as_str()), (r.as_str(), "Overflow room", "words"));
        // the look and the name can be changed and are kept
        let mut o = output(&c, &r2).unwrap();
        o.look = "lower".into();
        o.name = "Livestream 2".into();
        save_output(&c, &o).unwrap();
        assert_eq!(output(&c, &r2).unwrap().look, "lower");
        assert!(add_output(&c, "x", "sideways").is_err());
        // corners, a projector wall's part and its soft edges are kept, and checked
        let mut o = output(&c, &r).unwrap();
        o.pin = Some([2.0, 1.0, -1.5, 0.0, 0.0, 0.0, 0.0, 3.0]);
        o.region = Some(Region { x: 45.0, y: 0.0, w: 55.0, h: 100.0 });
        o.blend = Some(Blend { left: 18.0, right: 0.0, top: 0.0, bottom: 0.0, gamma: 2.2 });
        o.stage_layout = Some(r#"{"boxes":[]}"#.into());
        o.large_print = true;
        save_output(&c, &o).unwrap();
        assert!(output(&c, &r).unwrap().large_print, "large print is kept");
        // a lower third that sends videos to the stream after all
        assert!(look_layers("lower").media);
        o.layers = Some(Layers { media: true, words: true, props: false, messages: true });
        save_output(&c, &o).unwrap();
        assert_eq!(output(&c, &r).unwrap().layers, o.layers, "the screen's own layers are kept");
        o.mask = Some(Mask { shape: MaskShape::Ellipse, top: 5.0, right: 10.0, bottom: 5.0, left: 10.0, radius: 0.0 });
        save_output(&c, &o).unwrap();
        assert_eq!(output(&c, &r).unwrap().mask, o.mask, "the mask is kept");
        o.mask = Some(Mask { shape: MaskShape::Rect, top: 0.0, right: 50.0, bottom: 0.0, left: 50.0, radius: 0.0 });
        assert!(save_output(&c, &o).is_err(), "a mask that hides everything");
        o.mask = None;
        let back = output(&c, &r).unwrap();
        assert_eq!((back.pin, back.region, back.blend.map(|b| b.left), back.stage_layout.as_deref()), (o.pin, o.region, Some(18.0), Some(r#"{"boxes":[]}"#)));
        o.region = Some(Region { x: 60.0, y: 0.0, w: 55.0, h: 100.0 });
        assert!(save_output(&c, &o).is_err(), "a part outside the picture");
        o.region = None;
        o.pin = Some([60.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]);
        assert!(save_output(&c, &o).is_err(), "a corner moved too far");
        assert!(remove_output(&c, "main").is_err());
        remove_output(&c, &r).unwrap();
        assert_eq!(outputs(&c).unwrap().len(), 4);
    }

    #[test]
    fn a_stream_restarts_only_when_it_must() {
        use super::{ndi_step, NdiFormat, NdiStep};
        let c = crate::db::open_memory().unwrap();
        let plain = super::output(&c, "main").unwrap();
        let f = NdiFormat { width: 1920, height: 1080, fps: 30, sound: false };
        let on = super::OutputConfig { ndi: Some(f), ..plain.clone() };
        assert_eq!(ndi_step(Some(&plain), &on, false), NdiStep::Start, "NDI Stream chosen");
        assert_eq!(ndi_step(Some(&on), &plain, true), NdiStep::Stop, "back to a monitor");
        assert_eq!(ndi_step(Some(&on), &on, true), NdiStep::Keep);
        let changed = |p: &dyn Fn(&mut super::OutputConfig)| {
            let mut n = on.clone();
            p(&mut n);
            ndi_step(Some(&on), &n, true)
        };
        assert_eq!(changed(&|n| n.name = "Livestream".into()), NdiStep::Restart, "it carries the screen's name");
        assert_eq!(changed(&|n| n.ndi = Some(NdiFormat { fps: 60, ..f })), NdiStep::Restart);
        assert_eq!(changed(&|n| n.look = "lower".into()), NdiStep::Restart, "see-through is drawn another way");
        assert_eq!(changed(&|n| n.alpha = true), NdiStep::Restart, "see-through switched on");
        assert!(super::see_through("lower", false) && super::see_through("full", true) && super::see_through("canvas", true));
        assert!(!super::see_through("full", false) && !super::see_through("stage", true));
        assert_eq!(changed(&|n| n.look = "words".into()), NdiStep::Keep, "redrawn in place, no blink");
        assert_eq!(changed(&|n| n.theme_id = Some(3)), NdiStep::Keep);
        assert_eq!(changed(&|n| n.ndi = Some(NdiFormat { sound: true, ..f })), NdiStep::Sound, "the picture is not interrupted");
        let renamed = super::OutputConfig { name: "Livestream".into(), ..on.clone() };
        assert_eq!(ndi_step(Some(&on), &renamed, false), NdiStep::Keep, "closed by the operator: stays closed");
    }
}
