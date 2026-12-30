//! Titles: a lower third (or any graphic) designed once, whose words change: the name and
//! role of whoever speaks. Each part moves in and out by its own timing. The names are
//! prepared in a list; in Live, a click brings one on, over everything else.
//!
//! Places and sizes are for a picture 1920 wide and 1080 high; a screen of another shape
//! scales it by its width and keeps it at the nearest edge (see `live/titles.ts`).

use crate::options::OutputConfig;
use crate::{Error, Result};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

/// One movement of a layer: how, when it starts and how long it takes (ms).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Move {
    pub how: String,
    pub start: u32,
    pub len: u32,
    /// How it speeds up and slows down (None: the usual way for coming or going).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ease: Option<String>,
    /// How far it slides (1920ths of the width).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub by: Option<f32>,
}

/// A line around a part.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Edge {
    pub width: f32,
    pub color: String,
}

/// A shadow, or with no distance a glow.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Shade {
    pub x: f32,
    pub y: f32,
    pub blur: f32,
    pub color: String,
}

/// A movement that goes on while the title shows; once round takes `every` ms.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Round {
    pub how: String,
    pub every: u32,
}

/// A box that follows the words of these fields: as wide as the widest, plus `pad`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Grow {
    pub fields: Vec<usize>,
    pub pad: f32,
    /// Kept about its middle instead of its left edge.
    #[serde(default)]
    pub middle: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Layer {
    pub id: String,
    pub name: String,
    /// box | text | image
    pub kind: String,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    #[serde(rename = "in")]
    pub comes: Move,
    #[serde(rename = "out")]
    pub goes: Move,
    #[serde(default = "one")]
    pub opacity: f32,
    // boxes
    #[serde(default)]
    pub fill: String,
    /// A second colour: the box runs from `fill` to this one, at `angle` degrees.
    #[serde(default)]
    pub fill2: Option<String>,
    #[serde(default)]
    pub angle: f32,
    /// Strips of colour side by side (a woven border) instead of one colour.
    #[serde(default)]
    pub strips: Vec<String>,
    #[serde(default)]
    pub round: f32,
    #[serde(default)]
    pub grow: Option<Grow>,
    // words
    /// Which of the title's fields it shows (None: always `text`).
    #[serde(default)]
    pub field: Option<usize>,
    #[serde(default)]
    pub text: String,
    /// A countdown or the clock instead of words.
    #[serde(default)]
    pub live: Option<Ticking>,
    #[serde(default)]
    pub font: String,
    #[serde(default)]
    pub size: f32,
    #[serde(default)]
    pub weight: u32,
    #[serde(default)]
    pub italic: bool,
    #[serde(default)]
    pub capitals: bool,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub align: String,
    #[serde(default)]
    pub shadow: bool,
    // pictures ("media:<path>"); with `field`, each line of the list has its own
    #[serde(default)]
    pub src: String,
    // finer details; a title without them is stored as before
    /// A box's shape, or the shape a picture is cut to (SHAPES; None: a rectangle).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shape: Option<String>,
    /// How deep the slant, point or cut of the shape is.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cut: Option<f32>,
    /// Four corners of their own: top left, top right, bottom right, bottom left.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub corners: Option<Vec<f32>>,
    /// How the strips lie: across | down | slant | weave; and how wide each is.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strip_way: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strip: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edge: Option<Edge>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shade: Option<Shade>,
    /// Turned by so many degrees.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turn: Option<f32>,
    /// Room between the letters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spacing: Option<f32>,
    /// Several lines of words in the part's own space.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lines: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_height: Option<f32>,
    /// top | middle | bottom
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub valign: Option<String>,
    /// Words blended from `color` to this one, at `angle`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color2: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub underline: Option<bool>,
    /// contain | cover
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub round_way: Option<Round>,
    /// Kept in the design but not shown.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hidden: Option<bool>,
    /// The designer does not take hold of it on the picture.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<bool>,
}

/// Words that change by themselves.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Ticking {
    /// `to`: "minutes" (from when the title comes on), "time" (a time of day, `at`) or
    /// "timer" (the timer that runs in Live).
    Countdown {
        to: String,
        #[serde(default)]
        minutes: f64,
        #[serde(default)]
        at: String,
    },
    Clock {
        #[serde(default)]
        seconds: bool,
    },
}

