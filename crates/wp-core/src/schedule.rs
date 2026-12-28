//! Service orders: saved by date, reusable as templates, auto-saved on every change.

use crate::Result;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

/// One entry in a service order. Mirrors the control window's ProgramItem.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Item {
    /// `theme_id`: a look for this item only; None uses the theme in use.
    Song {
        song_id: i64,
        title: String,
        #[serde(default)]
        theme_id: Option<i64>,
        /// Lyrics changed for this service only ("Apply to this service"); None uses the library.
        #[serde(default)]
        lyrics: Option<Vec<crate::songs::Lyric>>,
        /// The languages shown for this item, in order; None: as the Live switch says.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        langs: Option<Vec<String>>,
    },
    Scripture {
        reference: String,
        versions: Vec<String>,
        #[serde(default)]
        theme_id: Option<i64>,
    },
    Media { media_id: i64, title: String },
    Announcement { presentation_id: i64, title: String },
    /// A divider ("Praise & Worship", "Sermon").
    Header { title: String },
    /// A web page shown over the main screen.
    Web { url: String, title: String },
}

fn theme_override(json: &Option<String>) -> Option<i64> {
    let v: serde_json::Value = serde_json::from_str(json.as_deref()?).ok()?;
    v.get("theme_id")?.as_i64()
}

fn lyrics_override(json: &Option<String>) -> Option<Vec<crate::songs::Lyric>> {
    let v: serde_json::Value = serde_json::from_str(json.as_deref()?).ok()?;
    serde_json::from_value(v.get("lyrics")?.clone()).ok()
}

fn langs_override(json: &Option<String>) -> Option<Vec<String>> {
    let v: serde_json::Value = serde_json::from_str(json.as_deref()?).ok()?;
    serde_json::from_value(v.get("langs")?.clone()).ok()
}

fn override_json(theme_id: Option<i64>) -> Option<String> {
    override_full(theme_id, &None, &None)
}

fn override_full(theme_id: Option<i64>, lyrics: &Option<Vec<crate::songs::Lyric>>, langs: &Option<Vec<String>>) -> Option<String> {
    if theme_id.is_none() && lyrics.is_none() && langs.is_none() {
        return None;
    }
    Some(serde_json::json!({ "theme_id": theme_id, "lyrics": lyrics, "langs": langs }).to_string())
}

fn title_override(json: &Option<String>) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(json.as_deref()?).ok()?;
    v.get("title")?.as_str().map(str::to_string)
}

/// A song kept with its words in the service only (from an EasyWorship schedule): its title
/// is kept beside the words, as there is no library song to take it from.
fn with_title(json: Option<String>, title: &str) -> Option<String> {
    let mut v: serde_json::Value = serde_json::from_str(json.as_deref()?).ok()?;
    v["title"] = serde_json::Value::String(title.to_string());
    Some(v.to_string())
}

/// The id given to a song that is in a service order only, not in the library.
pub const SERVICE_ONLY: i64 = 0;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Schedule {
    pub id: i64,
    pub name: String,
    pub service_date: Option<String>,
    pub template: bool,
    pub items: Vec<Item>,
    /// Each item's planned length in seconds, beside `items` (None: not planned).
    #[serde(default)]
    pub plan: Vec<Option<u32>>,
    /// How each item goes on by itself, beside `items` (None: by hand).
    #[serde(default)]
    pub autos: Vec<Option<Auto>>,
}

/// An item that goes on by itself: the next slide every so many seconds (None: a video, or a
/// deck with its own times), and what happens after its last one.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Auto {
    #[serde(default)]
    pub seconds: Option<u32>,
    /// stop | loop | next
    pub then: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Summary {
    pub id: i64,
    pub name: String,
    pub service_date: Option<String>,
    pub template: bool,
    pub items: i64,
}

