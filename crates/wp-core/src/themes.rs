//! Themes ("looks"): a background, a transition and a stack of layers, stored as
//! JSON in the `theme` table. The layer model is defined by the renderer in the UI
//! (ui/src/theme/types.ts); here we store, validate the essentials, seed the
//! built-ins, and track the default theme for each kind.

use crate::{Error, Result};
use rusqlite::{params, Connection};
use serde::Serialize;
use serde_json::Value;

pub const KINDS: &[&str] = &["song", "scripture", "announcement", "lower_third", "foldback"];

const BUILTINS: &[&str] = &[
    include_str!("../themes/classic.json"),
    include_str!("../themes/scripture.json"),
    include_str!("../themes/lower-third.json"),
    include_str!("../themes/announcement.json"),
];

#[derive(Debug, Clone, Serialize)]
pub struct ThemeRow {
    pub id: i64,
    pub name: String,
    pub kind: String,
    pub is_default: bool,
    pub theme: Value,
}

fn bad(msg: impl Into<String>) -> Error {
    Error::Format("Theme".into(), "theme", msg.into())
}

/// Checks the parts every renderer relies on. Returns (name, kind).
pub fn validate(t: &Value) -> Result<(String, String)> {
    let name = t.get("name").and_then(Value::as_str).map(str::trim).unwrap_or_default().to_string();
    if name.is_empty() {
        return Err(bad("A theme needs a name."));
    }
    let kind = t.get("kind").and_then(Value::as_str).unwrap_or_default().to_string();
    if !KINDS.contains(&kind.as_str()) {
        return Err(bad(format!("Unknown theme type “{kind}”.")));
    }
    let layers = t.get("layers").and_then(Value::as_array).ok_or_else(|| bad("A theme needs a list of layers."))?;
    let mut ids = std::collections::HashSet::new();
    for l in layers {
        let id = l.get("id").and_then(Value::as_str).ok_or_else(|| bad("Every layer needs an id."))?;
        if !ids.insert(id.to_string()) {
            return Err(bad(format!("Two layers share the id “{id}”.")));
        }
        let k = l.get("kind").and_then(Value::as_str).unwrap_or_default();
        if !["text", "shape", "image", "ticker"].contains(&k) {
            return Err(bad(format!("Layer “{id}” has an unknown type “{k}”.")));
        }
        for f in ["x", "y", "w", "h"] {
            if l.get(f).and_then(Value::as_f64).is_none() {
                return Err(bad(format!("Layer “{id}” is missing its {f} position.")));
            }
        }
    }
    let size = serde_json::to_vec(t)?.len();
    if size > 12_000_000 {
        return Err(bad("This theme is over 12 MB, usually because of a large image. Use a smaller image."));
    }
    Ok((name, kind))
}

/// Adds the built-in themes to an empty library and makes them the defaults.
/// The starter gallery: ready-made themes for Ghanaian church use. They use the brand
/// kit's colours and fonts, so they take on the church's look when added.
const GALLERY: &[&str] = &[
    include_str!("../themes/gallery/methodist-hymn-bilingual.json"),
    include_str!("../themes/gallery/hymn-white-box.json"),
    include_str!("../themes/gallery/scripture-reference-bar.json"),
    include_str!("../themes/gallery/stream-lower-third-clean.json"),
    include_str!("../themes/gallery/stream-lower-third-lines.json"),
    include_str!("../themes/gallery/announcement-bold.json"),
];

pub fn gallery() -> Vec<Value> {
    GALLERY.iter().filter_map(|s| serde_json::from_str(s).ok()).collect()
}

pub fn seed(conn: &Connection) -> Result<()> {
    let n: i64 = conn.query_row("SELECT count(*) FROM theme", [], |r| r.get(0))?;
    if n > 0 {
        // a library made before a theme kind existed gets that kind's built-in once
        for src in BUILTINS {
            let v: Value = serde_json::from_str(src)?;
            let kind = v["kind"].as_str().unwrap_or_default();
            let have: i64 = conn.query_row("SELECT count(*) FROM theme WHERE kind = ?1", [kind], |r| r.get(0))?;
            if have == 0 {
                let id = save(conn, None, &v)?;
                set_default(conn, kind, id)?;
            }
        }
        return Ok(());
    }
    for src in BUILTINS {
        let v: Value = serde_json::from_str(src)?;
        let id = save(conn, None, &v)?;
        let kind = v["kind"].as_str().unwrap_or_default();
        set_default(conn, kind, id)?;
    }
    Ok(())
}

pub fn save(conn: &Connection, id: Option<i64>, theme: &Value) -> Result<i64> {
    let (name, kind) = validate(theme)?;
    // the link to its scripture layout stays, though the editor's copy may not carry it
    let mut theme = theme.clone();
    if let Some(id) = id {
        if theme.get(SCRIPTURE).map_or(true, Value::is_null) {
            if let Some(c) = companion(conn, id) {
                theme[SCRIPTURE] = Value::from(c);
            }
        }
    }
    // a drawn background's picture that could not be made this time: the last one is kept
    if let Some(id) = id {
        if theme["background"]["kind"] == "art" && theme["background"]["image"].is_null() {
            if let Ok(old) = get(conn, id) {
                if old["background"]["art"] == theme["background"]["art"] {
                    theme["background"]["image"] = old["background"]["image"].clone();
                }
            }
        }
    }
    let theme = &theme;
    let json = serde_json::to_string(theme)?;
    let version = theme.get("schema_version").and_then(Value::as_i64).unwrap_or(1);
    match id {
        Some(id) => {
            let n = conn.execute("UPDATE theme SET name=?2, kind=?3, schema_version=?4, json=?5 WHERE id=?1", params![id, name, kind, version, json])?;
            if n == 0 {
                return Err(bad("This theme was deleted while it was being edited."));
            }
            Ok(id)
        }
        None => {
            conn.execute("INSERT INTO theme (name, kind, schema_version, json) VALUES (?1, ?2, ?3, ?4)", params![name, kind, version, json])?;
            Ok(conn.last_insert_rowid())
        }
    }
}

