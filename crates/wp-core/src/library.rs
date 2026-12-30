//! Read queries used by the control window: song search, song sections, versions,
//! and scripture lookup by typed reference.

use crate::reference::{self, Alias, Reference};
use crate::splitter::{Section, Segment};
use crate::text::fold;
use crate::Result;
use rusqlite::{params, Connection};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct SongHit {
    pub id: i64,
    pub title: String,
    pub author: Option<String>,
    pub numbers: Vec<String>,
    pub first_line: Option<String>,
}

/// Searches by hymn number ("MHB 50", "mhb50", "50"), title, author or any lyric line, in
/// any language, words in any order, forgiving slips ("thousnad"). The best first: the
/// title itself, a title or first line that begins with what was typed, the words as a
/// phrase in a title or the lyrics, then every word anywhere (titles counting most), then
/// songs with only some of the words.
pub fn search_songs(conn: &Connection, query: &str, limit: usize) -> Result<Vec<SongHit>> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(vec![]);
    }
    // a hymn number answers the question
    let ids = number_hits(conn, q)?;
    if !ids.is_empty() {
        return hits(conn, ids.into_iter().take(limit).collect());
    }
    let fq = fold(q);
    let words: Vec<&str> = fq.split_whitespace().collect();
    if words.is_empty() {
        return Ok(vec![]);
    }
    let groups: Vec<Vec<String>> = words.iter().map(|w| crate::search::words_for(conn, "song_fts", w)).collect::<Result<_>>()?;
    let exact = groups.iter().zip(&words).all(|(g, w)| g.len() == 1 && g[0] == *w);
    // every word (titles count most, then numbers, author, lyrics)
    let ranked = |m: &str, n: usize| -> Result<Vec<i64>> {
        let mut st = conn.prepare("SELECT rowid FROM song_fts WHERE song_fts MATCH ?1 ORDER BY bm25(song_fts, 10.0, 4.0, 1.0, 6.0) LIMIT ?2")?;
        let v = st.query_map(params![m, n as i64], |r| r.get::<_, i64>(0))?.filter_map(|r| r.ok()).collect();
        Ok(v)
    };
    let all: Vec<i64> = match crate::search::all_words(&groups) {
        Some(m) => ranked(&m, limit.max(400))?,
        None => vec![],
    };
    // as a phrase in the lyrics (typed as it is sung)
    let sung: std::collections::HashSet<i64> = if exact && words.len() > 1 {
        ranked(&format!("{{lyrics}} : \"{}\"*", fq.replace('"', "")), limit.max(400))?.into_iter().collect()
    } else {
        Default::default()
    };
    let mut scored: Vec<(u8, usize, i64)> = vec![];
    for (i, id) in all.iter().enumerate() {
        // the finer ordering (title, first line, phrase) for the best-scored songs; the rest
        // keep the text search's order (titles weigh most there already, so nothing that
        // begins with the words is this far down)
        if i >= 120 {
            scored.push((5, i, *id));
            continue;
        }
        let title: String = conn.prepare_cached("SELECT title FROM song WHERE id = ?1").and_then(|mut st| st.query_row([id], |r| r.get(0))).unwrap_or_default();
        let ft = fold(&title);
        let tier = if ft == fq {
            0
        } else if ft.starts_with(&fq) {
            1
        } else if first_lines(conn, *id).iter().any(|l| l.starts_with(&fq)) {
            2
        } else if crate::search::has_phrase(&ft, &fq) {
            3
        } else if sung.contains(id) {
            4
        } else {
            5
        };
        scored.push((tier, i, *id));
    }
    scored.sort();
    let mut ids: Vec<i64> = scored.into_iter().map(|(_, _, id)| id).collect();
    // too little found: the songs with some of the words, most of them first
    if ids.len() < 5 && groups.len() > 1 {
        if let Some(m) = crate::search::any_word(&groups) {
            for id in ranked(&m, limit.max(100))? {
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
        }
    }
    ids.truncate(limit);
    hits(conn, ids)
}