pub fn list(conn: &Connection) -> Result<Vec<Summary>> {
    let mut st = conn.prepare(
        "SELECT s.id, s.name, s.service_date, s.template, (SELECT count(*) FROM schedule_item i WHERE i.schedule_id = s.id)
         FROM schedule s ORDER BY s.template DESC, coalesce(s.service_date, s.created_at) DESC, s.id DESC",
    )?;
    let v = st
        .query_map([], |r| Ok(Summary { id: r.get(0)?, name: r.get(1)?, service_date: r.get(2)?, template: r.get::<_, i64>(3)? != 0, items: r.get(4)? }))?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(v)
}

pub fn create(conn: &Connection, name: &str, service_date: Option<&str>, template: bool) -> Result<i64> {
    conn.execute("INSERT INTO schedule (name, service_date, template) VALUES (?1, ?2, ?3)", params![name, service_date, template])?;
    Ok(conn.last_insert_rowid())
}

/// A new dated service order filled from a template.
pub fn from_template(conn: &Connection, template_id: i64, name: &str, service_date: Option<&str>) -> Result<i64> {
    let t = load(conn, template_id)?;
    let id = create(conn, name, service_date, false)?;
    save_items_noted(conn, id, &t.items, &t.plan, &t.autos)?;
    Ok(id)
}

pub fn load(conn: &Connection, id: i64) -> Result<Schedule> {
    let (name, service_date, template): (String, Option<String>, i64) =
        conn.query_row("SELECT name, service_date, template FROM schedule WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    let mut st = conn.prepare("SELECT kind, ref_id, ref_text, override_json, notes FROM schedule_item WHERE schedule_id = ?1 ORDER BY idx")?;
    let mut items = Vec::new();
    let mut plan = Vec::new();
    let mut autos = Vec::new();
    for row in st.query_map([id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<i64>>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, Option<String>>(3)?, r.get::<_, Option<String>>(4)?)))? {
        let (kind, ref_id, ref_text, ov, notes) = row?;
        let before = items.len();
        // a look deleted since saving falls back to the theme in use
        let theme_id = theme_override(&ov).filter(|t| conn.query_row("SELECT 1 FROM theme WHERE id = ?1", [t], |_| Ok(())).is_ok());
        match kind.as_str() {
            "song" => {
                let song_id = ref_id.unwrap_or(SERVICE_ONLY);
                let lyrics = lyrics_override(&ov);
                // a song deleted from the library since saving is skipped, not an error;
                // a song with its own words (not in the library) is kept with them
                let title = conn.query_row("SELECT title FROM song WHERE id = ?1", [song_id], |r| r.get::<_, String>(0)).ok();
                let title = match (title, &lyrics) {
                    (Some(t), _) => Some(t),
                    (None, Some(l)) if !l.is_empty() => Some(title_override(&ov).unwrap_or_else(|| "Song".into())),
                    _ => None,
                };
                if let Some(title) = title {
                    items.push(Item::Song { song_id, title, theme_id, lyrics, langs: langs_override(&ov) });
                }
            }
            "scripture" => {
                let text = ref_text.unwrap_or_default();
                let (reference, versions) = text.split_once('|').unwrap_or((&text, ""));
                items.push(Item::Scripture {
                    reference: reference.to_string(),
                    versions: versions.split(',').filter(|v| !v.is_empty()).map(str::to_string).collect(),
                    theme_id,
                });
            }
            "presentation" => {
                let Some(pid) = ref_id else { continue };
                if let Ok(title) = conn.query_row("SELECT title FROM presentation WHERE id = ?1", [pid], |r| r.get::<_, String>(0)) {
                    items.push(Item::Announcement { presentation_id: pid, title });
                }
            }
            "media" => {
                let Some(media_id) = ref_id else { continue };
                // a picture or video deleted from the library since saving is skipped
                if let Ok(title) = conn.query_row("SELECT title FROM media WHERE id = ?1", [media_id], |r| r.get::<_, String>(0)) {
                    items.push(Item::Media { media_id, title });
                }
            }
            "header" => items.push(Item::Header { title: ref_text.unwrap_or_default() }),
            "web" => {
                // [address, name], so either may hold any character
                let (url, title): (String, String) = serde_json::from_str(ref_text.as_deref().unwrap_or("")).unwrap_or_default();
                if !url.is_empty() {
                    items.push(Item::Web { url, title });
                }
            }
            _ => {}
        }
        // the planned length goes with its item (none for one skipped above)
        if items.len() > before {
            plan.push(planned_secs(&notes));
            autos.push(notes.as_deref().and_then(|n| serde_json::from_str::<serde_json::Value>(n).ok()).and_then(|v| serde_json::from_value(v.get("auto")?.clone()).ok()));
        }
    }
    Ok(Schedule { id, name, service_date, template: template != 0, items, plan, autos })
}