pub fn default_id(conn: &Connection, kind: &str) -> Option<i64> {
    conn.query_row("SELECT value FROM setting WHERE key = ?1", [format!("theme_default_{kind}")], |r| r.get::<_, String>(0))
        .ok()
        .and_then(|v| v.parse().ok())
}

pub fn set_default(conn: &Connection, kind: &str, id: i64) -> Result<()> {
    conn.execute("INSERT OR REPLACE INTO setting (key, value) VALUES (?1, ?2)", params![format!("theme_default_{kind}"), id.to_string()])?;
    Ok(())
}

pub fn list(conn: &Connection) -> Result<Vec<ThemeRow>> {
    let mut st = conn.prepare("SELECT id, name, kind, json FROM theme ORDER BY kind, name")?;
    let rows: Vec<(i64, String, String, String)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect::<std::result::Result<_, _>>()?;
    let mut out = Vec::new();
    for (id, name, kind, json) in rows {
        let is_default = default_id(conn, &kind) == Some(id);
        out.push(ThemeRow { id, name, kind, is_default, theme: serde_json::from_str(&json)? });
    }
    Ok(out)
}

pub fn get(conn: &Connection, id: i64) -> Result<Value> {
    let json: String = conn.query_row("SELECT json FROM theme WHERE id = ?1", [id], |r| r.get(0))?;
    Ok(serde_json::from_str(&json)?)
}

/// For the windows: a background drawn by the app goes without its picture. They draw it
/// themselves (the picture is for the built-in renderer), and it made every theme, and so
/// every step in the theme editor, hundreds of kilobytes heavier.
pub fn light(mut t: Value) -> Value {
    if t["background"]["kind"] == "art" && t["background"]["art"].is_object() {
        t["background"]["image"] = Value::Null;
    }
    t
}

/// The theme to use for a kind: the chosen default, else any theme of that kind,
/// else the built-in one (so output never lacks a theme).
pub fn for_kind(conn: &Connection, kind: &str) -> Result<Value> {
    if let Some(id) = default_id(conn, kind) {
        if let Ok(t) = get(conn, id) {
            return Ok(t);
        }
    }
    if let Ok(json) = conn.query_row("SELECT json FROM theme WHERE kind = ?1 ORDER BY id LIMIT 1", [kind], |r| r.get::<_, String>(0)) {
        return Ok(serde_json::from_str(&json)?);
    }
    let builtin = BUILTINS.iter().filter_map(|s| serde_json::from_str::<Value>(s).ok()).find(|v| v["kind"] == kind);
    Ok(builtin.unwrap_or_else(|| serde_json::from_str(BUILTINS[0]).expect("built-in theme is valid")))
}

pub fn duplicate(conn: &Connection, id: i64) -> Result<i64> {
    let mut t = get(conn, id)?;
    let name = format!("{} copy", t["name"].as_str().unwrap_or("Theme"));
    t["name"] = Value::String(name.clone());
    // its scripture layout is copied with it
    if let Some(c) = companion(conn, id) {
        if let Ok(mut sc) = get(conn, c) {
            sc["name"] = Value::String(name);
            t[SCRIPTURE] = Value::from(save(conn, None, &sc)?);
        }
    }
    save(conn, None, &t)
}

// ---------- one theme per screen: a songs layout and a scripture layout ----------

/// Where a theme keeps the id of its scripture layout (a theme of kind "scripture").
pub const SCRIPTURE: &str = "scripture_theme_id";

/// A theme's scripture layout, if it has one.
pub fn companion(conn: &Connection, id: i64) -> Option<i64> {
    conn.query_row("SELECT json_extract(json, '$.scripture_theme_id') FROM theme WHERE id = ?1", [id], |r| r.get::<_, Option<i64>>(0))
        .ok()
        .flatten()
        .filter(|c| conn.query_row("SELECT 1 FROM theme WHERE id = ?1 AND kind = 'scripture'", [c], |_| Ok(())).is_ok())
}

/// The scripture layout of a theme, made when it has none: built from the theme's own
/// layout (see `scripture_from`), so a lower third reads scripture as a lower third and a
/// compact theme stays compact.
pub fn ensure_companion(conn: &Connection, id: i64) -> Result<i64> {
    if let Some(c) = companion(conn, id) {
        return Ok(c);
    }
    let mut t = get(conn, id)?;
    let sc = scripture_from(&t, &for_kind(conn, "scripture")?);
    let c = save(conn, None, &sc)?;
    t[SCRIPTURE] = Value::from(c);
    save(conn, Some(id), &t)?;
    Ok(c)
}

/// Any theme as a scripture layout (not saved): what the editor's "Copy layout from…"
/// puts on a Scripture page.
pub fn as_scripture(conn: &Connection, id: i64) -> Result<Value> {
    let t = get(conn, id)?;
    if t["kind"] == "scripture" {
        return Ok(t);
    }
    Ok(scripture_from(&t, &for_kind(conn, "scripture")?))
}

