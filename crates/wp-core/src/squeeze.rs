//! Squeeze back (as TV stations do it): what a screen shows shrinks into a box, moving, and
//! panels come in around it: the offering, a notice, an event. It is a canvas with one view
//! of the kind "program", where the screen's own picture goes; switched on and off in Live.

use crate::canvas::{self, Canvas, Content, View};
use crate::{Error, Result};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Squeeze {
    pub id: Option<i64>,
    pub name: String,
    pub canvas: Canvas,
    /// How long the movement takes, in milliseconds (0: a cut).
    #[serde(default = "ms")]
    pub ms: u32,
    /// "slide" (panels push in from their edge) or "fade".
    #[serde(default = "slide")]
    pub motion: String,
    /// The screens it plays on, by role; empty: every full screen.
    #[serde(default)]
    pub screens: Vec<String>,
    /// Goes back by itself after this many seconds (None: when switched off).
    #[serde(default)]
    pub seconds: Option<u32>,
    /// How the movement runs: "soft", "quick", "back" (a little too far, and back) or "even"
    /// (None: smoothly).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ease: Option<String>,
    /// How long going back takes (None: as long as coming in).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub out_ms: Option<u32>,
}

fn ms() -> u32 {
    900
}
fn slide() -> String {
    "slide".into()
}

fn bad(m: impl Into<String>) -> Error {
    Error::Format("Squeeze back".into(), "squeeze", m.into())
}

/// Whether a squeeze plays on a screen: chosen by name, else on every full screen (the stage,
/// the hymn board and the lower third are left alone unless chosen; the first two never).
pub fn plays_on(s: &Squeeze, role: &str, look: &str) -> bool {
    if matches!(look, "stage" | "board") {
        return false;
    }
    if s.screens.is_empty() {
        look != "lower"
    } else {
        s.screens.iter().any(|r| r == role)
    }
}

pub fn check(s: &Squeeze) -> std::result::Result<(), String> {
    if s.name.trim().is_empty() {
        return Err("Give the squeeze back a name.".into());
    }
    canvas::check(&s.canvas)?;
    if s.canvas.views.iter().filter(|v| v.content == Content::Program).count() != 1 {
        return Err("A squeeze back needs one box for the screen itself.".into());
    }
    if s.ease.as_deref().is_some_and(|e| !["soft", "quick", "back", "even"].contains(&e)) {
        return Err("Unknown kind of movement.".into());
    }
    if s.ms > 5000 || s.out_ms.unwrap_or(0) > 5000 {
        return Err("The movement takes at most 5 seconds.".into());
    }
    if !["slide", "fade"].contains(&s.motion.as_str()) {
        return Err("Unknown movement.".into());
    }
    if s.seconds.is_some_and(|n| !(3..=3600).contains(&n)) {
        return Err("It can go back by itself after 3 seconds to an hour.".into());
    }
    Ok(())
}

pub fn list(conn: &Connection) -> Result<Vec<Squeeze>> {
    let mut st = conn.prepare("SELECT id, json FROM squeeze ORDER BY name COLLATE NOCASE")?;
    let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
    Ok(rows.filter_map(|r| r.ok()).filter_map(|(id, j)| serde_json::from_str::<Squeeze>(&j).ok().map(|s| Squeeze { id: Some(id), ..s })).collect())
}

pub fn get(conn: &Connection, id: i64) -> Result<Option<Squeeze>> {
    Ok(list(conn)?.into_iter().find(|s| s.id == Some(id)))
}

pub fn save(conn: &Connection, s: &Squeeze) -> Result<i64> {
    check(s).map_err(bad)?;
    let name = s.name.trim();
    let json = serde_json::to_string(&Squeeze { id: None, name: name.to_string(), ..s.clone() })?;
    match s.id {
        Some(id) => {
            if conn.execute("UPDATE squeeze SET name = ?2, json = ?3 WHERE id = ?1", params![id, name, json])? == 0 {
                return Err(bad("That squeeze back was deleted."));
            }
            Ok(id)
        }
        None => {
            conn.execute("INSERT INTO squeeze (name, json) VALUES (?1, ?2)", params![name, json])?;
            Ok(conn.last_insert_rowid())
        }
    }
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM squeeze WHERE id = ?1", [id])?;
    Ok(())
}

const NAVY: &str = "#12274a";
const DEEP: &str = "#0b1a33";
const GOLD: &str = "#f2c14e";

fn at(id: &str, name: &str, r: [f32; 4], content: Content, bg: Option<&str>) -> View {
    View { id: id.into(), name: name.into(), x: r[0], y: r[1], w: r[2], h: r[3], content, background: bg.map(Into::into), opacity: 1.0, border: None, radius: 0.0, style: None }
}