/// An item's planned length, kept in its notes as {"secs": 300}.
fn planned_secs(notes: &Option<String>) -> Option<u32> {
    let v: serde_json::Value = serde_json::from_str(notes.as_deref()?).ok()?;
    v.get("secs")?.as_u64().map(|s| s.min(24 * 3600) as u32)
}

/// Replaces a schedule's items in one transaction (called on every edit).
pub fn save_items(conn: &Connection, id: i64, items: &[Item]) -> Result<()> {
    save_items_planned(conn, id, items, &[])
}

/// As `save_items`, with each item's planned length (seconds, by position; missing: none).
pub fn save_items_planned(conn: &Connection, id: i64, items: &[Item], plan: &[Option<u32>]) -> Result<()> {
    save_items_noted(conn, id, items, plan, &[])
}

/// As `save_items_planned`, with how each item goes on by itself.
pub fn save_items_noted(conn: &Connection, id: i64, items: &[Item], plan: &[Option<u32>], autos: &[Option<Auto>]) -> Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute("DELETE FROM schedule_item WHERE schedule_id = ?1", [id])?;
    {
        let mut st = tx.prepare("INSERT INTO schedule_item (schedule_id, idx, kind, ref_id, ref_text, override_json) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")?;
        let mut note = tx.prepare("UPDATE schedule_item SET notes = ?3 WHERE schedule_id = ?1 AND idx = ?2")?;
        for (i, it) in items.iter().enumerate() {
            match it {
                Item::Song { song_id, title, theme_id, lyrics, langs } => {
                    let ov = override_full(*theme_id, lyrics, langs);
                    let in_library = tx.query_row("SELECT 1 FROM song WHERE id = ?1", [song_id], |_| Ok(())).is_ok();
                    let ov = if in_library { ov } else { with_title(ov, title) };
                    st.execute(params![id, i as i64, "song", if in_library { Some(*song_id) } else { None }, Option::<String>::None, ov])?
                }
                Item::Scripture { reference, versions, theme_id } => st.execute(params![
                    id,
                    i as i64,
                    "scripture",
                    Option::<i64>::None,
                    format!("{reference}|{}", versions.join(",")),
                    override_json(*theme_id)
                ])?,
                Item::Media { media_id, .. } => st.execute(params![id, i as i64, "media", media_id, Option::<String>::None, Option::<String>::None])?,
                Item::Announcement { presentation_id, .. } => st.execute(params![id, i as i64, "presentation", presentation_id, Option::<String>::None, Option::<String>::None])?,
                Item::Header { title } => st.execute(params![id, i as i64, "header", Option::<i64>::None, title, Option::<String>::None])?,
                Item::Web { url, title } => st.execute(params![id, i as i64, "web", Option::<i64>::None, serde_json::to_string(&(url, title))?, Option::<String>::None])?,
            };
            let mut n = serde_json::Map::new();
            if let Some(Some(secs)) = plan.get(i) {
                n.insert("secs".into(), (*secs).into());
            }
            if let Some(Some(a)) = autos.get(i) {
                n.insert("auto".into(), serde_json::to_value(a)?);
            }
            if !n.is_empty() {
                note.execute(params![id, i as i64, serde_json::Value::Object(n).to_string()])?;
            }
        }
    }
    tx.commit()?;
    Ok(())
}