/// A scripture layout from a songs (or lower-third) layout: the same background, boxes,
/// fonts and animations; the words box takes the verses, the second-language box the
/// second translation, and a reference line is added beside the words if there is none,
/// below them where there is room, else above, else inside the bottom of the words box.
/// A theme with no words box gets the service's scripture theme with its background.
pub fn scripture_from(t: &Value, fallback: &Value) -> Value {
    let layers = t["layers"].as_array().cloned().unwrap_or_default();
    let words = layers.iter().position(|l| l["kind"] == "text" && l["field"] == "lyrics");
    let Some(wi) = words else {
        let mut sc = fallback.clone();
        sc["name"] = t["name"].clone();
        sc["kind"] = Value::from("scripture");
        sc["background"] = t["background"].clone();
        if let Some(o) = sc.as_object_mut() {
            o.remove(SCRIPTURE);
            o.remove("id");
        }
        return sc;
    };
    let mut sc = t.clone();
    sc["kind"] = Value::from("scripture");
    if let Some(o) = sc.as_object_mut() {
        o.remove(SCRIPTURE);
        o.remove("id");
    }
    let mut layers = layers;
    if !layers.iter().any(|l| l["kind"] == "text" && l["field"] == "reference") {
        let num = |v: &Value| v.as_f64().unwrap_or(0.0);
        let w = layers[wi].clone();
        // the words and the second language together
        let (mut top, mut bottom) = (num(&w["y"]), num(&w["y"]) + num(&w["h"]));
        for l in layers.iter().filter(|l| l["kind"] == "text" && l["field"] == "second" && l["hidden"] != true) {
            top = top.min(num(&l["y"]));
            bottom = bottom.max(num(&l["y"]) + num(&l["h"]));
        }
        let mut h = 6.0;
        let below = 98.0 - bottom - 0.5; // room under the words, inside the safe edge
        let y = if below >= h + 0.5 {
            bottom + 1.0
        } else if top - h - 1.0 >= 2.0 {
            top - h - 1.0
        } else if below >= 4.0 {
            // a thin strip is enough: the reference shrinks to fit it
            h = below;
            bottom + 0.5
        } else {
            // no room outside: the words give up their bottom
            let nh = (num(&w["h"]) - h - 1.0).max(10.0);
            layers[wi]["h"] = Value::from(nh);
            num(&w["y"]) + nh + 1.0
        };
        let mut r = w.clone();
        r["id"] = Value::from("reference");
        r["name"] = Value::from("Reference");
        r["field"] = Value::from("reference");
        r["text"] = Value::from("");
        r["solo"] = Value::Null;
        r["y"] = Value::from(y);
        r["h"] = Value::from(h);
        let size = (num(&w["style"]["size"]) * 0.55).clamp(3.0, 6.0);
        r["style"]["size"] = Value::from(size);
        r["style"]["minSize"] = Value::from(3.0_f64.min(size));
        r["style"]["autoFit"] = Value::from(true);
        r["style"]["weight"] = Value::from(500);
        r["style"]["valign"] = Value::from("middle");
        if let Some(o) = r["style"].as_object_mut() {
            o.remove("box"); // the reference sits on the background, not in its own box
        }
        layers.push(r);
    }
    sc["layers"] = Value::Array(layers);
    sc
}

/// A theme whose readings still use the layout made for it before 21 December 2026.
#[derive(Debug, Clone, Serialize)]
pub struct OldScripture {
    pub id: i64,
    pub name: String,
    pub now: Value,
    pub rebuilt: Value,
}

const REBUILD_ASKED: &str = "scripture_rebuild_asked";

/// A layout without what the old way took from the theme itself (its name and background).
fn design_of(t: &Value) -> Value {
    let mut d = t.clone();
    if let Some(o) = d.as_object_mut() {
        for k in ["name", "kind", "background", "id", "schema_version", SCRIPTURE] {
            o.remove(k);
        }
    }
    d
}

/// Themes given a scripture layout the old way: the service's full-screen one with only the
/// theme's background. One that was changed by hand since, or paired with a scripture theme
/// of its own, no longer matches it and is left out. Empty once the operator has answered.
pub fn old_scripture_layouts(conn: &Connection) -> Result<Vec<OldScripture>> {
    if conn.query_row("SELECT 1 FROM setting WHERE key = ?1", [REBUILD_ASKED], |_| Ok(())).is_ok() {
        return Ok(vec![]);
    }
    let fallback = for_kind(conn, "scripture")?;
    let service = default_id(conn, "scripture");
    let old = [design_of(&builtin("scripture")), design_of(&fallback)];
    let mut out = vec![];
    for t in list(conn)?.into_iter().filter(|t| t.kind == "song") {
        let Some(c) = companion(conn, t.id) else { continue };
        let now = get(conn, c)?;
        let d = design_of(&now);
        // the service's own scripture theme is a design in its own right, unless it is
        // the built-in one under this theme's name
        let made = if service == Some(c) { d == old[0] } else { old.contains(&d) };
        if !made || now["name"] != t.theme["name"] {
            continue;
        }
        let rebuilt = scripture_from(&t.theme, &fallback);
        if design_of(&rebuilt) != d {
            out.push(OldScripture { id: t.id, name: t.name, now, rebuilt });
        }
    }
    Ok(out)
}

/// The operator's answer: rebuilds the chosen themes' scripture layouts from their songs
/// layouts (none: all stay), and does not ask again. Returns how many changed.
pub fn rebuild_scripture_layouts(conn: &Connection, ids: &[i64]) -> Result<usize> {
    let chosen: Vec<OldScripture> = old_scripture_layouts(conn)?.into_iter().filter(|o| ids.contains(&o.id)).collect();
    let tx = conn.unchecked_transaction()?;
    for o in &chosen {
        if let Some(c) = companion(&tx, o.id) {
            save(&tx, Some(c), &o.rebuilt)?;
        }
    }
    tx.execute("INSERT OR REPLACE INTO setting (key, value) VALUES (?1, '1')", [REBUILD_ASKED])?;
    tx.commit()?;
    Ok(chosen.len())
}