fn text(t: &str, color: &str, size: f32, bold: bool, align: &str) -> Content {
    Content::Text { text: t.into(), color: color.into(), size, align: align.into(), bold }
}

/// What the ready layouts say until the church types its own; never meant for the screens.
pub const TO_FILL: [&str; 3] = ["type the number here", "Name on the account", "Type the"];

/// What is not ready to go live yet: views still holding the layout's own words, or a QR
/// code with nothing in it. (view name, what to do)
pub fn unfinished(s: &Squeeze) -> Vec<(String, &'static str)> {
    s.canvas
        .views
        .iter()
        .filter_map(|v| match &v.content {
            Content::Qr { text } if text.trim().is_empty() => Some((v.name.clone(), "has no code yet: paste the payment link or the bank's QR text")),
            Content::Text { text, .. } if TO_FILL.iter().any(|t| text.contains(t)) => Some((v.name.clone(), "still has the example words: type your own")),
            _ => None,
        })
        .collect()
}

/// Starting arrangements for a new squeeze back. The box keeps the screen's shape, so
/// nothing is stretched or cut off.
pub fn templates() -> Vec<canvas::Template> {
    let screen = |x: f32, y: f32, s: f32| at("screen", "The screen", [x, y, s, s], Content::Program, None);
    let t = |name, about, background: &str, views| canvas::Template { name, about, canvas: Canvas { views, background: background.into(), ..Canvas::default() } };
    vec![
        t(
            "L-shape",
            "A side panel and a bar below, as on TV",
            DEEP,
            vec![
                at("side", "Side panel", [0.0, 0.0, 25.0, 100.0], Content::Empty, Some(NAVY)),
                at("bar", "Lower bar", [25.0, 75.0, 75.0, 25.0], Content::Empty, Some(DEEP)),
                screen(25.0, 0.0, 75.0),
                at("title", "Title", [1.5, 30.0, 22.0, 18.0], text("Offering", GOLD, 52.0, true, "center"), None),
                at("side-text", "Side text", [1.5, 48.0, 22.0, 22.0], text("Give with a cheerful heart", "#ffffff", 24.0, false, "center"), None),
                at("line-1", "First line", [27.0, 77.0, 71.0, 11.0], text("Mobile Money: type the number here", "#ffffff", 62.0, true, "left"), None),
                at("line-2", "Second line", [27.0, 88.0, 71.0, 9.0], text("Name on the account", "#c9d5ea", 56.0, false, "left"), None),
            ],
        ),
        t(
            "Offering with QR code",
            "Scan to give: the code in the side panel, the number below",
            DEEP,
            vec![
                at("side", "Side panel", [0.0, 0.0, 25.0, 100.0], Content::Empty, Some(NAVY)),
                at("bar", "Lower bar", [25.0, 75.0, 75.0, 25.0], Content::Empty, Some(DEEP)),
                screen(25.0, 0.0, 75.0),
                at("title", "Title", [1.5, 10.0, 22.0, 14.0], text("Offering", GOLD, 62.0, true, "center"), None),
                at("qr", "QR code", [3.0, 28.0, 19.0, 34.0], Content::Qr { text: String::new() }, None),
                at("scan", "Under the code", [1.5, 64.0, 22.0, 9.0], text("Scan to give", "#ffffff", 56.0, true, "center"), None),
                at("line-1", "First line", [27.0, 77.0, 71.0, 11.0], text("Mobile Money: type the number here", "#ffffff", 62.0, true, "left"), None),
                at("line-2", "Second line", [27.0, 88.0, 71.0, 9.0], text("Name on the account", "#c9d5ea", 56.0, false, "left"), None),
            ],
        ),
        t(
            "Bar below",
            "The picture moves up, one bar comes in underneath",
            DEEP,
            vec![
                at("bar", "Lower bar", [0.0, 80.0, 100.0, 20.0], Content::Empty, Some(NAVY)),
                screen(11.0, 1.0, 78.0),
                at("title", "Title", [3.0, 82.0, 25.0, 16.0], text("Offering", GOLD, 62.0, true, "left"), None),
                at("line-1", "Details", [30.0, 82.0, 67.0, 16.0], text("Mobile Money: type the number here", "#ffffff", 42.0, true, "right"), None),
            ],
        ),
        t(
            "Side panel",
            "The picture to the right, a wide panel on the left",
            DEEP,
            vec![
                at("side", "Side panel", [0.0, 0.0, 36.0, 100.0], Content::Empty, Some(NAVY)),
                screen(37.5, 19.5, 61.0),
                at("title", "Title", [2.0, 20.0, 32.0, 16.0], text("Offering", GOLD, 62.0, true, "left"), None),
                at("details", "Details", [2.0, 40.0, 32.0, 38.0], text("Mobile Money: type the number here", "#ffffff", 20.0, true, "left"), None),
            ],
        ),
        t(
            "Over your own design",
            "Your picture or video fills the screen, the service plays in a box on it",
            DEEP,
            vec![at("design", "Your design", [0.0, 0.0, 100.0, 100.0], Content::Media { media_id: 0, fit: "cover".into() }, None), screen(33.0, 5.0, 64.0)],
        ),
        t(
            "Two boxes",
            "The service beside a camera, a picture or a video",
            DEEP,
            vec![
                screen(2.0, 20.0, 47.0),
                at("other", "The other box", [51.0, 20.0, 47.0, 47.0], Content::Empty, Some(NAVY)),
                at("title", "Title", [2.0, 74.0, 96.0, 14.0], text("Offering", GOLD, 62.0, true, "center"), None),
            ],
        ),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn offering() -> Squeeze {
        Squeeze { id: None, name: " Offering ".into(), canvas: templates()[0].canvas.clone(), ms: 900, motion: "slide".into(), screens: vec![], seconds: None, ease: None, out_ms: None }
    }

    #[test]
    fn every_layout_can_be_saved_and_keeps_the_screens_shape() {
        for t in templates() {
            let s = Squeeze { canvas: t.canvas.clone(), ..offering() };
            check(&s).unwrap_or_else(|e| panic!("{}: {e}", t.name));
            let p = t.canvas.views.iter().find(|v| v.content == Content::Program).unwrap();
            assert_eq!(p.w, p.h, "{}: the same share of the width and the height", t.name);
        }
    }

    #[test]
    fn example_words_do_not_reach_the_congregation_unnoticed() {
        let t = templates().into_iter().find(|t| t.name == "Offering with QR code").unwrap();
        let mut s = Squeeze { canvas: t.canvas, ..offering() };
        assert_eq!(unfinished(&s).into_iter().map(|u| u.0).collect::<Vec<_>>(), ["QR code", "First line", "Second line"]);
        for v in s.canvas.views.iter_mut() {
            match &mut v.content {
                Content::Qr { text } => *text = "https://pay.example/give".into(),
                Content::Text { text, .. } if v.id.starts_with("line") => *text = "MoMo 024".into(),
                _ => {}
            }
        }
        assert!(unfinished(&s).is_empty());
        check(&s).unwrap();
    }

    #[test]
    fn saved_changed_and_deleted() {
        let c = crate::db::open_memory().unwrap();
        let id = save(&c, &offering()).unwrap();
        let mut s = get(&c, id).unwrap().unwrap();
        assert_eq!(s.name, "Offering");
        s.seconds = Some(30);
        save(&c, &s).unwrap();
        assert_eq!(list(&c).unwrap(), vec![s.clone()]);
        delete(&c, id).unwrap();
        assert!(list(&c).unwrap().is_empty());
        assert!(save(&c, &s).is_err(), "not brought back by a late save");
    }

    #[test]
    fn one_box_for_the_screen_no_more_no_less() {
        let mut s = offering();
        s.canvas.views.retain(|v| v.content != Content::Program);
        assert!(check(&s).unwrap_err().contains("one box"));
        assert!(check(&Squeeze { name: " ".into(), ..offering() }).is_err());
        assert!(check(&Squeeze { seconds: Some(1), ..offering() }).is_err());
        assert!(check(&Squeeze { motion: "explode".into(), ..offering() }).is_err());
        assert!(check(&Squeeze { ease: Some("wild".into()), ..offering() }).is_err());
        assert!(check(&Squeeze { ease: Some("back".into()), out_ms: Some(400), ..offering() }).is_ok());
    }

    #[test]
    fn it_plays_where_it_should() {
        let s = offering();
        assert!(plays_on(&s, "main", "full") && plays_on(&s, "screen-4", "canvas") && plays_on(&s, "screen-5", "words"));
        assert!(!plays_on(&s, "alternate", "lower"), "the stream's lower third only when chosen");
        let on = Squeeze { screens: vec!["alternate".into(), "foldback".into()], ..s };
        assert!(plays_on(&on, "alternate", "lower") && !plays_on(&on, "main", "full"));
        assert!(!plays_on(&on, "foldback", "stage"), "never on the stage display");
    }
}