pub fn rename(conn: &Connection, id: i64, name: &str, service_date: Option<&str>, template: bool) -> Result<()> {
    conn.execute("UPDATE schedule SET name = ?2, service_date = ?3, template = ?4 WHERE id = ?1", params![id, name, service_date, template])?;
    Ok(())
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM schedule WHERE id = ?1", [id])?;
    Ok(())
}

/// Removes empty "Untitled service" orders left by an earlier version that created
/// one each time the app opened. Named or non-empty orders are never touched.
pub fn prune_empty_untitled(conn: &Connection) -> Result<usize> {
    Ok(conn.execute(
        "DELETE FROM schedule
         WHERE template = 0
           AND (name = 'Untitled service' OR name GLOB 'Service [A-Z][a-z][a-z], *')
           AND NOT EXISTS (SELECT 1 FROM schedule_item i WHERE i.schedule_id = schedule.id)",
        [],
    )?)
}

/// Records that songs in a schedule were used (feeds CCLI usage reports).
pub fn log_usage(conn: &Connection, schedule_id: Option<i64>, song_id: i64) -> Result<()> {
    conn.execute("INSERT INTO usage_log (song_id, schedule_id) VALUES (?1, ?2)", params![song_id, schedule_id])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prunes_only_empty_auto_named_orders() {
        let c = crate::db::open_memory().unwrap();
        c.execute("INSERT INTO song (id, title) VALUES (1, 'MHB 1')", []).unwrap();
        let empty1 = create(&c, "Untitled service", Some("2026-11-01"), false).unwrap();
        let _empty2 = create(&c, "Service Sun, Nov 1", Some("2026-11-01"), false).unwrap();
        let kept_items = create(&c, "Untitled service", Some("2026-11-01"), false).unwrap();
        save_items(&c, kept_items, &[Item::Song { song_id: 1, title: "MHB 1".into(), theme_id: None, lyrics: None, langs: None }]).unwrap();
        let _kept_named = create(&c, "Service of lessons and carols", None, false).unwrap();
        let _kept_template = create(&c, "Untitled service", None, true).unwrap();
        assert_eq!(prune_empty_untitled(&c).unwrap(), 2);
        assert!(load(&c, empty1).is_err());
        assert_eq!(list(&c).unwrap().len(), 3);
    }

    #[test]
    fn save_load_template_and_missing_song() {
        let c = crate::db::open_memory().unwrap();
        c.execute("INSERT INTO song (id, title) VALUES (7, 'MHB 1'), (8, 'MHB 50')", []).unwrap();
        c.execute("INSERT INTO media (id, kind, path, title) VALUES (3, 'video', 'videos/a.mp4', 'Countdown')", []).unwrap();
        let theme: i64 = c.query_row("SELECT id FROM theme WHERE kind = 'song'", [], |r| r.get(0)).unwrap();
        let t = create(&c, "Sunday first service", None, true).unwrap();
        c.execute("INSERT INTO presentation (id, title, kind) VALUES (5, 'Offering', 'builtin')", []).unwrap();
        let items = vec![
            Item::Media { media_id: 3, title: "Countdown".into() },
            Item::Announcement { presentation_id: 5, title: "Offering".into() },
            Item::Song { song_id: 7, title: "MHB 1".into(), theme_id: Some(theme), lyrics: Some(vec![crate::songs::Lyric { lang: "en".into(), body: "[V1]\nJust for today".into() }]), langs: Some(vec!["en".into()]) },
            Item::Scripture { reference: "Jn 3:16-18".into(), versions: vec!["NKJV".into(), "TK".into()], theme_id: None },
            Item::Song { song_id: 8, title: "MHB 50".into(), theme_id: None, lyrics: None, langs: None },
        ];
        save_items(&c, t, &items).unwrap();
        assert_eq!(load(&c, t).unwrap().items, items);

        // an item that goes on by itself keeps that, also in a service made from this one
        let auto = Auto { seconds: Some(12), then: "next".into() };
        save_items_noted(&c, t, &items, &[Some(60)], &[Some(auto.clone())]).unwrap();
        let again = load(&c, from_template(&c, t, "Again", None).unwrap()).unwrap();
        delete(&c, again.id).unwrap();
        assert_eq!((again.plan[0], again.autos[0].clone(), again.autos[1].clone()), (Some(60), Some(auto), None));
        // planned lengths go with their items, into a service made from the template
        save_items_planned(&c, t, &items, &[Some(60), None, Some(300), Some(120)]).unwrap();
        assert_eq!(load(&c, t).unwrap().plan, vec![Some(60), None, Some(300), Some(120), None]);
        let s = from_template(&c, t, "Sunday 8 Nov", Some("2026-11-08")).unwrap();
        assert_eq!(load(&c, s).unwrap().items.len(), 5);
        assert_eq!(load(&c, s).unwrap().plan, vec![Some(60), None, Some(300), Some(120), None]);
        let l = list(&c).unwrap();
        assert!(l[0].template && l[1].service_date.as_deref() == Some("2026-11-08"));

        c.execute("DELETE FROM song WHERE id = 8", []).unwrap();
        assert_eq!(load(&c, s).unwrap().items.len(), 4, "deleted song skipped");
        c.execute("DELETE FROM song WHERE id = 7", []).unwrap();
        // the plan stays beside the items that are left (the song with its own words stays)
        let left = load(&c, s).unwrap();
        assert_eq!(left.plan.len(), left.items.len());
        c.execute("INSERT INTO song (id, title) VALUES (7, 'MHB 1'), (8, 'MHB 50')", []).unwrap();
        // per-item look survives saving; a deleted look falls back to the default
        assert!(matches!(load(&c, s).unwrap().items[2], Item::Song { theme_id: Some(t), .. } if t == theme));
        let copy = crate::themes::duplicate(&c, theme).unwrap();
        save_items(&c, s, &[Item::Song { song_id: 7, title: "MHB 1".into(), theme_id: Some(copy), lyrics: None, langs: None }]).unwrap();
        crate::themes::delete(&c, copy).unwrap();
        assert!(matches!(load(&c, s).unwrap().items[0], Item::Song { theme_id: None, .. }));
        delete(&c, s).unwrap();
        assert_eq!(list(&c).unwrap().len(), 1);
    }
}