/// The first line of a song in each of its languages, folded.
fn first_lines(conn: &Connection, id: i64) -> Vec<String> {
    let Ok(mut st) = conn.prepare_cached(
        "SELECT g.text FROM song_segment g JOIN song_section s ON s.id = g.section_id
         WHERE s.song_id = ?1 AND s.idx = (SELECT min(idx) FROM song_section WHERE song_id = ?1 AND label <> 'TITLE')
         AND g.align_key = (SELECT min(g2.align_key) FROM song_segment g2 WHERE g2.section_id = g.section_id AND g2.lang = g.lang)",
    ) else {
        return vec![];
    };
    st.query_map([id], |r| r.get::<_, String>(0)).map(|r| r.filter_map(|x| x.ok()).map(|t| fold(&t)).collect()).unwrap_or_default()
}

/// Hymn numbers typed any way: "MHB 50", "mhb50", "ncan 12a", or "50" alone (that number in
/// every hymnbook, the main one first).
fn number_hits(conn: &Connection, q: &str) -> Result<Vec<i64>> {
    let mut ids: Vec<i64> = Vec::new();
    let mut parts = q.split_whitespace();
    if let (Some(code), Some(num), None) = (parts.next(), parts.next(), parts.next()) {
        if num.chars().next().is_some_and(|c| c.is_ascii_digit()) && num.chars().all(|c| c.is_ascii_alphanumeric()) {
            let mut st = conn.prepare(
                "SELECT n.song_id FROM song_number n JOIN hymnal h ON h.id = n.hymnal_id WHERE upper(h.code) = upper(?1) AND upper(n.number) = upper(?2) ORDER BY n.song_id",
            )?;
            ids.extend(st.query_map(params![code, num], |r| r.get::<_, i64>(0))?.filter_map(|r| r.ok()));
        }
    }
    if ids.is_empty() && !q.contains(' ') {
        let split = q.find(|c: char| c.is_ascii_digit()).unwrap_or(q.len());
        let (code, num) = (&q[..split], &q[split..]);
        if !num.is_empty() && num.chars().all(|c| c.is_ascii_alphanumeric()) {
            if code.is_empty() {
                // a bare number: the main hymnbook's first, then the others'
                let main: String = conn.query_row("SELECT value FROM setting WHERE key = 'quick_hymnal'", [], |r| r.get(0)).unwrap_or_default();
                let mut st = conn.prepare(
                    "SELECT n.song_id FROM song_number n JOIN hymnal h ON h.id = n.hymnal_id WHERE upper(n.number) = upper(?1)
                     ORDER BY (h.code = ?2) DESC, (SELECT count(*) FROM song_number x WHERE x.hymnal_id = h.id) DESC, h.code, n.song_id",
                )?;
                for id in st.query_map(params![num, main], |r| r.get::<_, i64>(0))?.filter_map(|r| r.ok()) {
                    if !ids.contains(&id) {
                        ids.push(id);
                    }
                }
            } else {
                ids.extend(quick_song(conn, q)?.into_iter().map(|h| h.id));
            }
        }
    }
    Ok(ids)
}