fn one() -> f32 {
    1.0
}
fn yes() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Title {
    pub id: Option<i64>,
    pub name: String,
    /// What changes with every name: "Name", "Role".
    pub fields: Vec<String>,
    /// The fields that are numbers (scores), changed with + and - while the title shows.
    #[serde(default)]
    pub numbers: Vec<usize>,
    /// The fields that are pictures ("media:<path>"): a speaker's photo.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pictures: Vec<usize>,
    pub layers: Vec<Layer>,
    /// The list: one row for each person, one value for each field.
    #[serde(default)]
    pub rows: Vec<Vec<String>>,
    /// Leaves by itself after this many seconds (None: when it is clicked).
    #[serde(default)]
    pub stay: Option<u32>,
    /// Leaves when its own countdown reaches zero.
    #[serde(default)]
    pub ends: bool,
    /// The next name changes only the words; the bar stays.
    #[serde(default = "yes")]
    pub swap: bool,
    /// The lower third's own words step aside while it shows there.
    #[serde(default = "yes")]
    pub aside: bool,
    /// The screens it shows on, by role; empty: every lower third, or the main screen when
    /// there is none.
    #[serde(default)]
    pub screens: Vec<String>,
    /// The spreadsheet the list comes from, to be read again.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sheet: Option<Sheet>,
}

/// A file or an https link, whether its first row holds headings, and each field's column.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Sheet {
    pub at: String,
    pub heads: bool,
    pub columns: Vec<Option<usize>>,
}

pub const COMES: [&str; 25] = [
    "open-left", "open-right", "open-middle", "open-up", "open-down", "open-slant", "rise", "drop", "slide-left", "slide-right", "slide-up", "slide-down", "grow", "widen", "raise", "big", "turn", "flip", "blur", "letters", "words", "type",
    "fade", "none", "pop",
];
pub const GOES: [&str; 25] = [
    "close-left", "close-right", "close-middle", "close-down", "close-up", "close-slant", "sink", "lift", "slide-left", "slide-right", "slide-up", "slide-down", "shrink", "narrow", "flatten", "big", "turn", "flip", "blur", "letters", "words", "type",
    "fade", "none", "pop",
];
const EASES: [&str; 6] = ["smooth", "soft", "quick", "back", "bounce", "even"];
const ROUNDS: [&str; 8] = ["pulse", "breathe", "blink", "float", "sway", "spin", "shine", "scroll"];
pub const SHAPES: [&str; 17] = ["rect", "oval", "slant", "slant-back", "slope", "slope-start", "trapezoid", "arrow", "chevron", "flag", "ribbon", "cut", "hexagon", "diamond", "triangle", "wave", "cross"];
/// The longest a movement may run, and the longest list kept.
const LONGEST: u32 = 5000;

fn bad(m: impl Into<String>) -> Error {
    Error::Format("Title".into(), "title", m.into())
}

pub fn check(t: &Title) -> std::result::Result<(), String> {
    if t.name.trim().is_empty() {
        return Err("Give the title a name.".into());
    }
    if t.layers.is_empty() || t.layers.len() > 60 {
        return Err("A title has 1 to 60 parts.".into());
    }
    if t.fields.len() > 10 {
        return Err("At most 10 texts can change.".into());
    }
    if t.rows.len() > 1000 {
        return Err("The list holds up to 1000 names.".into());
    }
    if t.stay.is_some_and(|n| !(2..=3600).contains(&n)) {
        return Err("It can leave by itself after 2 seconds to an hour.".into());
    }
    if t.numbers.iter().any(|f| *f >= t.fields.len()) {
        return Err("A score points to a text that is not there.".into());
    }
    if t.pictures.iter().any(|f| *f >= t.fields.len() || t.numbers.contains(f)) {
        return Err("A picture points to a text that is not there.".into());
    }
    for l in &t.layers {
        if let Some(Ticking::Countdown { to, minutes, at }) = &l.live {
            let ok = match to.as_str() {
                "minutes" => minutes.is_finite() && *minutes > 0.0 && *minutes <= 1440.0,
                "time" => crate::cues::parse_clock(at, 0, 0).is_some(),
                "timer" => true,
                _ => false,
            };
            if !ok {
                return Err(format!("The countdown “{}” needs a number of minutes, or a time such as 9:30.", l.name));
            }
        }
        let ok = ["box", "text", "image"].contains(&l.kind.as_str())
            && [l.x, l.y, l.w, l.h, l.size, l.round, l.angle].iter().all(|n| n.is_finite() && n.abs() <= 8000.0)
            && l.w > 0.0
            && l.h > 0.0
            && (0.0..=1.0).contains(&l.opacity)
            && COMES.contains(&l.comes.how.as_str())
            && GOES.contains(&l.goes.how.as_str())
            && [&l.comes, &l.goes].iter().all(|m| m.start + m.len <= LONGEST)
            && l.field.is_none_or(|f| f < t.fields.len())
            && (l.live.is_none() || (l.kind == "text" && l.field.is_none()))
            && fine(l)
            && l.field.is_none_or(|f| (l.kind == "image") == t.pictures.contains(&f))
            && l.grow.as_ref().is_none_or(|g| g.fields.iter().all(|f| *f < t.fields.len()));
        if !ok {
            return Err(format!("The part “{}” has a place, movement or field that does not work.", l.name));
        }
    }
    Ok(())
}

