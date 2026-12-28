//! The camera switcher: the church's cameras by name, layouts of several cameras (and the
//! words), and how one gives way to the next. One JSON document in the settings: the cameras
//! belong to this computer. What is on the screens now is `live::Camera`.

use crate::canvas::{self, Canvas, Content};
use crate::live::Camera;
use crate::{Error, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

pub const KEY: &str = "camera_setup";
/// How a change can look: at once, dissolved, or behind a sweep of the church's colours.
pub const HOWS: [&str; 3] = ["cut", "fade", "sweep"];
pub const MODES: [&str; 3] = ["full", "behind", "corner"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Cam {
    pub id: i64,
    pub name: String,
    /// The browser's id for the camera, or "ndi:<name>\u{1}<address>".
    pub device_id: String,
    /// The camera's own name, to find it again when its id changes.
    #[serde(default)]
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Layout {
    pub id: i64,
    pub name: String,
    pub canvas: Canvas,
}

/// The sweep: bands of two colours cross the screen, with the church's logo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Sweep {
    pub color1: String,
    pub color2: String,
    pub ms: u32,
    pub logo: bool,
    /// A picture from the library in place of the church's logo.
    #[serde(default)]
    pub media_id: Option<i64>,
}

impl Default for Sweep {
    fn default() -> Self {
        Sweep { color1: "brand:1".into(), color2: "brand:2".into(), ms: 1300, logo: true, media_id: None }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Setup {
    pub cameras: Vec<Cam>,
    pub layouts: Vec<Layout>,
    /// The screens that take the cameras, by role.
    pub screens: Vec<String>,
    /// A single camera on a full screen: "full", "behind" the words, or in a "corner".
    pub mode: String,
    pub how: String,
    pub ms: u32,
    pub sweep: Sweep,
    /// The cameras whose last seconds are kept for replays (none: replays are off), how long
    /// a replay is and how fast it plays.
    pub replay: Vec<i64>,
    pub replay_secs: u32,
    pub replay_rate: f32,
}

/// Keeping more than this many cameras is too much for most computers.
pub const REPLAY_MOST: usize = 3;

impl Default for Setup {
    fn default() -> Self {
        Setup { cameras: vec![], layouts: vec![], screens: vec!["main".into()], mode: "full".into(), how: "fade".into(), ms: 500, sweep: Sweep::default(), replay: vec![], replay_secs: 8, replay_rate: 0.5 }
    }
}

fn bad(m: impl Into<String>) -> Error {
    Error::Format("Cameras".into(), "cameras", m.into())
}

pub fn check(s: &Setup) -> std::result::Result<(), String> {
    if s.cameras.len() > 12 {
        return Err("At most 12 cameras.".into());
    }
    if s.layouts.len() > 24 {
        return Err("At most 24 layouts.".into());
    }
    let ids = |v: Vec<i64>| v.iter().collect::<std::collections::HashSet<_>>().len() == v.len();
    if !ids(s.cameras.iter().map(|c| c.id).collect()) || !ids(s.layouts.iter().map(|l| l.id).collect()) {
        return Err("Two cameras or layouts have the same number.".into());
    }
    if let Some(c) = s.cameras.iter().find(|c| c.name.trim().is_empty() || c.device_id.is_empty()) {
        return Err(if c.device_id.is_empty() { format!("Choose the camera for “{}”.", c.name) } else { "Give each camera a name.".into() });
    }
    for l in &s.layouts {
        if l.name.trim().is_empty() {
            return Err("Give the layout a name.".into());
        }
        canvas::check(&l.canvas)?;
        if l.canvas.views.iter().filter(|v| matches!(v.content, Content::Words { .. })).count() > 1 {
            return Err("A camera layout shows the words once.".into());
        }
        if l.canvas.views.iter().any(|v| matches!(v.content, Content::Program)) {
            return Err("That view belongs to a squeeze back.".into());
        }
    }
    if s.screens.is_empty() {
        return Err("Choose at least one screen for the cameras.".into());
    }
    if s.replay.len() > REPLAY_MOST {
        return Err(format!("At most {REPLAY_MOST} cameras can be kept for replays."));
    }
    if !(3..=20).contains(&s.replay_secs) || !(0.1..=1.0).contains(&s.replay_rate) {
        return Err("That length or speed of a replay is not known.".into());
    }
    if !HOWS.contains(&s.how.as_str()) || !MODES.contains(&s.mode.as_str()) || s.ms > 5000 || !(600..=4000).contains(&s.sweep.ms) {
        return Err("That way of changing cameras is not known.".into());
    }
    Ok(())
}

pub fn get(conn: &Connection) -> Result<Setup> {
    let j: Option<String> = conn.query_row("SELECT value FROM setting WHERE key = ?1", [KEY], |r| r.get(0)).optional()?;
    // a damaged setting must not take the switcher away: start again
    Ok(j.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default())
}

pub fn save(conn: &Connection, s: &Setup) -> Result<()> {
    check(s).map_err(bad)?;
    conn.execute("INSERT INTO setting (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value", params![KEY, serde_json::to_string(s)?])?;
    Ok(())
}

/// A camera ("camera:3") or a layout ("layout:2") made ready for the screens.
pub fn scene(s: &Setup, source: &str, how: Option<&str>) -> Result<Camera> {
    let (kind, id) = source.split_once(':').and_then(|(k, n)| n.parse::<i64>().ok().map(|n| (k, n))).ok_or_else(|| bad("That camera is not known."))?;
    let how = how.filter(|h| HOWS.contains(h)).unwrap_or(&s.how).to_string();
    let base = Camera { source: Some(source.into()), ms: if how == "fade" { s.ms } else { 0 }, screens: s.screens.clone(), mode: s.mode.clone(), ..Camera::default() };
    match kind {
        "camera" => {
            let c = s.cameras.iter().find(|c| c.id == id).ok_or_else(|| bad("That camera is no longer in the list."))?;
            Ok(Camera { device_id: c.device_id.clone(), label: if c.label.is_empty() { c.name.clone() } else { c.label.clone() }, name: c.name.clone(), ..base })
        }
        "layout" => {
            let l = s.layouts.iter().find(|l| l.id == id).ok_or_else(|| bad("That layout was deleted."))?;
            Ok(Camera { label: l.name.clone(), name: l.name.clone(), mode: "full".into(), canvas: Some(l.canvas.clone()), ..base })
        }
        _ => Err(bad("That camera is not known.")),
    }
}

/// A replay made ready for the screens, where and how the cameras are shown.
pub fn replay(s: &Setup, clip: crate::live::Clip, name: &str) -> Result<Camera> {
    if clip.len_ms < 500 || clip.len_ms > 60_000 || !(0.1..=1.0).contains(&clip.rate) {
        return Err(bad("That replay is too short, too long or too fast."));
    }
    Ok(Camera { source: Some(format!("replay:{}", clip.at_ms)), name: name.into(), label: "Replay".into(), ms: if s.how == "fade" { s.ms } else { 0 }, screens: s.screens.clone(), mode: s.mode.clone(), clip: Some(clip), ..Camera::default() })
}

/// The source of the camera or layout at this place in the list (from 1), for buttons.
pub fn at(s: &Setup, kind: &str, place: usize) -> Option<String> {
    let i = place.checked_sub(1)?;
    if kind == "layout" { s.layouts.get(i).map(|l| format!("layout:{}", l.id)) } else { s.cameras.get(i).map(|c| format!("camera:{}", c.id)) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::live::Mode;

    fn setup() -> Setup {
        let cam = |id: i64, name: &str| Cam { id, name: name.into(), device_id: format!("dev{id}"), label: format!("USB {id}") };
        let canvas: Canvas = serde_json::from_value(serde_json::json!({ "background": "#000000", "views": [
            { "id": "a", "name": "Left", "x": 0, "y": 0, "w": 50, "h": 100, "content": { "kind": "camera", "device_id": "dev1" } },
            { "id": "w", "name": "Words", "x": 50, "y": 0, "w": 50, "h": 100, "content": { "kind": "words", "part": "full" } } ] })).unwrap();
        Setup { cameras: vec![cam(1, "Pulpit"), cam(4, "Choir")], layouts: vec![Layout { id: 2, name: "Beside the words".into(), canvas }], ..Setup::default() }
    }

    #[test]
    fn is_kept_and_checked() {
        let c = crate::db::open_memory().unwrap();
        assert_eq!(get(&c).unwrap(), Setup::default());
        save(&c, &setup()).unwrap();
        assert_eq!(get(&c).unwrap(), setup());
        let mut two = setup();
        let w = two.layouts[0].canvas.views[1].clone();
        two.layouts[0].canvas.views.push(crate::canvas::View { id: "w2".into(), ..w });
        assert!(save(&c, &two).unwrap_err().to_string().contains("words once"));
        assert!(save(&c, &Setup { screens: vec![], ..setup() }).is_err());
        assert!(save(&c, &Setup { how: "spin".into(), ..setup() }).is_err());
        let mut same = setup();
        same.cameras[1].id = 1;
        assert!(save(&c, &same).is_err());
        c.execute("UPDATE setting SET value = 'damaged' WHERE key = ?1", [KEY]).unwrap();
        assert_eq!(get(&c).unwrap(), Setup::default());
    }

    #[test]
    fn a_source_becomes_a_scene() {
        let s = setup();
        let c = scene(&s, "camera:4", None).unwrap();
        assert_eq!((c.name.as_str(), c.device_id.as_str(), c.ms, c.canvas.is_some()), ("Choir", "dev4", 500, false));
        assert_eq!(scene(&s, "camera:4", Some("cut")).unwrap().ms, 0);
        assert!(scene(&s, "layout:2", None).unwrap().canvas.is_some());
        assert!(scene(&s, "camera:9", None).is_err());
        assert!(scene(&s, "nonsense", None).is_err());
        assert_eq!(at(&s, "camera", 2).as_deref(), Some("camera:4"));
        assert_eq!(at(&s, "layout", 1).as_deref(), Some("layout:2"));
        assert_eq!(at(&s, "camera", 0), None);
    }

    #[test]
    fn a_replay_is_a_camera_with_a_clip() {
        use crate::live::Clip;
        let clip = Clip { src: "media:replays/a.webm".into(), from_ms: 4000, len_ms: 8000, rate: 0.5, at_ms: 77, back: Some("camera:4".into()) };
        assert_eq!(clip.lasts_ms(), 16000);
        let c = replay(&setup(), clip.clone(), "Choir, replay").unwrap();
        assert_eq!((c.source.as_deref(), c.ms, c.clip.as_ref()), (Some("replay:77"), 500, Some(&clip)));
        assert!(c.shows("main", "full", Mode::Live));
        assert!(replay(&setup(), Clip { rate: 4.0, ..clip.clone() }, "x").is_err() && replay(&setup(), Clip { len_ms: 0, ..clip }, "x").is_err());
        assert!(check(&Setup { replay: vec![1, 2, 3, 4], ..setup() }).is_err());
        // a setup saved before there were replays
        let old: Setup = serde_json::from_str(r##"{"cameras":[],"layouts":[],"screens":["main"],"mode":"full","how":"cut","ms":0,"sweep":{"color1":"#fff","color2":"#000","ms":1300,"logo":true}}"##).unwrap();
        assert_eq!((old.replay.len(), old.replay_secs), (0, 8));
    }

    #[test]
    fn a_lower_third_keeps_its_camera_while_the_main_screen_is_blank() {
        let c = Camera { screens: vec!["main".into(), "alternate".into()], mode: "behind".into(), ..Camera::default() };
        assert!(c.shows("main", "full", Mode::Live) && !c.shows("main", "full", Mode::Blank) && !c.shows("main", "full", Mode::Logo));
        assert!(c.shows("alternate", "lower", Mode::Blank));
        assert!(!c.shows("foldback", "full", Mode::Live) && !c.shows("main", "stage", Mode::Live) && !c.shows("main", "canvas", Mode::Live));
        // saved by an earlier version: the main screen
        let old: Camera = serde_json::from_str(r#"{"device_id":"x","label":"Cam","mode":"full"}"#).unwrap();
        assert!(old.shows("main", "full", Mode::Live) && !old.shows("alternate", "lower", Mode::Live));
    }
}