/// The scripture layout of the service's lower third, when it has one: what a lower-third
/// screen with no theme of its own shows for readings.
pub fn lower_reading(conn: &Connection) -> Option<Value> {
    companion(conn, default_id(conn, "lower_third")?).and_then(|c| get(conn, c).ok())
}

/// The scripture layout to edit for a theme. What is edited must be what is shown: when the
/// service's songs theme has none of its own, the layout readings use now becomes it (unless
/// it belongs to another theme); any other theme gets one made from its songs layout.
pub fn layout_to_edit(conn: &Connection, id: i64) -> Result<i64> {
    if companion(conn, id).is_none() && default_id(conn, "song") == Some(id) {
        if let Some(d) = default_id(conn, "scripture").filter(|d| get(conn, *d).is_ok()) {
            let taken: i64 = conn.query_row("SELECT count(*) FROM theme WHERE json_extract(json, '$.scripture_theme_id') = ?1", [d], |r| r.get(0))?;
            if taken == 0 {
                let mut t = get(conn, id)?;
                t[SCRIPTURE] = Value::from(d);
                save(conn, Some(id), &t)?;
                return Ok(d);
            }
        }
    }
    ensure_companion(conn, id)
}

/// After an edit: readings in the service use the scripture layout of the service's theme,
/// should they have been left on another one.
pub fn follow_edit(conn: &Connection, id: i64) -> Result<()> {
    if default_id(conn, "song").and_then(|s| companion(conn, s)) == Some(id) && default_id(conn, "scripture") != Some(id) {
        set_default(conn, "scripture", id)?;
    }
    Ok(())
}

/// The theme a screen shows for an item: the item's own (or the rules') on the main
/// screen, else the screen's theme, else the service's; for a reading, that theme's
/// scripture layout. A lower-third screen with no theme of its own uses the lower third.
pub fn for_screen(conn: &Connection, screen_theme: Option<i64>, lower: bool, item_kind: &str, own: Option<i64>) -> Value {
    if let Some(t) = own.and_then(|i| get(conn, i).ok()) {
        return t;
    }
    let screen = screen_theme.filter(|i| get(conn, *i).is_ok());
    let base = match screen {
        Some(i) => i,
        None if lower => {
            let own = if item_kind == "scripture" { lower_reading(conn) } else { None };
            return own.unwrap_or_else(|| for_kind(conn, "lower_third").unwrap_or_else(|_| builtin("lower_third")));
        }
        None => return for_kind(conn, if item_kind == "scripture" { "scripture" } else { "song" }).unwrap_or_else(|_| builtin("song")),
    };
    if item_kind == "scripture" {
        if let Some(c) = companion(conn, base).and_then(|c| get(conn, c).ok()) {
            return c;
        }
        // a lower third without a scripture layout shows readings as it shows songs
        let t = get(conn, base).unwrap_or_else(|_| builtin("song"));
        if t["kind"] == "lower_third" {
            return t;
        }
        return for_kind(conn, "scripture").unwrap_or_else(|_| builtin("scripture"));
    }
    get(conn, base).unwrap_or_else(|_| builtin("song"))
}

fn builtin(kind: &str) -> Value {
    BUILTINS.iter().filter_map(|s| serde_json::from_str::<Value>(s).ok()).find(|v| v["kind"] == kind).unwrap_or_else(|| serde_json::from_str(BUILTINS[0]).expect("built-in theme is valid"))
}