/// The finer details of a part are ones the screens know.
fn fine(l: &Layer) -> bool {
    let within = |n: &Option<f32>, a: f32, b: f32| n.is_none_or(|n| (a..=b).contains(&n));
    let one_of = |s: &Option<String>, all: &[&str]| s.as_ref().is_none_or(|s| all.contains(&s.as_str()));
    one_of(&l.shape, &SHAPES)
        && one_of(&l.strip_way, &["across", "down", "slant", "weave"])
        && one_of(&l.valign, &["top", "middle", "bottom"])
        && one_of(&l.fit, &["contain", "cover"])
        && [&l.comes, &l.goes].iter().all(|m| one_of(&m.ease, &EASES) && within(&m.by, 0.0, 4000.0))
        && within(&l.cut, 0.0, 2000.0)
        && within(&l.strip, 4.0, 600.0)
        && within(&l.turn, -360.0, 360.0)
        && within(&l.spacing, -20.0, 200.0)
        && within(&l.line_height, 0.6, 3.0)
        && l.corners.as_ref().is_none_or(|c| c.len() == 4 && c.iter().all(|n| (0.0..=1200.0).contains(n)))
        && l.edge.as_ref().is_none_or(|e| (0.0..=200.0).contains(&e.width))
        && l.shade.as_ref().is_none_or(|s| [s.x, s.y].iter().all(|n| n.abs() <= 400.0) && (0.0..=400.0).contains(&s.blur))
        && l.round_way.as_ref().is_none_or(|r| ROUNDS.contains(&r.how.as_str()) && (200..=120_000).contains(&r.every))
}

/// The screens it shows on now: Main, or those chosen. Never a lower third (the stream keeps
/// its words to itself): a title once set to one shows on Main.
pub fn plays_on(t: &Title, all: &[OutputConfig]) -> Vec<String> {
    let chosen: Vec<&String> = t.screens.iter().filter(|r| !all.iter().any(|c| c.role == **r && c.look == "lower")).collect();
    if chosen.is_empty() {
        return vec!["main".into()];
    }
    all.iter().filter(|c| !matches!(c.look.as_str(), "stage" | "board" | "lower") && chosen.contains(&&c.role)).map(|c| c.role.clone()).collect()
}

/// The moment the title's own countdown reaches zero, when it comes on at `now` (Unix ms).
/// A time of day that passed more than an hour ago means tomorrow's.
pub fn counts_to(t: &Title, now: i64, utc_offset_ms: i64) -> Option<i64> {
    t.layers.iter().find_map(|l| match &l.live {
        Some(Ticking::Countdown { to, minutes, .. }) if to == "minutes" => Some(now + (minutes * 60_000.0) as i64),
        Some(Ticking::Countdown { to, at, .. }) if to == "time" => crate::cues::parse_clock(at, now, utc_offset_ms).map(|x| if x < now - 3_600_000 { x + 86_400_000 } else { x }),
        _ => None,
    })
}

/// The number in a score's words ("" is 0).
fn number(s: &str) -> i64 {
    s.trim().parse().unwrap_or(0)
}