/// The quick box's hymn numbers: "555" (the main hymnbook), "MHB 555", "mhb555",
/// "ncan 12". Returns nothing for anything else (so "John 3" stays scripture). Where a
/// number has an English and a bilingual song, the one with more languages comes first.
pub fn quick_song(conn: &Connection, typed: &str) -> Result<Vec<SongHit>> {
    let t = typed.trim();
    let split = t.find(|c: char| c.is_ascii_digit()).unwrap_or(t.len());
    let (code, num) = (t[..split].trim(), t[split..].trim());
    if num.is_empty() || !num.chars().next().unwrap().is_ascii_digit() || !num.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Ok(vec![]);
    }
    let code: String = if code.is_empty() {
        // the chosen main hymnbook, else the one with the most songs
        let chosen: Option<String> = conn.query_row("SELECT value FROM setting WHERE key = 'quick_hymnal'", [], |r| r.get(0)).ok();
        match chosen.filter(|c| !c.is_empty()) {
            Some(c) => c,
            None => match conn
                .query_row("SELECT h.code FROM hymnal h JOIN song_number n ON n.hymnal_id = h.id GROUP BY h.id ORDER BY count(*) DESC LIMIT 1", [], |r| r.get(0))
                .ok()
            {
                Some(c) => c,
                None => return Ok(vec![]),
            },
        }
    } else {
        let known: Option<String> = conn.query_row("SELECT code FROM hymnal WHERE upper(code) = upper(?1)", [code], |r| r.get(0)).ok();
        match known {
            Some(c) => c,
            None => return Ok(vec![]), // not a hymnbook: a Bible book perhaps
        }
    };
    let mut st = conn.prepare(
        "SELECT n.song_id FROM song_number n JOIN hymnal h ON h.id = n.hymnal_id
         WHERE h.code = ?1 AND upper(n.number) = upper(?2)
         ORDER BY (SELECT count(DISTINCT lang) FROM song_lyric l WHERE l.song_id = n.song_id) DESC, n.song_id",
    )?;
    let ids: Vec<i64> = st.query_map(params![code, num], |r| r.get(0))?.filter_map(|r| r.ok()).collect();
    hits(conn, ids)
}

