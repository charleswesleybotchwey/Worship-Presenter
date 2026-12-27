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
    // pictures ("media:<path>")
    #[serde(default)]
    pub src: String,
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
    pub layers: Vec<Layer>,
    /// The list: one row for each person, one value for each field.
    #[serde(default)]
    pub rows: Vec<Vec<String>>,
    /// Leaves by itself after this many seconds (None: when it is clicked).
    #[serde(default)]
    pub stay: Option<u32>,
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
}

pub const COMES: [&str; 9] = ["open-left", "open-middle", "open-up", "rise", "drop", "slide-left", "slide-right", "grow", "fade"];
pub const GOES: [&str; 9] = ["close-left", "close-middle", "close-down", "sink", "lift", "slide-left", "slide-right", "shrink", "fade"];
/// The longest a movement may run, and the longest list kept.
const LONGEST: u32 = 5000;

fn bad(m: impl Into<String>) -> Error {
    Error::Format("Title".into(), "title", m.into())
}

pub fn check(t: &Title) -> std::result::Result<(), String> {
    if t.name.trim().is_empty() {
        return Err("Give the title a name.".into());
    }
    if t.layers.is_empty() || t.layers.len() > 40 {
        return Err("A title has 1 to 40 parts.".into());
    }
    if t.fields.len() > 6 {
        return Err("At most 6 texts can change.".into());
    }
    if t.rows.len() > 1000 {
        return Err("The list holds up to 1000 names.".into());
    }
    if t.stay.is_some_and(|n| !(2..=3600).contains(&n)) {
        return Err("It can leave by itself after 2 seconds to an hour.".into());
    }
    for l in &t.layers {
        let ok = ["box", "text", "image"].contains(&l.kind.as_str())
            && [l.x, l.y, l.w, l.h, l.size, l.round, l.angle].iter().all(|n| n.is_finite() && n.abs() <= 8000.0)
            && l.w > 0.0
            && l.h > 0.0
            && (0.0..=1.0).contains(&l.opacity)
            && COMES.contains(&l.comes.how.as_str())
            && GOES.contains(&l.goes.how.as_str())
            && [&l.comes, &l.goes].iter().all(|m| m.start + m.len <= LONGEST)
            && l.field.is_none_or(|f| f < t.fields.len())
            && l.grow.as_ref().is_none_or(|g| g.fields.iter().all(|f| *f < t.fields.len()));
        if !ok {
            return Err(format!("The part “{}” has a place, movement or field that does not work.", l.name));
        }
    }
    Ok(())
}

