//! Song editing: load a song as an editable document, preview it unsaved, save it,
//! create new songs, delete songs.
//!
//! Lyrics are edited as plain text per language:
//!
//! ```text
//! [V1]
//! O for a thousand tongues to sing
//! My great Redeemer's praise,
//!
//! [C]
//! ...
//! ```
//!
//! A `[label]` line starts a section (V1, C, B, PC, T, E, or "Verse 2", "Chorus").
//! Text before the first label belongs to V1. Blank lines are only for readability;
//! slides are made by the lines-per-slide setting. A second language uses the same
//! labels; its lines are paired with the first language's section by section.
//! When neither language's text changed, the existing line pairing is kept, so
//! re-saving an imported bilingual hymn never disturbs its alignment.

use crate::import::ew_songs::short_label;
use crate::splitter::{self, Options, Section as SplitSection, Segment, Slide};
use crate::{Error, Result};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Lyric {
    pub lang: String,
    pub body: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Number {
    pub hymnal: String,
    pub number: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SongDoc {
    pub id: Option<i64>,
    pub title: String,
    pub author: Option<String>,
    pub copyright: Option<String>,
    pub ccli: Option<String>,
    pub numbers: Vec<Number>,
    /// First entry is the primary language.
    pub lyrics: Vec<Lyric>,
    /// Play order as labels, e.g. "V1 C V2 C"; empty = written order.
    pub sequence: String,
    pub lines_per_slide: Option<u8>,
    /// Musical key, e.g. "G" (for the musicians' stage view).
    #[serde(default)]
    pub key: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ParsedSection {
    pub label: String,
    pub lines: Vec<String>,
}

fn invalid(msg: impl Into<String>) -> Error {
    Error::Format("Song".into(), "song", msg.into())
}

/// Splits one language's text into labelled sections.
const UNLABELLED: &str = "\u{0}";

pub fn parse_body(body: &str) -> Vec<ParsedSection> {
    let mut out: Vec<ParsedSection> = Vec::new();
    for raw in body.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') && line.len() > 2 {
            let mut label = short_label(&line[1..line.len() - 1]);
            if label.is_empty() {
                label = "V".into();
            }
            out.push(ParsedSection { label, lines: Vec::new() });
            continue;
        }
        if out.is_empty() {
            out.push(ParsedSection { label: UNLABELLED.into(), lines: Vec::new() });
        }
        out.last_mut().expect("section exists").lines.push(line.to_string());
    }
    out.retain(|s| !s.lines.is_empty() && s.label != "TITLE");
    // words before the first label: the first verse when the song has verses; else a plain
    // part, not "Verse 1" (canticles, prayers, words with no labels at all)
    let verses = out.iter().any(|s| s.label.starts_with('V'));
    if let Some(first) = out.iter_mut().find(|s| s.label == UNLABELLED) {
        first.label = if verses { "V".into() } else { "P1".into() };
    }
    // a bare "Verse" label gets the next verse number
    let mut n = 0;
    for s in out.iter_mut() {
        if s.label.starts_with('V') {
            n += 1;
            if s.label == "V" {
                s.label = format!("V{n}");
            }
        }
    }
    out
}

/// Builds aligned sections from the edited lyrics. Lines of the second language
/// are spread across the first language's lines in the section with the same label.
pub fn compile(lyrics: &[Lyric]) -> Result<Vec<SplitSection>> {
    let Some(primary) = lyrics.first() else { return Err(invalid("A song needs lyrics.")) };
    let main = parse_body(&primary.body);
    if main.is_empty() {
        return Err(invalid("A song needs at least one line of lyrics."));
    }
    let others: Vec<(String, Vec<ParsedSection>)> = lyrics[1..].iter().map(|l| (l.lang.clone(), parse_body(&l.body))).collect();
    // the sections in order: the first language's, then any only another language has
    // (a verse a translation kept and the first language dropped), each after the section
    // it follows in that language
    let mut order: Vec<String> = Vec::new();
    for m in &main {
        if order.contains(&m.label) {
            return Err(invalid(format!("[{}] appears twice. Use the play order to repeat a section.", m.label)));
        }
        order.push(m.label.clone());
    }
    for (_, secs) in &others {
        for (k, s) in secs.iter().enumerate() {
            if order.contains(&s.label) {
                continue;
            }
            // after the section it follows in its language, else before the one it precedes,
            // else at the end
            let after = secs[..k].iter().rev().find_map(|p| order.iter().position(|o| *o == p.label));
            let before = secs[k + 1..].iter().find_map(|q| order.iter().position(|o| *o == q.label));
            match (after, before) {
                (Some(i), _) => order.insert(i + 1, s.label.clone()),
                (None, Some(i)) => order.insert(i, s.label.clone()),
                (None, None) => order.push(s.label.clone()),
            }
        }
    }
    let empty = ParsedSection { label: String::new(), lines: vec![] };
    let mut key = 0i64;
    let mut out = Vec::new();
    for (i, label) in order.iter().enumerate() {
        let m = main.iter().find(|m| &m.label == label).unwrap_or(&empty);
        let mut segs: Vec<Segment> = Vec::new();
        let mut n = m.lines.len();
        for (_, secs) in &others {
            if let Some(s) = secs.iter().find(|s| &s.label == label) {
                n = n.max(s.lines.len());
            }
        }
        let spread = |idx: usize, count: usize| key + (idx * n / count.max(1)) as i64;
        for (j, l) in m.lines.iter().enumerate() {
            let (text, chords) = crate::chords::split_line(l);
            segs.push(Segment { lang: primary.lang.clone(), text, align_key: spread(j, m.lines.len()), chords });
        }
        for (lang, secs) in &others {
            if let Some(s) = secs.iter().find(|s| &s.label == label) {
                for (j, l) in s.lines.iter().enumerate() {
                    let (text, chords) = crate::chords::split_line(l);
                    segs.push(Segment { lang: lang.clone(), text, align_key: spread(j, s.lines.len()), chords });
                }
            }
        }
        key += n as i64;
        out.push(SplitSection { id: i as i64, label: label.clone(), segments: segs });
    }
    Ok(out)
}

fn sequence_list(seq: &str) -> Vec<String> {
    seq.split(|c: char| c.is_whitespace() || c == ',').filter(|s| !s.is_empty()).map(|s| short_label(s)).collect()
}

/// A song's words from its stored slides, one body per language (first language first).
fn from_sections(conn: &Connection, id: i64) -> Result<Vec<Lyric>> {
    let mut st = conn.prepare(
        "SELECT s.label, g.lang, g.text FROM song_section s JOIN song_segment g ON g.section_id = s.id
         WHERE s.song_id = ?1 AND s.label <> 'TITLE' ORDER BY s.idx, g.align_key, g.idx",
    )?;
    let rows: Vec<(String, String, String)> = st.query_map([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<std::result::Result<_, _>>()?;
    let mut langs: Vec<String> = vec![];
    for (_, l, _) in &rows {
        if !langs.contains(l) {
            langs.push(l.clone());
        }
    }
    Ok(langs
        .iter()
        .map(|lang| {
            let mut parts: Vec<(String, Vec<String>)> = vec![];
            let mut last_label = String::new();
            for (label, l, text) in &rows {
                if l != lang {
                    continue;
                }
                if parts.is_empty() || *label != last_label {
                    parts.push((label.clone(), vec![]));
                    last_label = label.clone();
                }
                parts.last_mut().expect("a part").1.push(text.clone());
            }
            let body = parts.iter().map(|(l, lines)| format!("[{l}]\n{}", lines.join("\n"))).collect::<Vec<_>>().join("\n\n") + "\n";
            Lyric { lang: lang.clone(), body }
        })
        .collect())
}

enum Repeat {
    Keep,
    /// a continuation of the part just before (the same label, one after the other)
    Join,
    /// the same words again: shown again through the play order
    Again,
    /// other words under a label already used: the next free label
    Rename(String),
}

/// Parts written more than once, as EasyWorship keeps them (the chorus typed out after every
/// verse, a long verse over two slides each labelled "Verse 1"): the words once each, and
/// the order they were written in as a play order. A repeat with the same words becomes
/// the play order's repeat; a part right after one with the same label is joined to it; other
/// words under a used label get the next free label (C2). Returns None when no label is
/// used twice (the lyrics are then left exactly as typed).
pub fn tidy_repeats(lyrics: &[Lyric]) -> Option<(Vec<Lyric>, Option<String>)> {
    let parsed: Vec<Vec<ParsedSection>> = lyrics.iter().map(|l| parse_body(&l.body)).collect();
    let twice = |secs: &Vec<ParsedSection>| secs.iter().enumerate().any(|(i, s)| secs[..i].iter().any(|p| p.label == s.label));
    if !parsed.iter().any(twice) {
        return None;
    }
    // what each (label, nth time) is, decided by the first language that has it
    let mut used: Vec<String> = parsed.iter().flatten().map(|s| s.label.clone()).collect();
    used.dedup();
    let mut plan: std::collections::HashMap<(String, usize), Repeat> = Default::default();
    for secs in &parsed {
        for (i, s) in secs.iter().enumerate() {
            let nth = secs[..i].iter().filter(|p| p.label == s.label).count();
            if plan.contains_key(&(s.label.clone(), nth)) {
                continue;
            }
            let what = if nth == 0 {
                Repeat::Keep
            } else if i > 0 && secs[i - 1].label == s.label {
                Repeat::Join
            } else if secs.iter().find(|p| p.label == s.label).is_some_and(|first| first.lines == s.lines) {
                Repeat::Again
            } else {
                let next = next_label(&s.label, &used);
                used.push(next.clone());
                Repeat::Rename(next)
            };
            plan.insert((s.label.clone(), nth), what);
        }
    }
    let mut order: Vec<String> = vec![];
    let mut again = false;
    let mut out = vec![];
    for (k, (l, secs)) in lyrics.iter().zip(&parsed).enumerate() {
        let mut kept: Vec<ParsedSection> = vec![];
        for (i, s) in secs.iter().enumerate() {
            let nth = secs[..i].iter().filter(|p| p.label == s.label).count();
            match plan.get(&(s.label.clone(), nth)).unwrap_or(&Repeat::Keep) {
                Repeat::Keep => {
                    kept.push(ParsedSection { label: s.label.clone(), lines: s.lines.clone() });
                    if k == 0 {
                        order.push(s.label.clone());
                    }
                }
                Repeat::Join => match kept.iter_mut().rev().find(|p| p.label == s.label) {
                    Some(p) => p.lines.extend(s.lines.iter().cloned()),
                    None => kept.push(ParsedSection { label: s.label.clone(), lines: s.lines.clone() }),
                },
                Repeat::Again => {
                    if k == 0 {
                        order.push(s.label.clone());
                        again = true;
                    }
                }
                Repeat::Rename(n) => {
                    kept.push(ParsedSection { label: n.clone(), lines: s.lines.clone() });
                    if k == 0 {
                        order.push(n.clone());
                    }
                }
            }
        }
        let body = kept.iter().map(|p| format!("[{}]\n{}", p.label, p.lines.join("\n"))).collect::<Vec<_>>().join("\n\n") + "\n";
        out.push(Lyric { lang: l.lang.clone(), body });
    }
    Some((out, again.then(|| order.join(" "))))
}

/// The next label of the same kind not yet used: C → C2, V1 → the next verse number.
fn next_label(label: &str, used: &[String]) -> String {
    let base: String = label.chars().take_while(|c| !c.is_ascii_digit()).collect();
    let base = if base.is_empty() { label.to_string() } else { base };
    (2..).map(|n| format!("{base}{n}")).find(|c| !used.contains(c)).expect("a free label")
}

/// The document with repeated parts tidied (see `tidy_repeats`); an empty play order takes
/// the written order with its repeats.
pub fn tidied(doc: &SongDoc) -> SongDoc {
    match tidy_repeats(&doc.lyrics) {
        None => doc.clone(),
        Some((lyrics, order)) => {
            let sequence = if doc.sequence.trim().is_empty() { order.unwrap_or_default() } else { doc.sequence.clone() };
            SongDoc { lyrics, sequence, ..doc.clone() }
        }
    }
}

/// Slides for an unsaved document, for the editor's live preview.
pub fn preview(doc: &SongDoc, lines_per_slide: u8) -> Result<Vec<Slide>> {
    let doc = &tidied(doc);
    let sections = compile(&doc.lyrics)?;
    let seq = sequence_list(&doc.sequence);
    for l in &seq {
        if !sections.iter().any(|s| &s.label == l) {
            return Err(invalid(format!("The play order uses {l}, but there is no [{l}] section.")));
        }
    }
    let opts = Options {
        lines_per_slide: doc.lines_per_slide.unwrap_or(lines_per_slide),
        lang_mode: if doc.lyrics.len() > 1 { splitter::LangMode::Both } else { splitter::LangMode::Primary },
        primary: doc.lyrics[0].lang.clone(),
        second: doc.lyrics.get(1).map(|l| l.lang.clone()),
        sequence: seq,
        include_title: false,
        extra: vec![],
    };
    Ok(splitter::split(&sections, &opts))
}

pub fn load(conn: &Connection, id: i64) -> Result<SongDoc> {
    #[allow(clippy::type_complexity)]
    let (title, author, copyright, ccli, sequence, lps, key): (String, Option<String>, Option<String>, Option<String>, Option<String>, Option<u8>, Option<String>) = conn.query_row(
        "SELECT title, author, copyright, ccli, default_sequence, lines_per_slide, song_key FROM song WHERE id = ?1",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)),
    )?;
    let mut st = conn.prepare("SELECT h.code, n.number FROM song_number n JOIN hymnal h ON h.id = n.hymnal_id WHERE n.song_id = ?1 ORDER BY h.code")?;
    let numbers = st.query_map([id], |r| Ok(Number { hymnal: r.get(0)?, number: r.get(1)? }))?.collect::<std::result::Result<_, _>>()?;
    let mut st = conn.prepare("SELECT lang, body FROM song_lyric WHERE song_id = ?1 ORDER BY id")?;
    let mut lyrics: Vec<Lyric> = st
        .query_map([id], |r| Ok(Lyric { lang: r.get(0)?, body: strip_title(&r.get::<_, String>(1)?) }))?
        .collect::<std::result::Result<_, _>>()?;
    lyrics.retain(|l| !l.body.trim().is_empty());
    if lyrics.is_empty() {
        // words kept only as slides (an older import): written out again, so they can be edited
        lyrics = from_sections(conn, id)?;
    }
    if lyrics.is_empty() {
        // a song with a title only (as from Planning Center): a first verse to type into
        lyrics.push(Lyric { lang: "en".into(), body: "[V1]\n".into() });
    }
    // An imported default_sequence that is just the written order is shown as empty.
    let written: Vec<String> = conn
        .prepare("SELECT label FROM song_section WHERE song_id = ?1 AND label <> 'TITLE' ORDER BY idx")?
        .query_map([id], |r| r.get(0))?
        .collect::<std::result::Result<_, _>>()?;
    let seq = sequence.unwrap_or_default();
    let sequence = if sequence_list(&seq) == written { String::new() } else { seq };
    // an imported song with its parts written more than once opens tidied (see tidy_repeats)
    Ok(tidied(&SongDoc { id: Some(id), title, author, copyright, ccli, numbers, lyrics, sequence, lines_per_slide: lps, key }))
}

/// Imported hymns keep their title card ("MHB 1 / — / author") as a [TITLE] block in
/// the stored text. It is not lyrics, so the editor neither shows nor compares it.
pub fn strip_title(body: &str) -> String {
    let mut out = Vec::new();
    let mut skipping = false;
    for line in body.lines() {
        let t = line.trim();
        if t.starts_with('[') && t.ends_with(']') {
            skipping = t.eq_ignore_ascii_case("[TITLE]");
        }
        if !skipping {
            out.push(line);
        }
    }
    out.join("\n").trim().to_string()
}

fn clean_opt(s: &Option<String>) -> Option<String> {
    s.as_ref().map(|x| x.trim().to_string()).filter(|x| !x.is_empty())
}

/// Saves a document (insert when id is None) and returns the song id.
pub fn save(conn: &Connection, doc: &SongDoc) -> Result<i64> {
    let doc = &tidied(doc);
    let title = doc.title.trim();
    if title.is_empty() {
        return Err(invalid("A song needs a title."));
    }
    let mut langs: Vec<&str> = Vec::new();
    for l in &doc.lyrics {
        if langs.contains(&l.lang.as_str()) {
            return Err(invalid(format!("{} lyrics are listed twice.", l.lang)));
        }
        langs.push(&l.lang);
    }
    preview(doc, 2)?; // validates lyrics and play order
    let lyrics: Vec<Lyric> = doc.lyrics.iter().filter(|l| !l.body.trim().is_empty()).cloned().collect();
    let tx = conn.unchecked_transaction()?;
    let lps = doc.lines_per_slide.map(|l| l.clamp(1, 8));
    let seq = sequence_list(&doc.sequence).join(" ");
    let id = match doc.id {
        Some(id) => {
            let n = tx.execute(
                "UPDATE song SET title=?2, author=?3, copyright=?4, ccli=?5, default_sequence=?6, lines_per_slide=?7, song_key=?8, updated_at=datetime('now') WHERE id=?1",
                params![id, title, clean_opt(&doc.author), clean_opt(&doc.copyright), clean_opt(&doc.ccli), seq, lps, clean_opt(&doc.key)],
            )?;
            if n == 0 {
                return Err(invalid("This song was deleted while it was being edited."));
            }
            id
        }
        None => {
            tx.execute(
                "INSERT INTO song (title, author, copyright, ccli, default_sequence, lines_per_slide, song_key) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![title, clean_opt(&doc.author), clean_opt(&doc.copyright), clean_opt(&doc.ccli), seq, lps, clean_opt(&doc.key)],
            )?;
            tx.last_insert_rowid()
        }
    };

    // hymn numbers
    tx.execute("DELETE FROM song_number WHERE song_id = ?1", [id])?;
    for n in &doc.numbers {
        let code = n.hymnal.trim().to_uppercase();
        let num = n.number.trim();
        if code.is_empty() || num.is_empty() {
            continue;
        }
        tx.execute("INSERT OR IGNORE INTO hymnal (code, name) VALUES (?1, ?1)", [&code])?;
        let hid: i64 = tx.query_row("SELECT id FROM hymnal WHERE code = ?1", [&code], |r| r.get(0))?;
        tx.execute("INSERT OR IGNORE INTO song_number (song_id, hymnal_id, number) VALUES (?1, ?2, ?3)", params![id, hid, num])?;
    }

    // lyrics: rebuild sections only when the text changed
    let stored: Vec<Lyric> = tx
        .prepare("SELECT lang, body FROM song_lyric WHERE song_id = ?1 ORDER BY id")?
        .query_map([id], |r| Ok(Lyric { lang: r.get(0)?, body: strip_title(&r.get::<_, String>(1)?) }))?
        .collect::<std::result::Result<_, _>>()?;
    let lyrics: Vec<Lyric> = lyrics.into_iter().map(|l| Lyric { body: strip_title(&l.body), ..l }).collect();
    if stored != lyrics {
        tx.execute("DELETE FROM song_lyric WHERE song_id = ?1", [id])?;
        for l in &lyrics {
            tx.execute("INSERT INTO song_lyric (song_id, lang, body) VALUES (?1, ?2, ?3)", params![id, l.lang, l.body.trim_end()])?;
        }
        // keep an imported title card, replace everything else
        tx.execute("DELETE FROM song_section WHERE song_id = ?1 AND label <> 'TITLE'", [id])?;
        let offset: i64 = tx.query_row("SELECT count(*) FROM song_section WHERE song_id = ?1", [id], |r| r.get(0))?;
        for (i, sec) in compile(&lyrics)?.iter().enumerate() {
            tx.execute("INSERT INTO song_section (song_id, label, idx) VALUES (?1, ?2, ?3)", params![id, sec.label, offset + i as i64])?;
            let sid = tx.last_insert_rowid();
            let mut per_lang: std::collections::HashMap<&str, i64> = Default::default();
            for g in &sec.segments {
                let idx = per_lang.entry(g.lang.as_str()).or_insert(0);
                tx.execute(
                    "INSERT INTO song_segment (section_id, lang, idx, text, align_key, chords) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![sid, g.lang, *idx, g.text, g.align_key, g.chords],
                )?;
                *idx += 1;
            }
        }
    }
    reindex(&tx, id)?;
    tx.commit()?;
    Ok(id)
}

/// Rewrites a song's search entry from what is stored.
pub fn reindex(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM song_fts WHERE rowid = ?1", [id])?;
    let (title, author): (String, Option<String>) = conn.query_row("SELECT title, author FROM song WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))?;
    let lyrics: String = conn
        .prepare("SELECT g.text FROM song_segment g JOIN song_section s ON s.id = g.section_id WHERE s.song_id = ?1 AND s.label <> 'TITLE' ORDER BY s.idx, g.align_key")?
        .query_map([id], |r| r.get::<_, String>(0))?
        .collect::<std::result::Result<Vec<_>, _>>()?
        .join("\n");
    let numbers: String = conn
        .prepare("SELECT h.code, n.number FROM song_number n JOIN hymnal h ON h.id = n.hymnal_id WHERE n.song_id = ?1")?
        .query_map([id], |r| Ok(format!("{0} {1} {0}{1}", r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
        .collect::<std::result::Result<Vec<_>, _>>()?
        .join(" ");
    // indexed folded (ɛ→e, ɔ→o, accents off) because searches are folded the same way,
    // so "hyen" on a plain keyboard finds "hyɛn"
    let fold = crate::text::fold;
    conn.execute(
        "INSERT INTO song_fts (rowid, title, author, lyrics, numbers) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, fold(&title), author.as_deref().map(fold), fold(&lyrics.replace('\n', " ")), numbers],
    )?;
    Ok(())
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute("DELETE FROM song_fts WHERE rowid = ?1", [id])?;
    tx.execute("DELETE FROM song WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::search_songs;

    fn doc() -> SongDoc {
        SongDoc {
            id: None,
            title: "Yesu ne me hyɛn".into(),
            author: Some(" Traditional ".into()),
            copyright: None,
            ccli: None,
            numbers: vec![Number { hymnal: "pan".into(), number: "12".into() }],
            lyrics: vec![
                Lyric { lang: "en".into(), body: "[V1]\nJesus is my ship\nHe carries me home\n\n[Chorus]\nSing, sing, sing".into() },
                Lyric { lang: "tw".into(), body: "[V1]\nYesu ne me hyɛn\nƆde me kɔ fie\n[C]\nTo dwom, to dwom".into() },
            ],
            sequence: "V1 C V1 C".into(),
            lines_per_slide: None,
                key: None,
        }
    }

    #[test]
    fn parses_labels_and_unlabelled_start() {
        let p = parse_body("First line\nSecond\n\n[Chorus]\nRefrain\n[Verse]\nMore");
        assert_eq!(p.iter().map(|s| s.label.as_str()).collect::<Vec<_>>(), vec!["V1", "C", "V2"]);
    }

    #[test]
    fn create_search_edit_delete() {
        let c = crate::db::open_memory().unwrap();
        let id = save(&c, &doc()).unwrap();
        assert_eq!(search_songs(&c, "PAN 12", 5).unwrap()[0].id, id);
        assert_eq!(search_songs(&c, "hyen", 5).unwrap()[0].id, id, "accent-folded lyric search");
        let mut d = load(&c, id).unwrap();
        assert_eq!(d.author.as_deref(), Some("Traditional"));
        assert_eq!(d.sequence, "V1 C V1 C");
        assert_eq!(preview(&d, 2).unwrap().len(), 4);

        d.lyrics[0].body = "[V1]\nJesus is my ship\nHe carries me home\nThrough every storm\n[C]\nSing, sing, sing".into();
        d.numbers.push(Number { hymnal: "PH".into(), number: "3".into() });
        save(&c, &d).unwrap();
        assert!(search_songs(&c, "every storm", 5).unwrap().iter().any(|h| h.id == id));
        assert_eq!(search_songs(&c, "ph 3", 5).unwrap()[0].id, id);
        assert!(search_songs(&c, "carries", 5).unwrap().iter().any(|h| h.id == id));

        delete(&c, id).unwrap();
        assert!(search_songs(&c, "every storm", 5).unwrap().is_empty());
    }

    #[test]
    fn unchanged_lyrics_keep_imported_alignment() {
        let c = crate::db::open_memory().unwrap();
        let id = save(&c, &doc()).unwrap();
        // simulate an import-time pairing different from the editor's own
        c.execute("UPDATE song_segment SET align_key = align_key + 100 WHERE lang = 'tw'", []).unwrap();
        let mut d = load(&c, id).unwrap();
        d.title = "Renamed".into();
        save(&c, &d).unwrap();
        let moved: i64 = c.query_row("SELECT count(*) FROM song_segment WHERE align_key >= 100", [], |r| r.get(0)).unwrap();
        assert_eq!(moved, 3, "pairing untouched when only the title changed");
    }

    #[test]
    fn imported_title_card_is_hidden_and_kept() {
        let c = crate::db::open_memory().unwrap();
        let id = save(&c, &doc()).unwrap();
        c.execute("UPDATE song_lyric SET body = '[TITLE]' || char(10) || 'PAN 12' || char(10) || char(10) || body WHERE lang = 'en'", []).unwrap();
        c.execute("INSERT INTO song_section (song_id, label, idx) VALUES (?1, 'TITLE', 99)", [id]).unwrap();
        let mut d = load(&c, id).unwrap();
        assert!(!d.lyrics[0].body.contains("TITLE"));
        let keys_before: i64 = c.query_row("SELECT sum(align_key) FROM song_segment", [], |r| r.get(0)).unwrap();
        d.ccli = Some("123".into());
        save(&c, &d).unwrap();
        let keys_after: i64 = c.query_row("SELECT sum(align_key) FROM song_segment", [], |r| r.get(0)).unwrap();
        assert_eq!(keys_before, keys_after, "title card alone does not count as a lyric change");
        d.lyrics[0].body.push_str("\n[B]\nA new bridge");
        save(&c, &d).unwrap();
        let titles: i64 = c.query_row("SELECT count(*) FROM song_section WHERE song_id = ?1 AND label = 'TITLE'", [id], |r| r.get(0)).unwrap();
        assert_eq!(titles, 1);
    }

    #[test]
    fn helpful_errors() {
        let mut d = doc();
        d.sequence = "V1 B".into();
        assert!(preview(&d, 2).unwrap_err().to_string().contains("no [B] section"));
        // a section only the second language has is kept (a verse a translation kept), not refused
        let mut d = doc();
        d.lyrics[1].body = "[B]\nOnly in Twi".into();
        let secs = compile(&d.lyrics).unwrap();
        assert_eq!(secs.last().map(|s| s.label.as_str()), Some("B"), "with nothing to follow, at the end");
        let mut d = doc();
        d.title = "  ".into();
        let c = crate::db::open_memory().unwrap();
        assert!(save(&c, &d).is_err());
    }
}

/// The chorus after every verse (and after a bridge): V1 C V2 C B C. Without a chorus, as written.
pub fn chorus_after_each(labels: &[String]) -> Vec<String> {
    let is_chorus = |l: &str| l.starts_with('C') && l[1..].chars().all(|c| c.is_ascii_digit());
    let Some(chorus) = labels.iter().find(|l| is_chorus(l)).cloned() else { return labels.to_vec() };
    let mut out = Vec::new();
    for l in labels {
        if *l == chorus {
            continue;
        }
        out.push(l.clone());
        let verse_or_bridge = (l.starts_with('V') || l.starts_with('B')) && l[1..].chars().all(|c| c.is_ascii_digit());
        if verse_or_bridge {
            out.push(chorus.clone());
        }
    }
    if !out.contains(&chorus) {
        out.push(chorus);
    }
    out
}

#[cfg(test)]
mod order_tests {
    #[test]
    fn the_chorus_comes_after_every_verse() {
        let l = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(super::chorus_after_each(&l(&["V1", "C", "V2", "B", "V3"])), l(&["V1", "C", "V2", "C", "B", "C", "V3", "C"]));
        assert_eq!(super::chorus_after_each(&l(&["V1", "V2"])), l(&["V1", "V2"]), "no chorus: as written");
    }
}

#[cfg(test)]
mod uneven_tests {
    use super::*;

    fn doc(first: &str, second: &str) -> Vec<Lyric> {
        vec![Lyric { lang: "gaa".into(), body: first.into() }, Lyric { lang: "en".into(), body: second.into() }]
    }

    #[test]
    fn a_verse_only_the_translation_has_is_kept_in_its_place() {
        // the Ga has five verses, the English six (a hymnal's translation kept a verse)
        let ga: String = (1..=5).map(|v| format!("[V{v}]\nGa verse {v}\n\n")).collect();
        let en: String = (1..=6).map(|v| format!("[V{v}]\nEnglish verse {v}\n\n")).collect();
        let secs = compile(&doc(&ga, &en)).unwrap();
        assert_eq!(secs.iter().map(|s| s.label.as_str()).collect::<Vec<_>>(), vec!["V1", "V2", "V3", "V4", "V5", "V6"]);
        let v6 = &secs[5];
        assert!(v6.segments.iter().all(|g| g.lang == "en") && !v6.segments.is_empty(), "verse 6 in English only");
        // a verse missing in the middle comes back where it belongs
        let secs = compile(&doc("[V1]\na\n\n[V2]\nb\n\n[V4]\nd", "[V1]\nA\n\n[V2]\nB\n\n[V3]\nC\n\n[V4]\nD")).unwrap();
        assert_eq!(secs.iter().map(|s| s.label.as_str()).collect::<Vec<_>>(), vec!["V1", "V2", "V3", "V4"]);
        // and it saves (this was refused before)
        let c = crate::db::open_memory().unwrap();
        let d = SongDoc { id: None, title: "PH 1".into(), author: None, copyright: None, ccli: None, numbers: vec![], lyrics: doc(&ga, &en), sequence: String::new(), lines_per_slide: None, key: None };
        let id = save(&c, &d).unwrap();
        assert!(load(&c, id).unwrap().lyrics[1].body.contains("English verse 6"));
        let slides = preview(&d, 2).unwrap();
        assert_eq!(slides.len(), 6);
        assert!(slides[5].primary.is_empty() && slides[5].second == vec!["English verse 6".to_string()]);
    }
}

/// A hymn number at the start of a title: "MHB 1, ENG&FANTE" → ("MHB", "1"); "CAN 727" →
/// ("CAN", "727"). None for an ordinary title ("Amazing Grace").
pub fn number_in_title(title: &str) -> Option<(String, String)> {
    let t = title.trim();
    let book: String = t.chars().take_while(|c| c.is_ascii_alphabetic()).collect();
    if !(2..=8).contains(&book.len()) || book.chars().any(|c| c.is_ascii_lowercase()) {
        return None;
    }
    let rest = t[book.len()..].trim_start_matches([' ', '.']);
    let no: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
    if no.is_empty() || !no.chars().next().unwrap().is_ascii_digit() {
        return None;
    }
    Some((book, no))
}

/// The title without its leading number ("MHB 1, ENG&FANTE" after "MHB 1" → "ENG&FANTE");
/// a title that is only its number gives "".
pub fn title_after_number(title: &str, number: &str) -> String {
    let t = title.trim();
    let n = number.trim();
    if n.is_empty() {
        return t.to_string();
    }
    let squash = |s: &str| s.to_lowercase().replace([' ', '.'], "");
    // match "MHB 1" against "MHB1", "MHB. 1"…, then cut that much of the title
    let mut cut = None;
    for (i, _) in t.char_indices().chain(std::iter::once((t.len(), ' '))) {
        if squash(&t[..i]) == squash(n) {
            cut = Some(i);
        }
    }
    match cut {
        // not if the number runs on ("MHB 10" is not "MHB 1")
        Some(i) if !t[i..].starts_with(|c: char| c.is_ascii_alphanumeric()) => t[i..].trim_start_matches([' ', ',', ':', '-', '–', '—', '·', '.']).trim().to_string(),
        _ => t.to_string(),
    }
}

/// The title slide's lines from a theme's pattern ("{number} · {title}\n{author}"). A detail
/// the song lacks goes with its separator; a line left empty goes. Details: number ("MHB 422"),
/// hymnal ("MHB"), no ("422"), title, author, copyright, ccli, key.
pub fn fill_title(pattern: &str, fields: &std::collections::HashMap<&str, String>) -> Vec<String> {
    const SEP: &[char] = &[' ', '·', '-', '–', '—', ',', '|', ':', '/'];
    let mut out = Vec::new();
    for line in pattern.lines() {
        // the line as text and {tokens}
        let mut parts: Vec<(bool, String)> = Vec::new();
        let mut rest = line;
        while let Some(i) = rest.find('{') {
            match rest[i..].find('}') {
                Some(j) => {
                    parts.push((false, rest[..i].to_string()));
                    parts.push((true, rest[i + 1..i + j].trim().to_lowercase()));
                    rest = &rest[i + j + 1..];
                }
                None => break,
            }
        }
        parts.push((false, rest.to_string()));
        // fill; an empty detail takes the separator before it (or, first, the one after)
        let mut vals: Vec<Option<String>> = parts.iter().map(|(tok, t)| if *tok { Some(fields.get(t.as_str()).cloned().unwrap_or_default()) } else { None }).collect();
        let mut texts: Vec<String> = parts.iter().map(|(_, t)| t.clone()).collect();
        let mut seen_value = false;
        for k in 0..parts.len() {
            if let Some(v) = &vals[k] {
                if v.trim().is_empty() {
                    let only_sep = |s: &str| s.chars().all(|c| SEP.contains(&c));
                    if seen_value && k > 0 && only_sep(&texts[k - 1]) {
                        texts[k - 1].clear();
                    } else if k + 1 < parts.len() && only_sep(&texts[k + 1]) {
                        texts[k + 1].clear();
                    }
                } else {
                    seen_value = true;
                }
            }
        }
        let mut l = String::new();
        for k in 0..parts.len() {
            match vals[k].take() {
                Some(v) => l.push_str(v.trim()),
                None => l.push_str(&texts[k]),
            }
        }
        let l = l.trim_matches(SEP).trim().to_string();
        if !l.is_empty() {
            out.push(l);
        }
    }
    out
}

#[cfg(test)]
mod title_tests {
    use super::fill_title;
    use std::collections::HashMap;

    fn f(pairs: &[(&'static str, &str)]) -> HashMap<&'static str, String> {
        pairs.iter().map(|(k, v)| (*k, v.to_string())).collect()
    }

    #[test]
    fn a_theme_lays_out_its_title_slide() {
        let all = f(&[("number", "MHB 422"), ("hymnal", "MHB"), ("no", "422"), ("title", "Blessed Assurance"), ("author", "Fanny J. Crosby"), ("key", "D")]);
        assert_eq!(fill_title("{number} · {title}\n{author}", &all), vec!["MHB 422 · Blessed Assurance", "Fanny J. Crosby"]);
        assert_eq!(fill_title("Hymn {no}\n{title}\nWords: {author} | Key {key}", &all), vec!["Hymn 422", "Blessed Assurance", "Words: Fanny J. Crosby | Key D"]);
        // a song without a number or author: no stray separators, no empty lines
        let few = f(&[("title", "Amazing Grace")]);
        assert_eq!(fill_title("{number} · {title}\n{author}", &few), vec!["Amazing Grace"]);
        assert_eq!(fill_title("{title} - {author}", &few), vec!["Amazing Grace"]);
        assert_eq!(fill_title("{title}\n{copyright}", &few), vec!["Amazing Grace"]);
    }

    #[test]
    fn numbers_in_titles() {
        use super::{number_in_title, title_after_number};
        assert_eq!(number_in_title("MHB 1, ENG&FANTE"), Some(("MHB".into(), "1".into())));
        assert_eq!(number_in_title("CAN 727"), Some(("CAN".into(), "727".into())));
        assert_eq!(number_in_title("Amazing Grace"), None);
        assert_eq!(number_in_title("Blessed Assurance"), None);
        assert_eq!(title_after_number("MHB 1, ENG&FANTE", "MHB 1"), "ENG&FANTE");
        assert_eq!(title_after_number("MHB 10, ENG&FANTE", "MHB 1"), "MHB 10, ENG&FANTE", "10 is not 1");
        assert_eq!(title_after_number("CAN 727", "CAN 727"), "");
        assert_eq!(title_after_number("Blessed Assurance", "MHB 422"), "Blessed Assurance");
        // a number pattern on a title that starts with it: the number shows, once
        let f = |t: &str, n: &str| -> HashMap<&'static str, String> { [("number", n.to_string()), ("title", title_after_number(t, n))].into_iter().collect() };
        assert_eq!(fill_title("{number}", &f("MHB 1, ENG&FANTE", "MHB 1")), vec!["MHB 1"]);
        assert_eq!(fill_title("{number} · {title}", &f("MHB 1, ENG&FANTE", "MHB 1")), vec!["MHB 1 · ENG&FANTE"]);
        assert_eq!(fill_title("{number} · {title}", &f("CAN 727", "CAN 727")), vec!["CAN 727"]);
    }
}

#[cfg(test)]
mod repeat_tests {
    use super::*;

    fn doc(bodies: &[(&str, &str)], seq: &str) -> SongDoc {
        SongDoc {
            id: None,
            title: "Song".into(),
            author: None,
            copyright: None,
            ccli: None,
            numbers: vec![],
            lyrics: bodies.iter().map(|(l, b)| Lyric { lang: (*l).into(), body: (*b).into() }).collect(),
            sequence: seq.into(),
            lines_per_slide: None,
            key: None,
        }
    }

    #[test]
    fn a_chorus_typed_after_every_verse_saves_as_a_play_order() {
        let c = crate::db::open_memory().unwrap();
        let d = doc(
            &[
                ("en", "[V1]\nOne\n\n[C]\nSing\n\n[V2]\nTwo\n\n[C]\nSing\n"),
                ("tw", "[V1]\nBaako\n\n[C]\nTo dwom\n\n[V2]\nMmienu\n\n[C]\nTo dwom\n"),
            ],
            "",
        );
        assert!(preview(&d, 2).is_ok(), "it used to be refused: [C] appears twice");
        let id = save(&c, &d).unwrap();
        let back = load(&c, id).unwrap();
        assert_eq!(back.lyrics[0].body.matches("[C]").count(), 1);
        assert_eq!(back.lyrics[1].body.matches("[C]").count(), 1);
        assert_eq!(back.sequence, "V1 C V2 C");
        let labels: Vec<String> = preview(&back, 2).unwrap().iter().map(|s| s.label.clone()).collect();
        assert_eq!(labels.iter().filter(|l| l.starts_with('C')).count(), 2, "the chorus still shows twice: {labels:?}");
        // and it saves again unchanged
        assert_eq!(save(&c, &back).unwrap(), id);
    }

    #[test]
    fn a_verse_over_two_slides_is_joined_and_other_words_get_their_own_label() {
        let d = doc(&[("en", "[V1]\nA\nB\n\n[V1]\nC\nD\n\n[C]\nX\n\n[V2]\nE\n\n[C]\nY\n")], "");
        let (l, order) = tidy_repeats(&d.lyrics).unwrap();
        assert_eq!(l[0].body, "[V1]\nA\nB\nC\nD\n\n[C]\nX\n\n[V2]\nE\n\n[C2]\nY\n");
        assert_eq!(order, None, "written order is enough");
        assert!(tidy_repeats(&doc(&[("en", "[V1]\nA\n\n[C]\nX\n")], "").lyrics).is_none(), "nothing twice: left as typed");
    }

    #[test]
    fn a_song_with_only_a_title_opens_for_typing() {
        let c = crate::db::open_memory().unwrap();
        c.execute("INSERT INTO song (id, title) VALUES (3, 'Title only')", []).unwrap();
        let d = load(&c, 3).unwrap();
        assert_eq!(d.lyrics.len(), 1, "the editor needs a language to show");
    }

    #[test]
    fn a_song_kept_only_as_slides_opens_with_its_words() {
        let c = crate::db::open_memory().unwrap();
        c.execute("INSERT INTO song (id, title) VALUES (9, 'Slides only')", []).unwrap();
        for (i, (label, en, tw)) in [("V1", "One", "Baako"), ("C", "Sing", "To")].iter().enumerate() {
            c.execute("INSERT INTO song_section (song_id, label, idx) VALUES (9, ?1, ?2)", params![label, i as i64]).unwrap();
            let sid = c.last_insert_rowid();
            c.execute("INSERT INTO song_segment (section_id, lang, idx, text, align_key) VALUES (?1, 'en', 0, ?2, 0), (?1, 'tw', 0, ?3, 0)", params![sid, en, tw]).unwrap();
        }
        let d = load(&c, 9).unwrap();
        assert_eq!(d.lyrics.len(), 2);
        assert_eq!(d.lyrics[0].body, "[V1]\nOne\n\n[C]\nSing\n");
        assert_eq!(d.lyrics[1].body, "[V1]\nBaako\n\n[C]\nTo\n");
        save(&c, &d).unwrap();
    }

    #[test]
    fn an_imported_song_with_repeats_opens_and_saves() {
        let c = crate::db::open_memory().unwrap();
        // as the EasyWorship import writes it: the sections and lyrics with the repeats
        c.execute("INSERT INTO song (id, title, default_sequence) VALUES (7, 'Imported', 'V1 C V2 C')", []).unwrap();
        c.execute("INSERT INTO song_lyric (song_id, lang, body) VALUES (7, 'en', '[V1]\nOne\n\n[C]\nSing\n\n[V2]\nTwo\n\n[C]\nSing')", []).unwrap();
        for (i, l) in ["V1", "C", "V2", "C"].iter().enumerate() {
            c.execute("INSERT INTO song_section (song_id, label, idx) VALUES (7, ?1, ?2)", params![l, i as i64]).unwrap();
        }
        let d = load(&c, 7).unwrap();
        assert_eq!(d.sequence, "V1 C V2 C");
        let mut edited = d.clone();
        edited.lyrics[0].body = edited.lyrics[0].body.replace("Two", "Two, changed");
        save(&c, &edited).unwrap();
        assert!(load(&c, 7).unwrap().lyrics[0].body.contains("Two, changed"));
    }
}

#[cfg(test)]
mod plain_part_tests {
    use super::*;

    #[test]
    fn words_with_no_label_are_a_plain_part_not_a_verse() {
        let c = crate::db::open_memory().unwrap();
        let d = SongDoc {
            id: None,
            title: "Venite".into(),
            author: None,
            copyright: None,
            ccli: None,
            numbers: vec![],
            lyrics: vec![Lyric { lang: "en".into(), body: "O come, let us sing unto the Lord\nLet us heartily rejoice".into() }],
            sequence: String::new(),
            lines_per_slide: None,
            key: None,
        };
        assert!(preview(&d, 2).unwrap().iter().all(|s| s.label == "P1"));
        let id = save(&c, &d).unwrap();
        let label: String = c.query_row("SELECT label FROM song_section WHERE song_id = ?1", [id], |r| r.get(0)).unwrap();
        assert_eq!(label, "P1");
        // [Part 2] is a plain part too; verses stay verses
        let p = parse_body("[Part 1]\nA\n[Part 2]\nB\n[Verse 1]\nC");
        assert_eq!(p.iter().map(|s| s.label.as_str()).collect::<Vec<_>>(), vec!["P1", "P2", "V1"]);
    }
}