fn hits(conn: &Connection, ids: Vec<i64>) -> Result<Vec<SongHit>> {
    let mut out = Vec::new();
    for id in ids {
        let (title, author): (String, Option<String>) = conn.query_row("SELECT title, author FROM song WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let mut st = conn.prepare("SELECT h.code || ' ' || n.number FROM song_number n JOIN hymnal h ON h.id = n.hymnal_id WHERE n.song_id = ?1")?;
        let numbers = st.query_map([id], |r| r.get::<_, String>(0))?.filter_map(|r| r.ok()).collect();
        let first_line = conn
            .query_row(
                "SELECT g.text FROM song_segment g JOIN song_section s ON s.id = g.section_id WHERE s.song_id = ?1 AND s.label <> 'TITLE' ORDER BY s.idx, g.align_key, g.idx LIMIT 1",
                [id],
                |r| r.get(0),
            )
            .ok();
        out.push(SongHit { id, title, author, numbers, first_line });
    }
    Ok(out)
}

pub fn song_sections(conn: &Connection, song_id: i64) -> Result<Vec<Section>> {
    let mut st = conn.prepare("SELECT id, label FROM song_section WHERE song_id = ?1 ORDER BY idx")?;
    let secs: Vec<(i64, String)> = st.query_map([song_id], |r| Ok((r.get(0)?, r.get(1)?)))?.filter_map(|r| r.ok()).collect();
    let mut seg = conn.prepare("SELECT lang, text, align_key, chords FROM song_segment WHERE section_id = ?1 ORDER BY align_key, lang, idx")?;
    let mut out = Vec::new();
    for (id, label) in secs {
        let segments = seg
            .query_map([id], |r| Ok(Segment { lang: r.get(0)?, text: r.get(1)?, align_key: r.get(2)?, chords: r.get(3)? }))?
            .filter_map(|r| r.ok())
            .collect();
        out.push(Section { id, label, segments });
    }
    Ok(out)
}

/// Languages present in a song, primary first.
pub fn song_langs(conn: &Connection, song_id: i64) -> Result<Vec<String>> {
    let mut st = conn.prepare("SELECT lang FROM song_lyric WHERE song_id = ?1 ORDER BY id")?;
    let v = st.query_map([song_id], |r| r.get(0))?.filter_map(|r| r.ok()).collect();
    Ok(v)
}

#[derive(Debug, Clone, Serialize)]
pub struct Version {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub lang: Option<String>,
}

pub fn versions(conn: &Connection) -> Result<Vec<Version>> {
    let mut st = conn.prepare("SELECT id, code, name, lang FROM bible_version ORDER BY id")?;
    let v = st.query_map([], |r| Ok(Version { id: r.get(0)?, code: r.get(1)?, name: r.get(2)?, lang: r.get(3)? }))?.filter_map(|r| r.ok()).collect();
    Ok(v)
}

/// Canonical English aliases plus every name and abbreviation of every imported version.
pub fn aliases(conn: &Connection) -> Result<Vec<Alias>> {
    let mut a = reference::english_aliases();
    let mut st = conn.prepare("SELECT book_no, aliases FROM bible_book")?;
    for r in st.query_map([], |r| Ok((r.get::<_, u16>(0)?, r.get::<_, String>(1)?)))?.filter_map(|r| r.ok()) {
        for name in r.1.split('|') {
            let f = fold(name);
            if !f.is_empty() && !a.iter().any(|x| x.folded == f) {
                a.push(Alias { folded: f, book_no: r.0 });
            }
        }
    }
    Ok(a)
}

/// A book as it may be typed: its English name and short forms, and its names in the
/// imported Bibles (Yohane, Gyenesis).
#[derive(Debug, Clone, Serialize)]
pub struct BookName {
    pub no: u16,
    pub name: String,
    pub short: Vec<String>,
    pub also: Vec<String>,
    pub chapters: Option<u16>,
}

/// Every book, for completing what is being typed.
pub fn book_names(conn: &Connection) -> Result<Vec<BookName>> {
    let mut books: Vec<BookName> = reference::BOOKS
        .iter()
        .map(|b| BookName {
            no: b.no,
            name: b.english[0].into(),
            short: b.english[1..].iter().map(|s| s.to_string()).collect(),
            also: vec![],
            chapters: reference::CHAPTERS.get(b.no as usize - 1).copied(),
        })
        .collect();
    let mut st = conn.prepare("SELECT book_no, aliases FROM bible_book")?;
    for (no, names) in st.query_map([], |r| Ok((r.get::<_, u16>(0)?, r.get::<_, String>(1)?)))?.filter_map(|r| r.ok()) {
        let Some(b) = books.iter_mut().find(|b| b.no == no) else { continue };
        for name in names.split('|').map(str::trim) {
            let f = fold(name);
            let known = |n: &String| fold(n) == f;
            if f.is_empty() || known(&b.name) || b.short.iter().any(known) || b.also.iter().any(known) {
                continue;
            }
            // a short form is for typing only: it is never what a book is completed to
            if f.chars().filter(|c| c.is_alphabetic()).count() < 4 { b.short.push(name.into()) } else { b.also.push(name.into()) }
        }
    }
    Ok(books)
}

#[derive(Debug, Clone, Serialize)]
pub struct VerseOut {
    pub version: String,
    pub chapter: u16,
    pub verse: u16,
    pub text: String,
    pub marked: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Passage {
    pub reference: Reference,
    /// "Yohane 3:16-18" in the first version's own book name.
    pub display: String,
    pub verses: Vec<VerseOut>,
}

/// Looks up a typed reference in one or more versions (parallel display).
pub fn lookup(conn: &Connection, typed: &str, version_codes: &[&str]) -> Result<Passage> {
    let r = reference::parse(typed, &aliases(conn)?)?;
    let to_ch = r.to_chapter.unwrap_or(r.chapter);
    let mut verses = Vec::new();
    let mut display_name = reference::book_by_no(r.book_no).map(|b| b.english[0].to_string()).unwrap_or_default();
    for (i, code) in version_codes.iter().enumerate() {
        let vid: i64 = conn.query_row("SELECT id FROM bible_version WHERE code = ?1", [code], |x| x.get(0))?;
        if i == 0 {
            if let Ok(n) = conn.query_row("SELECT name FROM bible_book WHERE version_id = ?1 AND book_no = ?2", params![vid, r.book_no], |x| x.get::<_, String>(0)) {
                display_name = n;
            }
        }
        let mut st = conn.prepare(
            "SELECT chapter, verse, text, marked FROM bible_verse WHERE version_id = ?1 AND book_no = ?2
             AND (chapter * 1000 + verse) BETWEEN ?3 AND ?4 ORDER BY chapter, verse",
        )?;
        let lo = r.chapter as i64 * 1000 + r.verse_from.unwrap_or(1) as i64;
        let hi = to_ch as i64 * 1000 + r.verse_to.or(r.verse_from.filter(|_| r.to_chapter.is_none())).unwrap_or(999) as i64;
        let rows = st.query_map(params![vid, r.book_no, lo, hi], |x| {
            Ok(VerseOut { version: code.to_string(), chapter: x.get(0)?, verse: x.get(1)?, text: x.get(2)?, marked: x.get(3)? })
        })?;
        verses.extend(rows.filter_map(|x| x.ok()));
    }
    let span = match (r.verse_from, r.to_chapter, r.verse_to) {
        (None, _, _) => format!("{}", r.chapter),
        (Some(v), Some(c2), Some(e)) => format!("{}:{}-{}:{}", r.chapter, v, c2, e),
        (Some(v), None, Some(e)) => format!("{}:{}-{}", r.chapter, v, e),
        (Some(v), _, None) => format!("{}:{}", r.chapter, v),
    };
    Ok(Passage { display: format!("{display_name} {span}"), reference: r, verses })
}

/// EasyWorship's flow from chapter to chapter: when a passage reaches the end of its
/// chapter (or, going back, starts at verse 1), the whole neighbouring chapter as a
/// reference ("John 4:1-54"); across into the next or previous book at the ends.
/// None in the middle of a chapter, or past Revelation / before Genesis.
pub fn neighbour_chapter(conn: &Connection, typed: &str, version: &str, delta: i64) -> Result<Option<String>> {
    let r = reference::parse(typed, &aliases(conn)?)?;
    let vid: i64 = match conn.query_row("SELECT id FROM bible_version WHERE code = ?1", [version], |x| x.get(0)) {
        Ok(v) => v,
        Err(_) => return Ok(None),
    };
    let last_verse = |book: u16, ch: u16| -> Option<u16> {
        conn.query_row("SELECT MAX(verse) FROM bible_verse WHERE version_id = ?1 AND book_no = ?2 AND chapter = ?3", params![vid, book, ch], |x| x.get::<_, Option<u16>>(0)).ok().flatten()
    };
    let last_chapter = |book: u16| -> Option<u16> {
        conn.query_row("SELECT MAX(chapter) FROM bible_verse WHERE version_id = ?1 AND book_no = ?2", params![vid, book], |x| x.get::<_, Option<u16>>(0)).ok().flatten()
    };
    let (book, ch) = if delta > 0 {
        // the passage must reach the chapter's last verse
        let end_ch = r.to_chapter.unwrap_or(r.chapter);
        let end_v = r.verse_to.or(r.verse_from.filter(|_| r.to_chapter.is_none()));
        if let Some(v) = end_v {
            if Some(v) < last_verse(r.book_no, end_ch) {
                return Ok(None);
            }
        }
        if Some(end_ch) < last_chapter(r.book_no) {
            (r.book_no, end_ch + 1)
        } else {
            let next: Option<u16> = conn.query_row("SELECT MIN(book_no) FROM bible_verse WHERE version_id = ?1 AND book_no > ?2", params![vid, r.book_no], |x| x.get(0)).ok().flatten();
            match next {
                Some(b) => (b, 1),
                None => return Ok(None),
            }
        }
    } else {
        if r.verse_from.unwrap_or(1) > 1 {
            return Ok(None);
        }
        if r.chapter > 1 {
            (r.book_no, r.chapter - 1)
        } else {
            let prev: Option<u16> = conn.query_row("SELECT MAX(book_no) FROM bible_verse WHERE version_id = ?1 AND book_no < ?2", params![vid, r.book_no], |x| x.get(0)).ok().flatten();
            match prev.and_then(|b| last_chapter(b).map(|c| (b, c))) {
                Some(x) => x,
                None => return Ok(None),
            }
        }
    };
    let Some(end) = last_verse(book, ch) else { return Ok(None) };
    let name = reference::book_by_no(book).map(|b| b.english[0].to_string()).unwrap_or_default();
    Ok(Some(format!("{name} {ch}:1-{end}")))
}

#[cfg(test)]
mod neighbour_tests {
    use super::*;

    fn bible() -> Connection {
        let c = crate::db::open_memory().unwrap();
        c.execute("INSERT INTO bible_version (id, code, name, lang) VALUES (1, 'NKJV', 'NKJV', 'en')", []).unwrap();
        for (b, name) in [(42u16, "Luke"), (43, "John")] {
            c.execute("INSERT INTO bible_book (version_id, book_no, name, aliases, chapters) VALUES (1, ?1, ?2, ?2, 2)", params![b, name]).unwrap();
            for ch in 1..=2u16 {
                for v in 1..=(if ch == 1 { 3u16 } else { 4 }) {
                    c.execute("INSERT INTO bible_verse (version_id, book_no, chapter, verse, text) VALUES (1, ?1, ?2, ?3, 'w')", params![b, ch, v]).unwrap();
                }
            }
        }
        c
    }

    #[test]
    fn flows_from_chapter_to_chapter_and_book_to_book() {
        let c = bible();
        let n = |r: &str, d: i64| neighbour_chapter(&c, r, "NKJV", d).unwrap();
        assert_eq!(n("John 1:1-3", 1).as_deref(), Some("John 2:1-4"));
        assert_eq!(n("John 1:3", 1).as_deref(), Some("John 2:1-4"));
        assert_eq!(n("John 1:1-2", 1), None, "not yet at the chapter's end");
        assert_eq!(n("John 2:1-4", -1).as_deref(), Some("John 1:1-3"));
        assert_eq!(n("John 2:2-4", -1), None, "not at verse 1");
        assert_eq!(n("Luke 2:1-4", 1).as_deref(), Some("John 1:1-3"), "into the next book");
        assert_eq!(n("John 1:1-3", -1).as_deref(), Some("Luke 2:1-4"), "back into the book before");
        assert_eq!(n("John 2:1-4", 1), None, "the last chapter there is");
        assert_eq!(n("John 1", 1).as_deref(), Some("John 2:1-4"), "a whole chapter typed");
    }
}

#[cfg(test)]
mod quick_tests {
    use super::*;

    fn song(c: &Connection, title: &str, code: &str, num: &str, langs: &[&str]) {
        let d = crate::songs::SongDoc {
            id: None,
            title: title.into(),
            author: None,
            copyright: None,
            ccli: None,
            numbers: vec![crate::songs::Number { hymnal: code.into(), number: num.into() }],
            lyrics: langs.iter().map(|l| crate::songs::Lyric { lang: (*l).into(), body: "[V1]\nline".into() }).collect(),
            sequence: String::new(),
            lines_per_slide: None,
            key: None,
        };
        crate::songs::save(c, &d).unwrap();
    }

    fn hymn(c: &Connection, title: &str, num: (&str, &str), lyrics: &[(&str, &str)]) -> i64 {
        let d = crate::songs::SongDoc {
            id: None,
            title: title.into(),
            author: Some("Charles Wesley".into()),
            copyright: None,
            ccli: None,
            numbers: vec![crate::songs::Number { hymnal: num.0.into(), number: num.1.into() }],
            lyrics: lyrics.iter().map(|(l, b)| crate::songs::Lyric { lang: (*l).into(), body: format!("[V1]\n{b}") }).collect(),
            sequence: String::new(),
            lines_per_slide: None,
            key: None,
        };
        crate::songs::save(c, &d).unwrap()
    }

    #[test]
    fn ghanaian_letters_and_tone_marks_are_typed_plainly() {
        let c = crate::db::open_memory().unwrap();
        let twi = hymn(&c, "Nyame yɛ ɔdɔ", ("PH", "1"), &[("tw", "Ɔdɔ a Onyankopɔn dɔ yɛn no")]);
        let ga = hymn(&c, "Nyɔŋmɔ Lɛ Ji Suɔmɔ", ("PH", "2"), &[("ga", "Nyɔŋmɔ ji suɔmɔ, ehã wɔ ehe")]);
        let tone = hymn(&c, "Yesú ne me hene", ("PH", "3"), &[("tw", "Yesú ne me hené, ɔbɛhyɛ me den")]);
        let found = |q: &str| search_songs(&c, q, 10).unwrap().into_iter().map(|h| h.id).collect::<Vec<_>>();
        for (q, want) in [
            ("nyame ye odo", twi),
            ("onyankopon", twi),
            ("NYAME YƐ", twi),
            ("nyonmo le ji", ga),
            ("nyɔŋmɔ ji suɔmɔ", ga),
            ("suomo eha", ga),
            ("yesu ne me hene", tone),
            ("obehye me den", tone),
        ] {
            assert!(found(q).first() == Some(&want), "{q:?} should find it first, found {:?}", found(q));
        }
    }

    #[test]
    fn song_search_puts_the_best_first_and_forgives_slips() {
        let c = crate::db::open_memory().unwrap();
        let thousand = hymn(&c, "O For A Thousand Tongues", ("MHB", "1"), &[("en", "O for a thousand tongues to sing\nMy great Redeemer's praise"), ("fat", "Meenya ngyiramá apem\nMeyi mo Pomfò")]);
        let amazing = hymn(&c, "Amazing Grace", ("MHB", "50"), &[("en", "Amazing grace how sweet the sound\nThat saved a wretch like me")]);
        let greater = hymn(&c, "Grace Greater Than Our Sin", ("MHB", "500"), &[("en", "Marvellous grace of our loving Lord\nGrace that exceeds our sin")]);
        let story = hymn(&c, "Blessed Assurance", ("SDA", "50"), &[("en", "Blessed assurance Jesus is mine\nThis is my story, grace to sing")]);
        let twi = hymn(&c, "Yesu Mo", ("PH", "12"), &[("tw", "Yɛda wo ase Yesu\nWo dɔ yɛ kɛse")]);
        let ids = |q: &str| search_songs(&c, q, 10).unwrap().into_iter().map(|h| h.id).collect::<Vec<_>>();
        // a title that begins with the words, then a title holding them, then lyrics
        assert_eq!(ids("grace")[..2], [greater, amazing]);
        assert_eq!(*ids("grace").last().unwrap(), story);
        // the title itself first
        assert_eq!(ids("amazing grace")[0], amazing);
        // slips
        assert_eq!(ids("amazng grase")[0], amazing);
        assert_eq!(ids("thousnad tonuges")[0], thousand);
        assert_eq!(ids("blesed asurance")[0], story);
        // half typed, in any order
        assert_eq!(ids("amaz gr")[0], amazing);
        assert_eq!(ids("tongues thousand")[0], thousand);
        // the first line, in any language, folded (hyɛ typed hye)
        assert_eq!(ids("meenya ngyirama")[0], thousand);
        assert_eq!(ids("yeda wo ase")[0], twi);
        assert_eq!(ids("that saved a wretch")[0], amazing, "a lyric line as it is sung");
        // a word nothing is near: the rest still find it
        assert_eq!(ids("amazing grace qqxqq")[0], amazing);
        // hymn numbers typed any way; "50" is not 500
        assert_eq!(ids("mhb50"), vec![amazing]);
        assert_eq!(ids("MHB 50"), vec![amazing]);
        let fifty = ids("50");
        assert!(fifty.contains(&amazing) && fifty.contains(&story) && !fifty.contains(&greater), "{fifty:?}");
        c.execute("INSERT OR REPLACE INTO setting (key, value) VALUES ('quick_hymnal', 'SDA')", []).unwrap();
        assert_eq!(ids("50")[0], story, "the main hymnbook's first");
        // the author
        assert_eq!(ids("wesley").len(), 5);
        // nothing near
        assert!(ids("xyzzyq").is_empty());
    }

    #[test]
    fn hymn_numbers_in_the_quick_box() {
        let c = crate::db::open_memory().unwrap();
        song(&c, "MHB 555", "MHB", "555", &["en"]);
        song(&c, "MHB 555, ENG&FANTE", "MHB", "555", &["en", "fat"]);
        song(&c, "MHB 1", "MHB", "1", &["en"]);
        song(&c, "NCAN 12", "NCAN", "12", &["en"]);
        let t = |q: &str| quick_song(&c, q).unwrap().into_iter().map(|h| h.title).collect::<Vec<_>>();
        assert_eq!(t("555"), vec!["MHB 555, ENG&FANTE", "MHB 555"], "bare number: the main hymnbook, bilingual first");
        assert_eq!(t("MHB 555")[0], "MHB 555, ENG&FANTE");
        assert_eq!(t("mhb555")[0], "MHB 555, ENG&FANTE");
        assert_eq!(t("ncan 12"), vec!["NCAN 12"]);
        assert!(t("John 3").is_empty(), "a Bible book is not a hymnbook");
        assert!(t("Yohane 3:16").is_empty());
        assert!(t("9999").is_empty());
        c.execute("INSERT INTO setting (key, value) VALUES ('quick_hymnal', 'NCAN')", []).unwrap();
        assert_eq!(t("12"), vec!["NCAN 12"], "the chosen main hymnbook");
    }
}


#[cfg(test)]
mod search_speed {
    use super::*;

    /// cargo test -p wp-core search_speed -- --ignored --nocapture
    #[test]
    #[ignore]
    fn a_big_library_answers_quickly() {
        let c = crate::db::open_memory().unwrap();
        let words = ["grace", "glory", "jesus", "yesu", "nyame", "praise", "lord", "king", "love", "blood", "cross", "heaven", "mercy", "holy", "spirit", "wo", "ase", "yɛda", "ɔdɔ", "kronkron", "amen", "sing", "joy", "peace"];
        for i in 0..4000usize {
            let w = |k: usize| words[(i * 7 + k * 13) % words.len()];
            let body: String = (0..24).map(|l| format!("{} {} {} {} {}\n", w(l), w(l + 1), w(l + 2), w(l + 3), w(l + 5))).collect();
            let d = crate::songs::SongDoc {
                id: None,
                title: format!("{} {} {}", w(1), w(2), i),
                author: None,
                copyright: None,
                ccli: None,
                numbers: vec![crate::songs::Number { hymnal: ["MHB", "PH", "SDA"][i % 3].into(), number: (i / 3 + 1).to_string() }],
                lyrics: vec![crate::songs::Lyric { lang: "en".into(), body: format!("[V1]\n{body}") }, crate::songs::Lyric { lang: "tw".into(), body: format!("[V1]\n{body}") }],
                sequence: String::new(),
                lines_per_slide: None,
                key: None,
            };
            crate::songs::save(&c, &d).unwrap();
        }
        for q in ["grace", "glory jesus", "graec", "holy spirt mercy", "yeda wo ase", "50", "mhb12", "kronkron amen joy peace", "zzzz"] {
            let t = std::time::Instant::now();
            let n = search_songs(&c, q, 1000).unwrap().len();
            println!("{q:>28}: {n:>4} songs in {:?}", t.elapsed());
        }
    }
}