/// The screens it shows on now.
pub fn plays_on(t: &Title, all: &[OutputConfig]) -> Vec<String> {
    let can = |c: &&OutputConfig| !matches!(c.look.as_str(), "stage" | "board");
    if !t.screens.is_empty() {
        return all.iter().filter(can).filter(|c| t.screens.contains(&c.role)).map(|c| c.role.clone()).collect();
    }
    let lower: Vec<String> = all.iter().filter(|c| c.look == "lower").map(|c| c.role.clone()).collect();
    if lower.is_empty() {
        vec!["main".into()]
    } else {
        lower
    }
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

/// How far down a screen of this shape the title moves (px): it is scaled by the width, so
/// on a taller screen there is room over; low titles stay at the bottom, high ones at the
/// top, others in the middle.
pub fn shift(t: &Title, width: f32, height: f32) -> f32 {
    let spare = height - width * 1080.0 / 1920.0;
    // what holds the words says where it sits (a shade behind it may be larger)
    let words: Vec<&Layer> = t.layers.iter().filter(|l| l.kind == "text").collect();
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
/// it). `wide` measures words: (text, font, weight, italic, size) → width, at 1920.
pub fn at_rest(t: &Title, row: &[String], width: f32, height: f32, wide: &mut dyn FnMut(&str, &str, u32, bool, f32) -> f32) -> serde_json::Value {
    let k = width / 1920.0;
    let down = shift(t, width, height);
    let said = |l: &Layer| -> String {
        let s = l.field.map_or(l.text.clone(), |f| row.get(f).cloned().unwrap_or_default());
        if l.capitals { s.to_uppercase() } else { s }
    };
    let mut out = vec![];
    let blank = |f: usize| row.get(f).is_none_or(|s| s.trim().is_empty());
    for l in &t.layers {
        // a speaker without a role has no role bar
        if (l.kind == "text" && said(l).trim().is_empty()) || l.grow.as_ref().is_some_and(|g| !g.fields.is_empty() && g.fields.iter().all(|f| blank(*f))) {
            continue;
        }
        let (mut x, mut w) = (l.x, l.w);
        if let Some(g) = l.grow.as_ref().filter(|g| !g.fields.is_empty()) {
            let most = t.layers.iter().filter(|o| o.kind == "text" && o.field.is_some_and(|f| g.fields.contains(&f))).map(|o| wide(&said(o), &o.font, o.weight, o.italic, o.size)).fold(0.0, f32::max);
            w = (most + g.pad).min(1840.0);
            if g.middle {
                x = l.x + l.w / 2.0 - w / 2.0;
            }
        }
        let place = |x: f32, w: f32| serde_json::json!({ "x": x * k / width * 100.0, "y": (l.y * k + down) / height * 100.0, "w": w * k / width * 100.0, "h": l.h * k / height * 100.0 });
        let mut add = |mut v: serde_json::Value, x: f32, w: f32| {
            if let (Some(o), Some(p)) = (v.as_object_mut(), place(x, w).as_object()) {
                o.extend(p.clone());
                o.insert("opacity".into(), l.opacity.into());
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
                add(serde_json::json!({ "kind": "shape", "fill": l.fill, "gradient": g, "radius": l.round * k / height * 100.0 }), x, w);
            }
            "image" => add(serde_json::json!({ "kind": "image", "src": l.src, "fit": "contain" }), x, w),
            _ => {
                let size = l.size * k / height * 100.0;
                add(
                    serde_json::json!({ "kind": "text", "field": "free", "text": said(l),
                        "style": { "font": l.font, "size": size, "minSize": size * 0.4, "autoFit": true, "weight": l.weight, "italic": l.italic, "color": l.color,
                            "align": if l.align.is_empty() { "left" } else { l.align.as_str() }, "valign": "middle", "lineHeight": 1.2,
                            "shadow": { "on": l.shadow, "color": "#000000bf", "x": 0, "y": 0.3, "blur": 1.3 } } }),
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
    fn low_titles_stay_at_the_bottom_of_a_taller_screen() {
        let t = title();
        assert_eq!(shift(&t, 1920.0, 1080.0), 0.0);
        assert_eq!(shift(&t, 1024.0, 768.0), 768.0 - 576.0);
        let v = at_rest(&t, &["Ama".into(), "".into()], 1024.0, 768.0, &mut |s, _, _, _, size| s.len() as f32 * size);
        let bar = &v["layers"][0];
        // three letters at 62, and the room around them
        assert!((bar["w"].as_f64().unwrap() - (3.0 * 62.0 + 80.0) / 19.2).abs() < 0.01);
        assert!(bar["y"].as_f64().unwrap() > 80.0);
        assert_eq!(v["layers"][1]["text"], "Ama");
    }

    #[test]
    fn shows_on_the_lower_thirds_or_else_the_main_screen() {
        let c = crate::db::open_memory().unwrap();
        let mut all = crate::options::outputs(&c).unwrap();
        for o in all.iter_mut() {
            o.look = if o.role == "alternate" { "lower".into() } else { "full".into() };
        }
        assert_eq!(plays_on(&title(), &all), vec!["alternate"]);
        assert_eq!(plays_on(&Title { screens: vec!["main".into()], ..title() }, &all), vec!["main"]);
        all.retain(|o| o.role == "main");
        assert_eq!(plays_on(&title(), &all), vec!["main"]);
    }
}
