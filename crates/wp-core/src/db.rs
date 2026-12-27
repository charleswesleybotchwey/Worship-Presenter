//! Opening the library database, running migrations and taking safe backups.

use crate::Result;
use rusqlite::{Connection, OpenFlags};
use std::path::Path;

const MIGRATIONS: &[(&str, &str)] = &[
    ("0001_init", include_str!("../migrations/0001_init.sql")),
    ("0002_announcements", include_str!("../migrations/0002_announcements.sql")),
    ("0003_my_collections", include_str!("../migrations/0003_my_collections.sql")),
    ("0004_service_intervals", include_str!("../migrations/0004_service_intervals.sql")),
    ("0005_chords", include_str!("../migrations/0005_chords.sql")),
    ("0006_media_options", include_str!("../migrations/0006_media_options.sql")),
    ("0007_theme_rules", include_str!("../migrations/0007_theme_rules.sql")),
    ("0008_item_collections", include_str!("../migrations/0008_item_collections.sql")),
    ("0009_smart_collections", include_str!("../migrations/0009_smart_collections.sql")),
    ("0010_screens", include_str!("../migrations/0010_screens.sql")),
    ("0011_props", include_str!("../migrations/0011_props.sql")),
    ("0012_macros", include_str!("../migrations/0012_macros.sql")),
    ("0013_timelines", include_str!("../migrations/0013_timelines.sql")),
    ("0014_lectionary", include_str!("../migrations/0014_lectionary.sql")),
    ("0015_tunes", include_str!("../migrations/0015_tunes.sql")),
    ("0016_media_cues", include_str!("../migrations/0016_media_cues.sql")),
    ("0017_schedule_kinds", include_str!("../migrations/0017_schedule_kinds.sql")),
    ("0018_squeeze", include_str!("../migrations/0018_squeeze.sql")),
    ("0019_title", include_str!("../migrations/0019_title.sql")),
];

/// Opens (or creates) a profile's library database with WAL and foreign keys on,
/// backing the file up before any pending migration runs.
pub fn open(path: &Path) -> Result<Connection> {
    let fresh = !path.exists();
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
    )?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    let pending = pending_migrations(&conn)?;
    if !fresh && !pending.is_empty() {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        backup(&conn, &path.with_extension(format!("pre-migrate-{stamp}.db")))?;
    }
    migrate(&conn, &pending)?;
    upgrade_search_index(&conn)?;
    plain_single_parts(&conn)?;
    crate::themes::seed(&conn)?;
    crate::themes::pair_scripture(&conn)?;
    crate::cues::seed(&conn)?;
    Ok(conn)
}

/// Version 2 of the song search index stores folded text (ɛ→e, ɔ→o) so plain
/// keyboards find Akan words. Libraries imported before that are rebuilt once.
fn upgrade_search_index(conn: &Connection) -> Result<()> {
    let v: Option<String> = conn.query_row("SELECT value FROM setting WHERE key = 'search_index'", [], |r| r.get(0)).ok();
    if v.as_deref() == Some("2") {
        return Ok(());
    }
    let tx = conn.unchecked_transaction()?;
    let ids: Vec<i64> = tx.prepare("SELECT id FROM song")?.query_map([], |r| r.get(0))?.collect::<std::result::Result<_, _>>()?;
    for id in ids {
        crate::songs::reindex(&tx, id)?;
    }
    tx.execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('search_index', '2')", [])?;
    tx.commit()?;
    Ok(())
}

/// Once: a song whose words are one part only, called "Verse 1" (how canticles, prayers
/// and choruses without labels were imported), has it as a plain part, which the screens
/// and lists do not call a verse. Songs with more parts are left as they are.
fn plain_single_parts(conn: &Connection) -> Result<()> {
    let done: Option<String> = conn.query_row("SELECT value FROM setting WHERE key = 'plain_parts'", [], |r| r.get(0)).ok();
    if done.is_some() {
        return Ok(());
    }
    let tx = conn.unchecked_transaction()?;
    let ids: Vec<i64> = tx
        .prepare("SELECT song_id FROM song_section WHERE label <> 'TITLE' GROUP BY song_id HAVING count(*) = 1 AND min(label) = 'V1'")?
        .query_map([], |r| r.get(0))?
        .collect::<std::result::Result<_, _>>()?;
    for id in &ids {
        tx.execute("UPDATE song_section SET label = 'P1' WHERE song_id = ?1 AND label = 'V1'", [id])?;
        tx.execute("UPDATE song_lyric SET body = replace(body, '[V1]', '[P1]') WHERE song_id = ?1", [id])?;
        tx.execute("UPDATE song SET default_sequence = 'P1' WHERE id = ?1 AND trim(default_sequence) = 'V1'", [id])?;
    }
    tx.execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('plain_parts', ?1)", [ids.len().to_string()])?;
    tx.commit()?;
    Ok(())
}