/// Once: each songs theme gets its scripture layout. A scripture theme of the same name
/// ("Live stream" and "Live stream (scripture)") becomes it; else one is made from the
/// service's scripture theme with the songs theme's background. A scripture theme left over
/// gets a songs theme of its own, so every scripture look can still be chosen for a screen.
pub fn pair_scripture(conn: &Connection) -> Result<()> {
    if conn.query_row("SELECT 1 FROM setting WHERE key = 'themes_paired'", [], |_| Ok(())).is_ok() {
        return Ok(());
    }
    let base = |n: &str| {
        let f = crate::text::fold(n);
        f.split_whitespace().filter(|w| !["scripture", "scriptures", "bible", "verse", "verses", "reading", "readings"].contains(w)).collect::<Vec<_>>().join(" ")
    };
    let rows = |kind: &str| -> Result<Vec<(i64, String)>> {
        let mut st = conn.prepare("SELECT id, name FROM theme WHERE kind = ?1 ORDER BY id")?;
        let v = st.query_map([kind], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<std::result::Result<_, _>>()?;
        Ok(v)
    };
    let tx = conn.unchecked_transaction()?;
    let mut free: Vec<(i64, String)> = rows("scripture")?;
    for (id, name) in rows("song")? {
        if companion(&tx, id).is_some() {
            free.retain(|(c, _)| Some(*c) != companion(&tx, id));
            continue;
        }
        let want = base(&name);
        let found = free.iter().position(|(_, n)| base(n) == want);
        let c = match found {
            Some(k) => {
                let (c, _) = free.remove(k);
                let mut t = get(&tx, id)?;
                t[SCRIPTURE] = Value::from(c);
                save(&tx, Some(id), &t)?;
                c
            }
            None => ensure_companion(&tx, id)?,
        };
        let _ = c;
    }
    // scripture looks with no songs theme: one of their own, linked
    for (c, _) in free {
        let mut t = get(&tx, c)?;
        t["kind"] = Value::from("song");
        t[SCRIPTURE] = Value::from(c);
        save(&tx, None, &t)?;
    }
    // the service's scripture theme follows its songs theme
    if let Some(d) = default_id(&tx, "song").and_then(|d| companion(&tx, d)) {
        set_default(&tx, "scripture", d)?;
    }
    tx.execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('themes_paired', '1')", [])?;
    tx.commit()?;
    Ok(())
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    let kind: String = conn.query_row("SELECT kind FROM theme WHERE id = ?1", [id], |r| r.get(0))?;
    // a theme's scripture layout goes with it
    if let Some(c) = companion(conn, id) {
        let shared: i64 = conn.query_row("SELECT count(*) FROM theme WHERE id <> ?1 AND json_extract(json, '$.scripture_theme_id') = ?2", params![id, c], |r| r.get(0))?;
        let others: i64 = conn.query_row("SELECT count(*) FROM theme WHERE kind = 'scripture' AND id <> ?1", [c], |r| r.get(0))?;
        if shared == 0 && others > 0 {
            conn.execute("DELETE FROM theme WHERE id = ?1", [c])?;
            if default_id(conn, "scripture") == Some(c) {
                let next: i64 = conn.query_row("SELECT id FROM theme WHERE kind = 'scripture' ORDER BY id LIMIT 1", [], |r| r.get(0))?;
                set_default(conn, "scripture", next)?;
            }
        }
    }
    let others: i64 = conn.query_row("SELECT count(*) FROM theme WHERE kind = ?1 AND id <> ?2", params![kind, id], |r| r.get(0))?;
    if others == 0 {
        return Err(bad("This is the only theme of its type. Make another one before deleting it."));
    }
    conn.execute("DELETE FROM theme WHERE id = ?1", [id])?;
    if default_id(conn, &kind) == Some(id) {
        let next: i64 = conn.query_row("SELECT id FROM theme WHERE kind = ?1 ORDER BY id LIMIT 1", [&kind], |r| r.get(0))?;
        set_default(conn, &kind, next)?;
        // the theme that takes over brings its scripture layout with it
        if kind == "song" {
            if let Some(c) = companion(conn, next) {
                set_default(conn, "scripture", c)?;
            }
        }
    }
    Ok(())
}

// ---------- sharing themes between churches (.wptheme) ----------

pub const FORMAT: &str = "worship-presenter-theme";

fn media_refs(v: &Value, out: &mut Vec<String>) {
    match v {
        Value::String(s) => {
            if let Some(p) = s.strip_prefix("media:") {
                if !out.iter().any(|x| x == p) {
                    out.push(p.to_string());
                }
            }
        }
        Value::Array(a) => a.iter().for_each(|x| media_refs(x, out)),
        Value::Object(o) => o.values().for_each(|x| media_refs(x, out)),
        _ => {}
    }
}

/// A .wptheme file: the theme plus every library file it uses, so it works on
/// another computer. Pictures stored inside the theme are already self-contained.
pub fn export(conn: &Connection, media_dir: &std::path::Path, id: i64) -> Result<Vec<u8>> {
    let theme = get(conn, id)?;
    let files = pack_files(&theme, media_dir);
    Ok(serde_json::to_vec(&serde_json::json!({ "format": FORMAT, "version": 1, "theme": theme, "files": files }))?)
}

/// The library files that `v` uses, as text inside a shared file.
pub(crate) fn pack_files(v: &Value, media_dir: &std::path::Path) -> serde_json::Map<String, Value> {
    use base64::Engine;
    let mut refs = Vec::new();
    media_refs(v, &mut refs);
    let mut files = serde_json::Map::new();
    for r in refs {
        // thumbnails are remade on the other side; a missing file is left out, not fatal
        if let Ok(bytes) = std::fs::read(media_dir.join(&r)) {
            files.insert(r, Value::String(base64::engine::general_purpose::STANDARD.encode(bytes)));
        }
    }
    files
}

/// Puts the files of a shared theme or title into this library; `json` comes back with
/// their new places in it.
pub(crate) fn unpack_files(conn: &Connection, media_dir: &std::path::Path, files: &serde_json::Map<String, Value>, mut json: String) -> Result<String> {
    use base64::Engine;
    for (path, data) in files {
        let data = base64::engine::general_purpose::STANDARD
            .decode(data.as_str().unwrap_or_default())
            .map_err(|_| bad("A file inside it is damaged."))?;
        let p = std::path::Path::new(path);
        let kind = crate::media::kind_of(p).ok_or_else(|| bad(format!("The file contains an unsupported file ({path}).")))?;
        // only a plain relative path may come from a theme file: no "..", no drive
        // letter or leading slash (joining an absolute path would replace the media
        // folder and write anywhere on the computer)
        if !crate::media::is_plain_relative(path) {
            return Err(bad("The file contains an unsafe file path."));
        }
        // reuse an identical file already here (same name or an earlier renamed copy)
        let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let ext = p.extension().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let dir = p.parent().map(|d| d.to_string_lossy().replace('\\', "/")).filter(|d| !d.is_empty()).unwrap_or_else(|| format!("{kind}s"));
        let mut rel = path.clone();
        let mut n = 2;
        let mut reuse = false;
        while media_dir.join(&rel).exists() {
            if std::fs::read(media_dir.join(&rel)).map(|b| b == data).unwrap_or(false) {
                reuse = true;
                break;
            }
            rel = format!("{dir}/{stem}-{n}.{ext}");
            n += 1;
        }
        if !reuse {
            std::fs::create_dir_all(media_dir.join(&rel).parent().unwrap_or(media_dir))?;
            std::fs::write(media_dir.join(&rel), &data)?;
            if !path.starts_with("thumbs/") {
                conn.execute("INSERT INTO media (kind, path, title) VALUES (?1, ?2, ?3)", params![kind, rel, stem.replace(['-', '_'], " ")])?;
            }
        }
        if rel != *path {
            json = json.replace(&format!("\"media:{path}\""), &format!("\"media:{rel}\""));
        }
    }
    Ok(json)
}

/// Adds a .wptheme to this library as a new theme and returns (id, name). Its files
/// go into the media library; a file already here with the same bytes is reused.
pub fn import(conn: &Connection, media_dir: &std::path::Path, bytes: &[u8]) -> Result<(i64, String)> {
    let pkg: Value = serde_json::from_slice(bytes).map_err(|_| bad("This is not a Worship Presenter theme file."))?;
    if pkg.get("format").and_then(Value::as_str) != Some(FORMAT) {
        return Err(bad("This is not a Worship Presenter theme file."));
    }
    let mut json = serde_json::to_string(pkg.get("theme").ok_or_else(|| bad("The theme file is empty."))?)?;
    if let Some(files) = pkg.get("files").and_then(Value::as_object) {
        json = unpack_files(conn, media_dir, files, json)?;
    }
    let mut theme: Value = serde_json::from_str(&json)?;
    let mut name = theme["name"].as_str().unwrap_or("Imported theme").to_string();
    let taken = |n: &str| conn.query_row("SELECT 1 FROM theme WHERE name = ?1", [n], |_| Ok(())).is_ok();
    if taken(&name) {
        let base = format!("{name} (imported)");
        name = base.clone();
        let mut i = 2;
        while taken(&name) {
            name = format!("{base} {i}");
            i += 1;
        }
    }
    theme["name"] = Value::String(name.clone());
    let id = save(conn, None, &theme)?;
    Ok((id, name))
}

#[cfg(test)]
mod gallery_tests {
    #[test]
    fn every_gallery_theme_is_valid_and_saves() {
        let c = crate::db::open_memory().unwrap();
        let g = super::gallery();
        assert_eq!(g.len(), 6, "all six read");
        for t in &g {
            let (name, kind) = super::validate(t).unwrap();
            let id = super::save(&c, None, t).unwrap();
            assert!(id > 0, "{name} ({kind}) saved");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn theme_files_cannot_escape_the_media_folder() {
        for evil in ["../x.png", "C:/Users/x/AppData/x.png", "/etc/x.png", "\\\\server\\share\\x.png", "images/../../x.png", "C:x.png"] {
            assert!(!crate::media::is_plain_relative(evil), "{evil}");
        }
        assert!(crate::media::is_plain_relative("images/church logo.png"));
    }

    #[test]
    fn builtins_are_valid_and_seeded_once() {
        for b in BUILTINS {
            validate(&serde_json::from_str(b).unwrap()).unwrap();
        }
        let c = crate::db::open_memory().unwrap();
        seed(&c).unwrap();
        seed(&c).unwrap();
        let l = list(&c).unwrap();
        assert_eq!(l.len(), 4);
        assert!(l.iter().all(|t| t.is_default));
        assert_eq!(for_kind(&c, "lower_third").unwrap()["name"], "Lower third");
    }

    #[test]
    fn duplicate_edit_default_delete() {
        let c = crate::db::open_memory().unwrap();
        seed(&c).unwrap();
        let classic = list(&c).unwrap().into_iter().find(|t| t.kind == "song").unwrap().id;
        assert!(delete(&c, classic).is_err(), "cannot delete the only song theme");
        let copy = duplicate(&c, classic).unwrap();
        let mut t = get(&c, copy).unwrap();
        assert_eq!(t["name"], "Classic lyrics copy");
        t["name"] = "Blue".into();
        t["background"]["color"] = "#0b2a5b".into();
        save(&c, Some(copy), &t).unwrap();
        set_default(&c, "song", copy).unwrap();
        assert_eq!(for_kind(&c, "song").unwrap()["name"], "Blue");
        delete(&c, copy).unwrap();
        assert_eq!(for_kind(&c, "song").unwrap()["name"], "Classic lyrics", "default falls back");
    }

    #[test]
    fn export_import_carries_media_between_libraries() {
        let base = std::env::temp_dir().join(format!("wp-theme-pkg-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let (ma, mb) = (base.join("a"), base.join("b"));
        std::fs::create_dir_all(ma.join("videos")).unwrap();
        std::fs::write(ma.join("videos/loop.mp4"), b"VIDEO-A").unwrap();

        let a = crate::db::open_memory().unwrap();
        let mut t = for_kind(&a, "song").unwrap();
        t["name"] = "Sunrise".into();
        t["background"] = serde_json::json!({"kind":"video","video":"media:videos/loop.mp4","poster":null,"color":"#000","image":null,"fit":"cover","dim":0.3});
        let id = save(&a, None, &t).unwrap();
        let pkg = export(&a, &ma, id).unwrap();

        // library B already has a different file with the same name
        let b = crate::db::open_memory().unwrap();
        std::fs::create_dir_all(mb.join("videos")).unwrap();
        std::fs::write(mb.join("videos/loop.mp4"), b"OTHER").unwrap();
        let (bid, name) = import(&b, &mb, &pkg).unwrap();
        assert_eq!(name, "Sunrise");
        let got = get(&b, bid).unwrap();
        assert_eq!(got["background"]["video"], "media:videos/loop-2.mp4", "renamed, not overwritten");
        assert_eq!(std::fs::read(mb.join("videos/loop-2.mp4")).unwrap(), b"VIDEO-A");
        assert_eq!(std::fs::read(mb.join("videos/loop.mp4")).unwrap(), b"OTHER");
        let n: i64 = b.query_row("SELECT count(*) FROM media", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1, "the video is in B's media library");

        // importing again reuses the identical file and keeps names unique
        let (id2, name2) = import(&b, &mb, &pkg).unwrap();
        assert_eq!(name2, "Sunrise (imported)");
        assert_eq!(get(&b, id2).unwrap()["background"]["video"], "media:videos/loop-2.mp4", "identical file reused");
        let n: i64 = b.query_row("SELECT count(*) FROM media", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1, "no duplicate copy of the video");
        assert!(!mb.join("videos/loop-3.mp4").exists());
        assert!(import(&b, &mb, b"{\"format\":\"something-else\"}").is_err());
    }

    #[test]
    fn rejects_broken_themes() {
        let mut t: Value = serde_json::from_str(BUILTINS[0]).unwrap();
        t["layers"][1]["id"] = "lyrics".into();
        assert!(validate(&t).unwrap_err().to_string().contains("share the id"));
        let mut t: Value = serde_json::from_str(BUILTINS[0]).unwrap();
        t["kind"] = "poster".into();
        assert!(validate(&t).is_err());
        let mut t: Value = serde_json::from_str(BUILTINS[0]).unwrap();
        t["layers"][0].as_object_mut().unwrap().remove("w");
        assert!(validate(&t).unwrap_err().to_string().contains("missing its w"));
    }
}

#[cfg(test)]
mod screen_tests {
    use super::*;

    fn theme(c: &Connection, name: &str, kind: &str, colour: &str) -> i64 {
        let mut t = for_kind(c, kind).unwrap();
        t["name"] = Value::from(name);
        t["background"]["kind"] = Value::from("color");
        t["background"]["color"] = Value::from(colour);
        if let Some(o) = t.as_object_mut() {
            o.remove(SCRIPTURE);
        }
        save(c, None, &t).unwrap()
    }

    #[test]
    fn themes_are_paired_with_their_scripture_layout_once() {
        let c = crate::db::open_memory().unwrap();
        c.execute("DELETE FROM setting WHERE key = 'themes_paired'", []).unwrap();
        let stream = theme(&c, "Live stream", "song", "#111111");
        let stream_sc = theme(&c, "Live stream (scripture)", "scripture", "#222222");
        let alone = theme(&c, "Easter", "song", "#00ff00");
        let orphan = theme(&c, "Bible teaching", "scripture", "#0000ff");
        pair_scripture(&c).unwrap();
        assert_eq!(companion(&c, stream), Some(stream_sc), "paired by name");
        let made = companion(&c, alone).expect("a scripture layout is made");
        assert_eq!(get(&c, made).unwrap()["background"]["color"], "#00ff00", "with the theme's background");
        let own: i64 = c.query_row("SELECT id FROM theme WHERE kind = 'song' AND json_extract(json, '$.scripture_theme_id') = ?1", [orphan], |r| r.get(0)).unwrap();
        assert_eq!(get(&c, own).unwrap()["name"], "Bible teaching");
        // a screen with "Live stream" shows its scripture layout for readings
        assert_eq!(for_screen(&c, Some(stream), false, "scripture", None)["background"]["color"], "#222222");
        assert_eq!(for_screen(&c, Some(stream), false, "song", None)["background"]["color"], "#111111");
        // an item's own theme wins (the caller passes it only on the main screen)
        assert_eq!(for_screen(&c, Some(stream), false, "song", Some(alone))["background"]["color"], "#00ff00");
        // editing the songs layout keeps the link
        let mut t = get(&c, stream).unwrap();
        t.as_object_mut().unwrap().remove(SCRIPTURE);
        save(&c, Some(stream), &t).unwrap();
        assert_eq!(companion(&c, stream), Some(stream_sc));
        // a copy gets its own scripture layout; deleting a theme takes its layout with it
        let copy = duplicate(&c, stream).unwrap();
        assert!(companion(&c, copy).is_some() && companion(&c, copy) != Some(stream_sc));
        let gone = companion(&c, copy).unwrap();
        delete(&c, copy).unwrap();
        assert!(get(&c, gone).is_err());
        // once only
        let n: i64 = c.query_row("SELECT count(*) FROM theme", [], |r| r.get(0)).unwrap();
        pair_scripture(&c).unwrap();
        assert_eq!(c.query_row("SELECT count(*) FROM theme", [], |r| r.get::<_, i64>(0)).unwrap(), n);
    }
}

#[cfg(test)]
mod scripture_from_tests {
    use super::*;

    fn builtin_of(kind: &str) -> Value {
        BUILTINS.iter().filter_map(|s| serde_json::from_str::<Value>(s).ok()).find(|v| v["kind"] == kind).unwrap()
    }

    #[test]
    fn a_lower_third_reads_scripture_as_a_lower_third_not_a_full_screen() {
        let lt = builtin_of("lower_third");
        let sc = scripture_from(&lt, &builtin_of("scripture"));
        assert_eq!(sc["kind"], "scripture");
        let words = sc["layers"].as_array().unwrap().iter().find(|l| l["field"] == "lyrics").unwrap();
        assert!(words["y"].as_f64().unwrap() >= 70.0, "the verses stay in the band at the bottom");
        assert_eq!(sc["background"], lt["background"]);
    }

    #[test]
    fn old_full_screen_scripture_layouts_are_offered_once_and_only_those() {
        let c = crate::db::open_memory().unwrap();
        // a songs theme with the words low on the screen
        let song = |name: &str| {
            let mut t = builtin_of("lower_third");
            t["name"] = Value::from(name);
            t["kind"] = Value::from("song");
            t["background"] = serde_json::json!({ "kind": "color", "color": "#123456" });
            t
        };
        // as made before 21 December: the service's scripture theme with the theme's background
        let old_way = |name: &str| {
            let mut t = song(name);
            let mut sc = for_kind(&c, "scripture").unwrap();
            sc["name"] = t["name"].clone();
            sc["background"] = t["background"].clone();
            let sc = save(&c, None, &sc).unwrap();
            t[SCRIPTURE] = Value::from(sc);
            (save(&c, None, &t).unwrap(), sc)
        };
        let (easter, easter_sc) = old_way("Easter");
        let (harvest, harvest_sc) = old_way("Harvest");
        // changed by hand since: not ours to replace
        let (_, edited) = old_way("Edited");
        let mut e = get(&c, edited).unwrap();
        e["layers"][0]["x"] = Value::from(33.0);
        save(&c, Some(edited), &e).unwrap();
        // made the new way
        let new = save(&c, None, &song("New")).unwrap();
        ensure_companion(&c, new).unwrap();

        let names: Vec<String> = old_scripture_layouts(&c).unwrap().into_iter().map(|o| o.name).collect();
        assert_eq!(names, ["Easter", "Harvest"]);
        let before = get(&c, harvest_sc).unwrap();
        assert_eq!(rebuild_scripture_layouts(&c, &[easter]).unwrap(), 1);
        let words = |id| get(&c, id).unwrap()["layers"].as_array().unwrap().iter().find(|l| l["field"] == "lyrics").unwrap()["y"].as_f64().unwrap();
        assert!(words(easter_sc) >= 70.0, "readings sit where the songs do");
        assert_eq!(get(&c, harvest_sc).unwrap(), before, "not ticked: as it was");
        assert_eq!(companion(&c, harvest), Some(harvest_sc));
        assert!(old_scripture_layouts(&c).unwrap().is_empty(), "asked once");
    }

    #[test]
    fn a_new_library_has_no_old_scripture_layouts() {
        let c = crate::db::open_memory().unwrap();
        assert!(old_scripture_layouts(&c).unwrap().is_empty());
    }

    #[test]
    fn what_is_edited_on_the_scripture_side_is_what_is_shown() {
        let c = crate::db::open_memory().unwrap();
        let mark = |id: i64, colour: &str| {
            let mut t = get(&c, id).unwrap();
            t["background"] = serde_json::json!({ "kind": "color", "color": colour, "fit": "cover", "dim": 0 });
            save(&c, Some(id), &t).unwrap();
            follow_edit(&c, id).unwrap();
        };
        // the service's lower third: readings use its scripture side once it has one
        let low = default_id(&c, "lower_third").unwrap();
        assert_eq!(for_screen(&c, None, true, "scripture", None)["kind"], "lower_third");
        let side = layout_to_edit(&c, low).unwrap();
        mark(side, "#123456");
        assert_eq!(for_screen(&c, None, true, "scripture", None)["background"]["color"], "#123456");
        assert_ne!(for_screen(&c, None, true, "song", None)["background"]["color"], "#123456");
        // the service's songs theme without a layout of its own: the one in use becomes it
        let song = default_id(&c, "song").unwrap();
        let mut t = get(&c, song).unwrap();
        let shown = default_id(&c, "scripture").unwrap();
        t.as_object_mut().unwrap().remove(SCRIPTURE);
        c.execute("UPDATE theme SET json = ?2 WHERE id = ?1", params![song, t.to_string()]).unwrap();
        assert_eq!(layout_to_edit(&c, song).unwrap(), shown);
        assert_eq!(companion(&c, song), Some(shown));
        // readings left on another layout come back when the theme's own is edited
        let other = save(&c, None, &serde_json::from_str(BUILTINS.iter().find(|b| b.contains("\"scripture\"")).unwrap()).unwrap()).unwrap();
        set_default(&c, "scripture", other).unwrap();
        mark(shown, "#654321");
        assert_eq!(for_screen(&c, None, false, "scripture", None)["background"]["color"], "#654321");
    }

    #[test]
    fn a_drawn_background_travels_light_and_keeps_its_picture() {
        let c = crate::db::open_memory().unwrap();
        let mut t: Value = serde_json::from_str(BUILTINS[0]).unwrap();
        t["background"]["kind"] = "art".into();
        t["background"]["art"] = serde_json::json!({ "key": "glow", "colors": ["#000000", "#111111", "#222222", "#333333"], "pace": 1 });
        t["background"]["image"] = "data:image/jpeg;base64,AA".into();
        let id = save(&c, None, &t).unwrap();
        let sent = light(get(&c, id).unwrap());
        assert!(sent["background"]["image"].is_null());
        save(&c, Some(id), &sent).unwrap();
        assert_eq!(get(&c, id).unwrap()["background"]["image"], "data:image/jpeg;base64,AA");
        // another drawing does not keep the old picture; a chosen picture is never dropped
        t["background"]["art"]["key"] = "rays".into();
        save(&c, Some(id), &light(t.clone())).unwrap();
        assert!(get(&c, id).unwrap()["background"]["image"].is_null());
        t["background"]["kind"] = "image".into();
        assert!(light(t)["background"]["image"].is_string());
    }

    #[test]
    fn a_reference_line_is_added_beside_the_words_when_the_theme_has_none() {
        let song = builtin_of("song"); // words 7–67, second language 68–93
        let sc = scripture_from(&song, &builtin_of("scripture"));
        let ls = sc["layers"].as_array().unwrap();
        let r = ls.iter().find(|l| l["field"] == "reference").expect("a reference line");
        let y = r["y"].as_f64().unwrap();
        assert!(!(7.0..93.0).contains(&y), "it does not cover the words: y = {y}");
        assert_eq!(ls.iter().filter(|l| l["field"] == "reference").count(), 1);
        // a theme with its own reference keeps it as it is
        let again = scripture_from(&sc, &builtin_of("scripture"));
        assert_eq!(again["layers"].as_array().unwrap().len(), ls.len());
    }
}
