//! A screen canvas: one output split into views (a wide LED wall, picture-in-picture on a
//! projector, a composed livestream picture). Each view has its place in % of the screen
//! and shows one thing: the live words, a picture or video, a camera or NDI source, text
//! of its own, a clock, or the logo. Views later in the list sit in front.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub struct Canvas {
    #[serde(default)]
    pub views: Vec<View>,
    /// Behind every view (a colour, e.g. "#000000").
    #[serde(default = "black")]
    pub background: String,
}

fn black() -> String {
    "#000000".into()
}

fn one() -> f32 {
    1.0
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct View {
    pub id: String,
    pub name: String,
    /// Left, top, width and height in % of the screen.
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub content: Content,
    /// The view's own background colour (None: see-through to the views behind).
    #[serde(default)]
    pub background: Option<String>,
    /// 0–1: blends the view with the views behind it.
    #[serde(default = "one")]
    pub opacity: f32,
    #[serde(default)]
    pub border: Option<Border>,
    /// Rounded corners, % of the view's smaller side.
    #[serde(default)]
    pub radius: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Border {
    pub color: String,
    /// Pixels.
    pub width: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Content {
    /// Nothing yet (its background, if any).
    Empty,
    /// What is live: "full" (the whole slide with its theme), "lower" (as a lower third) or
    /// "words" (the words alone, no background).
    Words {
        #[serde(default = "full")]
        part: String,
    },
    /// A picture or video from Media; "cover" fills the view, "contain" shows it whole.
    Media {
        media_id: i64,
        #[serde(default = "cover")]
        fit: String,
    },
    /// A camera or capture card, or an NDI source ("ndi:<name>\u{1}<address>").
    Camera { device_id: String, #[serde(default)] label: String },
    /// Text of its own (a welcome, a notice, the church's name).
    Text {
        text: String,
        #[serde(default = "white")]
        color: String,
        /// % of the view's height.
        #[serde(default = "text_size")]
        size: f32,
        #[serde(default = "centre")]
        align: String,
        #[serde(default)]
        bold: bool,
    },
    /// The time of day.
    Clock {
        #[serde(default)]
        seconds: bool,
        #[serde(default = "white")]
        color: String,
    },
    /// The church's logo (Settings → Logo).
    Logo,
    /// In a squeeze back: the box the screen's own picture shrinks into.
    Program,
    /// A QR code holding exactly this text (a payment link, the bank's GhQR text).
    Qr {
        #[serde(default)]
        text: String,
    },
    /// Time left: of the service's timer ("timer"), or until a squeeze back goes back by
    /// itself ("back"). Nothing when neither is running.
    Countdown {
        #[serde(default = "timer")]
        of: String,
        #[serde(default = "white")]
        color: String,
    },
}

fn full() -> String {
    "full".into()
}
fn timer() -> String {
    "timer".into()
}
fn cover() -> String {
    "cover".into()
}
fn white() -> String {
    "#ffffff".into()
}
fn text_size() -> f32 {
    30.0
}
fn centre() -> String {
    "center".into()
}

pub const MAX_VIEWS: usize = 16;

/// Whether a canvas can be saved; the message says what is wrong.
pub fn check(c: &Canvas) -> Result<(), String> {
    if c.views.is_empty() {
        return Err("A canvas needs at least one view.".into());
    }
    if c.views.len() > MAX_VIEWS {
        return Err(format!("A canvas holds at most {MAX_VIEWS} views."));
    }
    let mut ids = std::collections::HashSet::new();
    for v in &c.views {
        if !ids.insert(v.id.as_str()) {
            return Err("Two views have the same id.".into());
        }
        let n = [v.x, v.y, v.w, v.h, v.opacity, v.radius];
        if n.iter().any(|x| !x.is_finite()) {
            return Err(format!("“{}” has a size that is not a number.", v.name));
        }
        if v.w < 2.0 || v.h < 2.0 || v.x < -0.01 || v.y < -0.01 || v.x + v.w > 100.01 || v.y + v.h > 100.01 {
            return Err(format!("“{}” must lie inside the screen and be at least 2 % wide and high.", v.name));
        }
        if !(0.0..=1.0).contains(&v.opacity) {
            return Err(format!("“{}”: the opacity is 0–100 %.", v.name));
        }
        match &v.content {
            Content::Words { part } if !["full", "lower", "words"].contains(&part.as_str()) => return Err(format!("“{}”: unknown kind of words.", v.name)),
            Content::Media { fit, .. } if !["cover", "contain"].contains(&fit.as_str()) => return Err(format!("“{}”: unknown fit.", v.name)),
            // more than this no phone reads from a pew
            Content::Qr { text } if text.len() > 1200 => return Err(format!("“{}”: that text is too long for a QR code. Use a payment link.", v.name)),
            Content::Countdown { of, .. } if !["timer", "back"].contains(&of.as_str()) => return Err(format!("“{}”: unknown countdown.", v.name)),
            Content::Text { size, .. } if !(2.0..=100.0).contains(size) => return Err(format!("“{}”: the text size is 2–100 % of the view.", v.name)),
            _ => {}
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
pub struct Template {
    pub name: &'static str,
    pub about: &'static str,
    pub canvas: Canvas,
}

fn view(id: &str, name: &str, x: f32, y: f32, w: f32, h: f32, content: Content) -> View {
    View { id: id.into(), name: name.into(), x, y, w, h, content, background: None, opacity: 1.0, border: None, radius: 0.0 }
}

fn words(part: &str) -> Content {
    Content::Words { part: part.into() }
}

fn text(t: &str) -> Content {
    Content::Text { text: t.into(), color: white(), size: 30.0, align: centre(), bold: true }
}

fn clock() -> Content {
    Content::Clock { seconds: false, color: white() }
}

fn panel(mut v: View, colour: &str) -> View {
    v.background = Some(colour.into());
    v
}

fn inset(mut v: View) -> View {
    v.border = Some(Border { color: "#ffffff".into(), width: 3.0 });
    v.radius = 4.0;
    v
}

fn canvas(views: Vec<View>) -> Canvas {
    Canvas { views, background: black() }
}

/// Starting arrangements; every view can be moved, resized and changed after.
pub fn templates() -> Vec<Template> {
    let e = || Content::Empty;
    vec![
        Template { name: "Single full screen", about: "One view: the live slide", canvas: canvas(vec![view("main", "Main", 0.0, 0.0, 100.0, 100.0, words("full"))]) },
        Template { name: "Side by side", about: "Two equal halves", canvas: canvas(vec![view("left", "Left", 0.0, 0.0, 50.0, 100.0, words("full")), view("right", "Right", 50.0, 0.0, 50.0, 100.0, e())]) },
        Template {
            name: "Three columns",
            about: "A wall in three: words in the middle",
            canvas: canvas(vec![view("left", "Left column", 0.0, 0.0, 33.34, 100.0, e()), view("centre", "Centre column", 33.33, 0.0, 33.34, 100.0, words("full")), view("right", "Right column", 66.66, 0.0, 33.34, 100.0, e())]),
        },
        Template {
            name: "Wide centre, two wings",
            about: "LED wall: a 16:9 centre and side panels",
            canvas: canvas(vec![view("left", "Left wing", 0.0, 0.0, 21.875, 100.0, e()), view("centre", "Centre", 21.875, 0.0, 56.25, 100.0, words("full")), view("right", "Right wing", 78.125, 0.0, 21.875, 100.0, e())]),
        },
        Template { name: "Picture in picture", about: "A full view with a small inset", canvas: canvas(vec![view("main", "Main", 0.0, 0.0, 100.0, 100.0, words("full")), inset(view("inset", "Inset", 68.0, 6.0, 28.0, 28.0, e()))]) },
        Template { name: "Camera with words", about: "A camera full screen, the words as a lower third", canvas: canvas(vec![view("camera", "Camera", 0.0, 0.0, 100.0, 100.0, e()), view("words", "Words", 0.0, 0.0, 100.0, 100.0, words("lower"))]) },
        Template { name: "Top and bottom", about: "Two bands", canvas: canvas(vec![view("top", "Top", 0.0, 0.0, 100.0, 50.0, words("full")), view("bottom", "Bottom", 0.0, 50.0, 100.0, 50.0, e())]) },
        Template { name: "Main plus sidebar", about: "A wide view and a side panel", canvas: canvas(vec![view("main", "Main", 0.0, 0.0, 70.0, 100.0, words("full")), panel(view("side", "Sidebar", 70.0, 0.0, 30.0, 100.0, e()), "#111827")]) },
        Template {
            name: "Squeeze bar",
            about: "16:9 picture, an information panel and a lower bar",
            canvas: canvas(vec![
                panel(view("bar", "Lower bar", 0.0, 82.0, 100.0, 18.0, text("Welcome")), "#111827"),
                panel(view("side", "Information", 78.0, 0.0, 22.0, 82.0, clock()), "#111827"),
                view("main", "Main", 0.0, 0.0, 78.0, 82.0, words("full")),
            ]),
        },
        Template {
            name: "Four quadrants",
            about: "Four equal parts",
            canvas: canvas(vec![view("tl", "Top left", 0.0, 0.0, 50.0, 50.0, words("full")), view("tr", "Top right", 50.0, 0.0, 50.0, 50.0, e()), view("bl", "Bottom left", 0.0, 50.0, 50.0, 50.0, e()), view("br", "Bottom right", 50.0, 50.0, 50.0, 50.0, e())]),
        },
        Template {
            name: "Three rows",
            about: "Full-width bands",
            canvas: canvas(vec![view("r1", "Top row", 0.0, 0.0, 100.0, 33.34, e()), view("r2", "Middle row", 0.0, 33.33, 100.0, 33.34, words("full")), view("r3", "Bottom row", 0.0, 66.66, 100.0, 33.34, e())]),
        },
        Template {
            name: "Header and sidebar",
            about: "A title strip, the main view and a sidebar",
            canvas: canvas(vec![
                panel(view("header", "Title strip", 0.0, 0.0, 100.0, 12.0, text("Sunday service")), "#111827"),
                view("main", "Main", 0.0, 12.0, 72.0, 88.0, words("full")),
                panel(view("side", "Sidebar", 72.0, 12.0, 28.0, 88.0, clock()), "#0b1220"),
            ]),
        },
        Template {
            name: "Main with two insets",
            about: "A wide background and two small views",
            canvas: canvas(vec![view("main", "Main", 0.0, 0.0, 100.0, 100.0, words("full")), inset(view("inset1", "Inset 1", 70.0, 6.0, 26.0, 26.0, e())), inset(view("inset2", "Inset 2", 70.0, 36.0, 26.0, 26.0, e()))]),
        },
        Template {
            name: "Left rail and two panels",
            about: "A side feed and two stacked panels",
            canvas: canvas(vec![view("rail", "Left rail", 0.0, 0.0, 25.0, 100.0, e()), view("upper", "Upper panel", 25.0, 0.0, 75.0, 50.0, words("full")), view("lower", "Lower panel", 25.0, 50.0, 75.0, 50.0, e())]),
        },
        Template {
            name: "Words beside the picture",
            about: "A picture or camera on the left, the words on the right",
            canvas: canvas(vec![view("picture", "Picture", 0.0, 0.0, 55.0, 100.0, e()), panel(view("words", "Words", 55.0, 0.0, 45.0, 100.0, words("words")), "#000000")]),
        },
        Template {
            name: "Lower third with clock",
            about: "For the stream: the words below, the time in a corner",
            canvas: canvas(vec![view("words", "Words", 0.0, 0.0, 100.0, 100.0, words("lower")), view("clock", "Clock", 84.0, 4.0, 13.0, 8.0, clock())]),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_template_can_be_saved() {
        let t = templates();
        assert!(t.len() >= 16);
        for x in &t {
            check(&x.canvas).unwrap_or_else(|e| panic!("{}: {e}", x.name));
        }
    }

    #[test]
    fn a_view_outside_the_screen_is_refused() {
        let mut c = templates()[0].canvas.clone();
        c.views[0].x = 10.0; // 10 + 100 > 100
        assert!(check(&c).is_err());
        assert!(check(&Canvas::default()).is_err(), "no views");
    }

    #[test]
    fn a_canvas_reads_back_with_defaults() {
        let c: Canvas = serde_json::from_str(r#"{"views":[{"id":"a","name":"A","x":0,"y":0,"w":100,"h":100,"content":{"kind":"words"}}]}"#).unwrap();
        assert_eq!(c.background, "#000000");
        assert_eq!(c.views[0].opacity, 1.0);
        assert_eq!(c.views[0].content, Content::Words { part: "full".into() });
        let back: Canvas = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        assert_eq!(back, c);
    }
}