/// Changes a score in the list: by an amount, or to a number. Returns the row as it was and
/// as it is now. Never below zero.
pub fn score(conn: &Connection, id: i64, row: usize, field: usize, by: Option<i64>, to: Option<i64>) -> Result<(Vec<String>, Vec<String>)> {
    let mut t = get(conn, id)?.ok_or_else(|| bad("That title was deleted."))?;
    if !t.numbers.contains(&field) {
        return Err(bad("That text is not a score."));
    }
    let r = t.rows.get_mut(row).ok_or_else(|| bad("That line is no longer in the list."))?;
    let was = r.clone();
    let n = to.unwrap_or_else(|| number(&r[field]).saturating_add(by.unwrap_or(0)));
    r[field] = n.clamp(0, 9999).to_string();
    let now = r.clone();
    save(conn, &t)?;
    Ok((was, now))
}

// ---------- sharing a title between churches (.wptitle) ----------

pub const FORMAT: &str = "worship-presenter-title";

/// A .wptitle file: the design and the pictures it uses. The names stay here unless `names`.
pub fn export(conn: &Connection, media_dir: &std::path::Path, id: i64, names: bool) -> Result<Vec<u8>> {
    let mut t = get(conn, id)?.ok_or_else(|| bad("That title was deleted."))?;
    // the sheet is this church's own: its place or link does not travel with the title
    (t.id, t.screens, t.sheet) = (None, vec![], None);
    if !names {
        t.rows.clear();
    }
    let v = serde_json::to_value(&t)?;
    let files = crate::themes::pack_files(&v, media_dir);
    Ok(serde_json::to_vec(&serde_json::json!({ "format": FORMAT, "version": 1, "title": v, "files": files }))?)
}

/// Adds a .wptitle to this computer and returns (id, name).
pub fn import(conn: &Connection, media_dir: &std::path::Path, bytes: &[u8]) -> Result<(i64, String)> {
    let not = || bad("This is not a Worship Presenter title file.");
    let pkg: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| not())?;
    if pkg["format"].as_str() != Some(FORMAT) {
        return Err(not());
    }
    // checked before any of its files are written
    check(&serde_json::from_value::<Title>(pkg["title"].clone()).map_err(|_| not())?).map_err(bad)?;
    let mut json = pkg["title"].to_string();
    if let Some(files) = pkg["files"].as_object() {
        json = crate::themes::unpack_files(conn, media_dir, files, json)?;
    }
    let mut t: Title = serde_json::from_str(&json)?;
    let have: Vec<String> = list(conn)?.into_iter().map(|x| x.name.to_lowercase()).collect();
    let base = t.name.trim().to_string();
    let mut n = 2;
    while have.contains(&t.name.trim().to_lowercase()) {
        t.name = format!("{base} {n}");
        n += 1;
    }
    (t.id, t.screens) = (None, vec![]);
    let id = save(conn, &t)?;
    Ok((id, t.name.trim().to_string()))
}

pub fn list(conn: &Connection) -> Result<Vec<Title>> {
    let mut st = conn.prepare("SELECT id, json FROM title ORDER BY name COLLATE NOCASE")?;
    let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
    Ok(rows.filter_map(|r| r.ok()).filter_map(|(id, j)| serde_json::from_str::<Title>(&j).ok().map(|t| Title { id: Some(id), ..t })).collect())
}

pub fn get(conn: &Connection, id: i64) -> Result<Option<Title>> {
    Ok(list(conn)?.into_iter().find(|t| t.id == Some(id)))
}

pub fn save(conn: &Connection, t: &Title) -> Result<i64> {
    check(t).map_err(bad)?;
    let name = t.name.trim();
    // rows with nothing in them are not kept, and each has one value for each field
    let rows: Vec<Vec<String>> = t
        .rows
        .iter()
        .map(|r| (0..t.fields.len()).map(|i| r.get(i).map(|s| s.trim().to_string()).unwrap_or_default()).collect::<Vec<_>>())
        .filter(|r| r.iter().any(|s| !s.is_empty()))
        .collect();
    let json = serde_json::to_string(&Title { id: None, name: name.to_string(), rows, ..t.clone() })?;
    match t.id {
        Some(id) => {
            if conn.execute("UPDATE title SET name = ?2, json = ?3 WHERE id = ?1", params![id, name, json])? == 0 {
                return Err(bad("That title was deleted."));
            }
            Ok(id)
        }
        None => {
            conn.execute("INSERT INTO title (name, json) VALUES (?1, ?2)", params![name, json])?;
            Ok(conn.last_insert_rowid())
        }
    }
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM title WHERE id = ?1", [id])?;
    Ok(())
}