#[cfg(test)]
mod kinds_tests {
    use super::*;

    #[test]
    fn headings_web_pages_and_service_only_songs_are_kept() {
        let c = crate::db::open_memory().unwrap();
        let id = create(&c, "Sunday", None, false).unwrap();
        let words = Some(vec![crate::songs::Lyric { lang: "en".into(), body: "[V1]\nFrom the schedule".into() }]);
        let items = vec![
            Item::Header { title: "Praise & Worship".into() },
            Item::Song { song_id: SERVICE_ONLY, title: "Not in the library".into(), theme_id: None, lyrics: words.clone(), langs: None },
            Item::Web { url: "https://example.org/a|b".into(), title: "Notices".into() },
            Item::Song { song_id: 999, title: "Deleted".into(), theme_id: None, lyrics: None, langs: None },
        ];
        save_items(&c, id, &items).unwrap();
        let back = load(&c, id).unwrap().items;
        assert_eq!(back.len(), 3, "the deleted library song is skipped: {back:?}");
        assert_eq!(back[0], items[0]);
        assert_eq!(back[1], items[1]);
        assert_eq!(back[2], items[2]);
        // nothing was added to the library
        assert_eq!(c.query_row("SELECT count(*) FROM song", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
    }

    #[test]
    fn the_app_s_item_kinds_all_read() {
        let v: Vec<Item> = serde_json::from_str(r#"[{"kind":"header","title":"Sermon"},{"kind":"web","url":"u","title":"t"}]"#).unwrap();
        assert_eq!(v.len(), 2);
    }
}