/// In-memory database with the full schema, for tests and dry-run imports.
pub fn open_memory() -> Result<Connection> {
    let conn = Connection::open_in_memory()?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    let pending = pending_migrations(&conn)?;
    migrate(&conn, &pending)?;
    upgrade_search_index(&conn)?;
    plain_single_parts(&conn)?;
    crate::themes::seed(&conn)?;
    crate::cues::seed(&conn)?;
    Ok(conn)
}

fn pending_migrations(conn: &Connection) -> Result<Vec<&'static (&'static str, &'static str)>> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migration (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))",
    )?;
    let mut out = Vec::new();
    for m in MIGRATIONS {
        let done: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migration WHERE name = ?1)",
            [m.0],
            |r| r.get(0),
        )?;
        if !done {
            out.push(m);
        }
    }
    Ok(out)
}

fn migrate(conn: &Connection, pending: &[&(&str, &str)]) -> Result<()> {
    for (name, sql) in pending {
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(sql)?;
        tx.execute("INSERT INTO schema_migration (name) VALUES (?1)", [name])?;
        tx.commit()?;
    }
    Ok(())
}

/// Copies the live database with SQLite's online backup API (never a file copy),
/// so a backup taken mid-service is consistent.
pub fn backup(conn: &Connection, dest: &Path) -> Result<()> {
    let mut out = Connection::open(dest)?;
    let b = rusqlite::backup::Backup::new(conn, &mut out)?;
    b.run_to_completion(256, std::time::Duration::from_millis(5), None)?;
    Ok(())
}

/// Integrity check run on start. A damaged file is reported, never silently replaced.
pub fn integrity_ok(conn: &Connection) -> Result<bool> {
    let r: String = conn.query_row("PRAGMA quick_check", [], |r| r.get(0))?;
    Ok(r == "ok")
}

#[cfg(test)]
mod plain_parts_tests {
    use super::*;

    #[test]
    fn a_lone_verse_1_becomes_a_plain_part_once() {
        let c = open_memory().unwrap();
        c.execute("DELETE FROM setting WHERE key = 'plain_parts'", []).unwrap();
        // a canticle as it was imported (one part called V1, after a title card), and a hymn
        c.execute("INSERT INTO song (id, title, default_sequence) VALUES (1, 'Venite', 'V1'), (2, 'Hymn', 'V1 C')", []).unwrap();
        c.execute("INSERT INTO song_section (song_id, label, idx) VALUES (1, 'TITLE', 0), (1, 'V1', 1), (2, 'V1', 0), (2, 'C', 1)", []).unwrap();
        c.execute("INSERT INTO song_lyric (song_id, lang, body) VALUES (1, 'en', '[V1]\nO come'), (2, 'en', '[V1]\nA\n\n[C]\nB')", []).unwrap();
        plain_single_parts(&c).unwrap();
        let labels = |id: i64| -> Vec<String> { c.prepare("SELECT label FROM song_section WHERE song_id = ?1 ORDER BY idx").unwrap().query_map([id], |r| r.get(0)).unwrap().map(|x| x.unwrap()).collect() };
        assert_eq!(labels(1), vec!["TITLE", "P1"]);
        assert_eq!(labels(2), vec!["V1", "C"], "a song with more parts is left alone");
        let (body, seq): (String, String) = c.query_row("SELECT l.body, s.default_sequence FROM song_lyric l JOIN song s ON s.id = l.song_id WHERE s.id = 1", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((body.as_str(), seq.as_str()), ("[P1]\nO come", "P1"));
        // once only: a song the church later labels Verse 1 on purpose stays
        c.execute("UPDATE song_section SET label = 'V1' WHERE song_id = 1 AND label = 'P1'", []).unwrap();
        plain_single_parts(&c).unwrap();
        assert_eq!(labels(1), vec!["TITLE", "V1"]);
    }
}