/// From the top of the picture to its foot: it also covers a screen that is taller.
fn full_height(l: &Layer) -> bool {
    l.kind != "text" && l.turn.unwrap_or(0.0) == 0.0 && l.y <= 0.0 && l.y + l.h >= 1080.0
}

/// How far down a screen of this shape the title moves (px): it is scaled by the width, so
/// on a taller screen there is room over; low titles stay at the bottom, high ones at the
/// top, others in the middle.
pub fn shift(t: &Title, width: f32, height: f32) -> f32 {
    let spare = height - width * 1080.0 / 1920.0;
    if t.layers.iter().any(|l| l.hidden != Some(true) && full_height(l)) {
        return spare / 2.0;
    }
    // what holds the words says where it sits (a shade behind it may be larger)
    let words: Vec<&Layer> = t.layers.iter().filter(|l| l.kind == "text" && l.hidden != Some(true)).collect();
    let of = if words.is_empty() { t.layers.iter().collect() } else { words };
    let mid = of.iter().map(|l| l.y + l.h / 2.0).sum::<f32>() / of.len().max(1) as f32;
    if mid > 660.0 {
        spare
    } else if mid < 420.0 {
        0.0
    } else {
        spare / 2.0
    }
}

/// The title at rest as theme layers (for the built-in NDI renderer, which does not move
/// it). `ticks` says what a countdown or clock shows now; `wide` measures words: (text,
/// font, weight, italic, size) → width, at 1920.
pub fn at_rest(t: &Title, row: &[String], ticks: &dyn Fn(&Ticking) -> String, width: f32, height: f32, wide: &mut dyn FnMut(&str, &str, u32, bool, f32) -> f32) -> serde_json::Value {
    let k = width / 1920.0;
    let down = shift(t, width, height);
    let said = |l: &Layer| -> String {
        let s = match &l.live {
            Some(k) => ticks(k),
            None => l.field.map_or(l.text.clone(), |f| row.get(f).cloned().unwrap_or_default()),
        };
        if l.capitals { s.to_uppercase() } else { s }
    };
    let mut out = vec![];
    let blank = |f: usize| row.get(f).is_none_or(|s| s.trim().is_empty());
    for l in t.layers.iter().filter(|l| l.hidden != Some(true)) {
        // a speaker without a role has no role bar
        if (l.kind == "text" && said(l).trim().is_empty()) || l.grow.as_ref().is_some_and(|g| !g.fields.is_empty() && g.fields.iter().all(|f| blank(*f))) {
            continue;
        }
        let (mut x, mut w) = (l.x, l.w);
        if let Some(g) = l.grow.as_ref().filter(|g| !g.fields.is_empty()) {
            let most = t.layers.iter().filter(|o| o.kind == "text" && o.field.is_some_and(|f| g.fields.contains(&f))).map(|o| (wide(&said(o), &o.font, o.weight, o.italic, o.size) + o.spacing.unwrap_or(0.0) * said(o).chars().count() as f32).min(if o.lines == Some(true) { o.w } else { f32::MAX })).fold(0.0, f32::max);
            w = (most + g.pad).min(1840.0);
            if g.middle {
                x = l.x + l.w / 2.0 - w / 2.0;
            }
        }
        let (y, h) = if full_height(l) { (0.0, 100.0) } else { ((l.y * k + down) / height * 100.0, l.h * k / height * 100.0) };
        let place = |x: f32, w: f32| serde_json::json!({ "x": x * k / width * 100.0, "y": y, "w": w * k / width * 100.0, "h": h });
        let mut add = |mut v: serde_json::Value, x: f32, w: f32| {
            if let (Some(o), Some(p)) = (v.as_object_mut(), place(x, w).as_object()) {
                o.extend(p.clone());
                o.insert("opacity".into(), l.opacity.into());
                o.insert("turn".into(), l.turn.unwrap_or(0.0).into());
            }
            out.push(v);
        };
        match l.kind.as_str() {
            "box" if !l.strips.is_empty() => {
                // the strips repeat every 44 px, cut at the box's end
                let mut at = 0.0;
                for c in l.strips.iter().cycle() {
                    if at >= w {
                        break;
                    }
                    add(serde_json::json!({ "kind": "shape", "fill": c }), x + at, 44.0f32.min(w - at));
                    at += 44.0;
                }
            }
            "box" => {
                let g = l.fill2.as_ref().map(|to| serde_json::json!({ "from": l.fill, "to": to, "angle": l.angle }));
                add(serde_json::json!({ "kind": "shape", "shape": if l.shape.as_deref() == Some("oval") { "oval" } else { "rect" }, "fill": l.fill, "gradient": g, "radius": l.round * k / height * 100.0,
                    "border": l.edge.as_ref().map(|e| serde_json::json!({ "color": e.color, "width": e.width * k / height * 100.0 })) }), x, w);
            }
            "image" => {
                let own = l.field.and_then(|f| row.get(f)).filter(|s| !s.trim().is_empty()).unwrap_or(&l.src);
                if !own.is_empty() {
                    add(serde_json::json!({ "kind": "image", "src": own, "fit": l.fit.as_deref().unwrap_or("contain") }), x, w);
                }
            }
            _ => {
                let size = l.size * k / height * 100.0;
                add(
                    serde_json::json!({ "kind": "text", "field": "free", "text": said(l),
                        "style": { "font": l.font, "size": size, "minSize": size * 0.4, "autoFit": true, "weight": l.weight, "italic": l.italic, "color": l.color,
                            "align": if l.align.is_empty() { "left" } else { l.align.as_str() }, "valign": l.valign.as_deref().unwrap_or("middle"), "lineHeight": l.line_height.unwrap_or(1.2),
                            "outline": { "on": l.edge.as_ref().is_some_and(|e| e.width > 0.0), "width": l.edge.as_ref().map_or(0.0, |e| e.width * k / height * 100.0), "color": l.edge.as_ref().map_or("#000000", |e| e.color.as_str()) },
                            "shadow": match &l.shade {
                                Some(s) => { let px = |n: f32| n * k / height * 100.0; serde_json::json!({ "on": true, "color": s.color, "x": px(s.x), "y": px(s.y), "blur": px(s.blur) }) }
                                None => serde_json::json!({ "on": l.shadow, "color": "#000000bf", "x": 0, "y": 0.3, "blur": 1.3 }),
                            } } }),
                    x,
                    w,
                );
            }
        }
    }
    serde_json::json!({ "background": { "kind": "transparent" }, "layers": out })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn title() -> Title {
        serde_json::from_value(serde_json::json!({
            "id": null, "name": " Speaker ", "fields": ["Name", "Role"],
            "rows": [["Ama Boateng ", "Worship leader"], ["", " "], ["Yaw"]],
            "layers": [
                { "id": "bar", "name": "Bar", "kind": "box", "x": 100, "y": 826, "w": 700, "h": 110, "fill": "#14233f", "grow": { "fields": [0], "pad": 80 },
                  "in": { "how": "open-left", "start": 0, "len": 500 }, "out": { "how": "close-left", "start": 0, "len": 400 } },
                { "id": "n", "name": "Name", "kind": "text", "field": 0, "x": 140, "y": 826, "w": 1500, "h": 110, "size": 62, "weight": 700, "font": "Noto Sans", "color": "#ffffff",
                  "in": { "how": "rise", "start": 300, "len": 500 }, "out": { "how": "fade", "start": 0, "len": 200 } }
            ]
        }))
        .unwrap()
    }

    #[test]
    fn saves_lists_and_deletes() {
        let c = crate::db::open_memory().unwrap();
        let id = save(&c, &title()).unwrap();
        let t = get(&c, id).unwrap().unwrap();
        assert_eq!(t.name, "Speaker");
        assert_eq!(t.rows, vec![vec!["Ama Boateng".to_string(), "Worship leader".into()], vec!["Yaw".into(), "".into()]], "tidied, no empty rows");
        assert!(t.swap && t.aside && t.stay.is_none());
        save(&c, &Title { name: "Choir".into(), ..t.clone() }).unwrap();
        assert_eq!(list(&c).unwrap().len(), 1);
        delete(&c, id).unwrap();
        assert!(save(&c, &t).is_err(), "a deleted title does not come back by saving");
    }

    #[test]
    fn refuses_what_cannot_be_shown() {
        let mut t = title();
        t.layers[1].field = Some(5);
        assert!(check(&t).is_err());
        let mut t = title();
        t.layers[0].comes.how = "spin".into();
        assert!(check(&t).unwrap_err().contains("Bar"));
        assert!(check(&Title { name: " ".into(), ..title() }).is_err());
        assert!(check(&Title { stay: Some(1), ..title() }).is_err());
        assert!(check(&title()).is_ok());
    }

    #[test]
    fn finer_details_are_checked_kept_and_drawn_at_rest() {
        let c = crate::db::open_memory().unwrap();
        // a title from before is stored as it was
        let id = save(&c, &title()).unwrap();
        let j: String = c.query_row("SELECT json FROM title WHERE id = ?1", [id], |r| r.get(0)).unwrap();
        assert!(!j.contains("shape") && !j.contains("pictures") && !j.contains("ease"), "{j}");
        let mut t = title();
        t.fields.push("Photo".into());
        t.pictures = vec![2];
        t.rows = vec![vec!["Ama".into(), "".into(), "media:images/ama.jpg".into()]];
        t.layers[0].shape = Some("slant".into());
        t.layers[0].edge = Some(Edge { width: 6.0, color: "#ffffff".into() });
        t.layers[0].comes.ease = Some("back".into());
        t.layers[1].spacing = Some(4.0);
        t.layers.push(Layer { id: "p".into(), name: "Photo".into(), kind: "image".into(), field: Some(2), grow: None, shape: Some("oval".into()), round_way: Some(Round { how: "pulse".into(), every: 2000 }), ..title().layers[0].clone() });
        let id = save(&c, &t).unwrap();
        let back = get(&c, id).unwrap().unwrap();
        assert_eq!((back.layers.clone(), back.pictures.clone()), (t.layers.clone(), vec![2]));
        let v = at_rest(&back, &back.rows[0], &|_| String::new(), 1920.0, 1080.0, &mut |s, _, _, _, size| s.len() as f32 * size);
        assert_eq!(v["layers"][2]["src"], "media:images/ama.jpg");
        assert!(v["layers"][0]["border"]["width"].as_f64().unwrap() > 0.0);
        // someone without a photo: nothing in its place
        assert_eq!(at_rest(&back, &["Yaw".into()], &|_| String::new(), 1920.0, 1080.0, &mut |_, _, _, _, _| 10.0)["layers"].as_array().unwrap().len(), 2);
        t.layers[0].hidden = Some(true);
        assert_eq!(at_rest(&t, &t.rows[0], &|_| String::new(), 1920.0, 1080.0, &mut |_, _, _, _, _| 10.0)["layers"].as_array().unwrap().len(), 2);
        t.layers[2].shape = Some("star".into());
        assert!(check(&t).is_err());
        t.layers[2].shape = None;
        assert!(check(&t).is_ok());
        t.pictures.clear();
        assert!(check(&t).is_err(), "a photo is not words");
    }

    #[test]
    fn low_titles_stay_at_the_bottom_of_a_taller_screen() {
        let t = title();
        assert_eq!(shift(&t, 1920.0, 1080.0), 0.0);
        assert_eq!(shift(&t, 1024.0, 768.0), 768.0 - 576.0);
        let v = at_rest(&t, &["Ama".into(), "".into()], &|_| String::new(), 1024.0, 768.0, &mut |s, _, _, _, size| s.len() as f32 * size);
        let bar = &v["layers"][0];
        // three letters at 62, and the room around them
        assert!((bar["w"].as_f64().unwrap() - (3.0 * 62.0 + 80.0) / 19.2).abs() < 0.01);
        assert!(bar["y"].as_f64().unwrap() > 80.0);
        assert_eq!(v["layers"][1]["text"], "Ama");
    }

    #[test]
    fn a_score_goes_up_and_down_but_not_below_zero() {
        let c = crate::db::open_memory().unwrap();
        let mut t = title();
        t.fields = vec!["Team".into(), "Score".into()];
        t.numbers = vec![1];
        t.rows = vec![vec!["Youth".into(), "".into()]];
        let id = save(&c, &t).unwrap();
        assert_eq!(score(&c, id, 0, 1, Some(1), None).unwrap(), (vec!["Youth".to_string(), "".into()], vec!["Youth".to_string(), "1".into()]));
        score(&c, id, 0, 1, Some(-5), None).unwrap();
        assert_eq!(get(&c, id).unwrap().unwrap().rows[0][1], "0");
        assert_eq!(score(&c, id, 0, 1, None, Some(12)).unwrap().1[1], "12");
        assert!(score(&c, id, 0, 0, Some(1), None).is_err(), "a name is not a score");
        assert!(score(&c, id, 7, 1, Some(1), None).is_err());
    }

    #[test]
    fn a_countdown_knows_when_it_ends() {
        let mut t = title();
        assert_eq!(counts_to(&t, 0, 0), None);
        t.layers[1].field = None;
        t.layers[1].live = Some(Ticking::Countdown { to: "minutes".into(), minutes: 2.5, at: "".into() });
        assert_eq!(counts_to(&t, 1000, 0), Some(151_000));
        assert!(check(&t).is_ok());
        // 9:00 seen at 8:00 is in an hour; seen at 20:00 it is tomorrow's; just late stays late
        let h = 3_600_000;
        t.layers[1].live = Some(Ticking::Countdown { to: "time".into(), minutes: 0.0, at: "9:00".into() });
        assert_eq!(counts_to(&t, 8 * h, 0), Some(9 * h));
        assert_eq!(counts_to(&t, 20 * h, 0), Some(33 * h));
        assert_eq!(counts_to(&t, 9 * h + 60_000, 0), Some(9 * h));
        t.layers[1].live = Some(Ticking::Countdown { to: "time".into(), minutes: 0.0, at: "soon".into() });
        assert!(check(&t).is_err());
    }

    #[test]
    fn a_title_file_carries_the_design_and_its_pictures_not_the_names() {
        let (a, b) = (crate::db::open_memory().unwrap(), crate::db::open_memory().unwrap());
        let dir = std::env::temp_dir().join(format!("wp-title-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let (from, to) = (dir.join("a"), dir.join("b"));
        std::fs::create_dir_all(from.join("images")).unwrap();
        std::fs::create_dir_all(&to).unwrap();
        std::fs::write(from.join("images/logo.png"), b"picture").unwrap();
        let mut t = title();
        t.screens = vec!["main".into()];
        t.layers.push(Layer { id: "p".into(), name: "Logo".into(), kind: "image".into(), src: "media:images/logo.png".into(), grow: None, ..t.layers[0].clone() });
        let id = save(&a, &t).unwrap();
        let file = export(&a, &from, id, false).unwrap();
        let (n, name) = import(&b, &to, &file).unwrap();
        let got = get(&b, n).unwrap().unwrap();
        assert_eq!((name.as_str(), got.rows.len(), got.screens.len(), got.layers.len()), ("Speaker", 0, 0, 3));
        assert_eq!(std::fs::read(to.join("images/logo.png")).unwrap(), b"picture");
        assert_eq!(import(&b, &to, &file).unwrap().1, "Speaker 2", "beside the one already here");
        assert_eq!(get(&b, import(&b, &to, &export(&a, &from, id, true).unwrap()).unwrap().0).unwrap().unwrap().rows.len(), 2);
        assert!(import(&b, &to, b"{}").is_err());
        let evil = String::from_utf8(file).unwrap().replace("images/logo.png", "../logo.png");
        assert!(import(&b, &to, evil.as_bytes()).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn shows_on_the_lower_thirds_or_else_the_main_screen() {
        let c = crate::db::open_memory().unwrap();
        let mut all = crate::options::outputs(&c).unwrap();
        for o in all.iter_mut() {
            o.look = if o.role == "alternate" { "lower".into() } else { "full".into() };
        }
        assert_eq!(plays_on(&title(), &all), vec!["main"]);
        assert_eq!(plays_on(&Title { screens: vec!["alternate".into()], ..title() }, &all), vec!["main"], "one kept from before");
        assert_eq!(plays_on(&Title { screens: vec!["main".into()], ..title() }, &all), vec!["main"]);
        all.retain(|o| o.role == "main");
        assert_eq!(plays_on(&title(), &all), vec!["main"]);
    }
}
