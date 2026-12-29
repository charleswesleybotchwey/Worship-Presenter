//! Everything that reads what people type, or files they bring, must give an answer or an
//! error, never stop: odd letters (Twi, Ga, emoji), halves of files, wrong brackets.

use std::collections::BTreeMap;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::{LazyLock, Mutex};
use wp_core::*;

static WHERE: LazyLock<Mutex<String>> = LazyLock::new(Default::default);

struct Dice(u64);
impl Dice {
    fn next(&mut self) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as usize
    }
    fn text(&mut self, parts: &[&str], most: usize) -> String {
        (0..self.next() % most + 1).map(|_| parts[self.next() % parts.len()]).collect()
    }
}

const PARTS: &[&str] = &[
    "ɛ", "ɔ", "Ɛ", "Ɔ", "ŋ", "é", "ǐ", "\u{301}", "\u{feff}", "\u{200b}", "😀", "ß", "İ", "日", "ﬁ", "“", "’", "–", "a", "Z", "MHB ", "John ", "1 ", "3:16", "16-18", "-", ":", ".", ",", ";", "0", "99999999999999999999", "\n", "\r\n", "\t", " ", "  ", "[", "]", "[Am]", "[G/B", "{", "}", "{{", "}}", "{title: x}", "{soc}", "(", ")", "(x2)", "\"", "'", "\\", "\\par", "\\u603?", "\\'e", "\\'", "\\uc1 ", "\\u-", "<", ">", "<b>", "</b>", "<verse name=\"v1\">", "<lyrics>", "<lines>", "&amp;", "&", "&#x1F600;", "#", "*", "|", "/", "Verse 1", "Chorus", "Verse", "V1", "Twi", "=", "%", "_", "NEAR", "OR ", "AND", "^", "+", "https://", "docs.google.com/spreadsheets/d/", "am", "pm", "5:00", "2026-13-45", "Ps", "Nnwom ", "Yohane ", "Ama", "Jesus ",
];

#[test]
fn odd_text_never_stops_the_app() {
    std::panic::set_hook(Box::new(|i| *WHERE.lock().unwrap() = format!("{} {}", i.location().unwrap(), i.payload().downcast_ref::<String>().cloned().unwrap_or_default())));
    let conn = db::open_memory().unwrap();
    for (title, words) in [("MHB 1 Ɛyɛ Nyame", "Verse 1\nƐyɛ Nyame a ɔdɔ yɛn\nŊmɛnɛ gbi nɛɛ\n\nChorus\nJesus is Lord 😀"), ("Jesus, 100% İ_x", "Yesu ne me gyefo\u{301}ɔ")] {
        songs::save(&conn, &import::songfiles::parse_plain(words, title).unwrap()).unwrap();
    }
    let aliases = reference::english_aliases();
    let mut bad: BTreeMap<String, String> = BTreeMap::new();
    let mut d = Dice(0x9E3779B97F4A7C15);
    let rounds = std::env::var("ODD_ROUNDS").ok().and_then(|n| n.parse().ok()).unwrap_or(1500);
    for _ in 0..rounds {
        let t = d.text(PARTS, 14);
        let u = d.text(PARTS, 5);
        let fields = std::collections::HashMap::from([("title", u.clone())]);
        let mut go = |name: &str, f: &mut dyn FnMut()| {
            if catch_unwind(AssertUnwindSafe(f)).is_err() {
                bad.entry(format!("{name} at {}", WHERE.lock().unwrap().split(' ').next().unwrap_or(""))).or_insert_with(|| format!("{t:?} / {u:?}: {}", WHERE.lock().unwrap()));
            }
        };
        go("length", &mut || { cues::parse_length(&t); });
        go("clock", &mut || { cues::parse_clock(&t, 0, 0); });
        go("blanks", &mut || drop(cues::blanks(&t)));
        go("fill", &mut || drop(cues::fill(&t, &[(u.clone(), t.clone())])));
        go("references_in", &mut || drop(outline::references_in(&t, &aliases)));
        go("date", &mut || { lectionary::parse_date(&t); });
        go("reference", &mut || drop(reference::parse(&t, &aliases)));
        go("abbreviated", &mut || drop(reference::abbreviated(&t, 43)));
        go("distance", &mut || { search::distance(&t, &u); });
        go("phrase", &mut || { search::has_phrase(&t, &u); });
        go("rank", &mut || { search::rank_text(&t, &u); });
        go("clean", &mut || drop(text::clean(&t)));
        go("fold", &mut || drop(text::fold(&t)));
        go("strip_rich", &mut || drop(text::strip_rich(&t)));
        go("is_chord", &mut || { chords::is_chord(&t); });
        go("split_line", &mut || drop(chords::split_line(&t)));
        go("section_name", &mut || drop(song_export::section_name(&t)));
        go("file_name", &mut || drop(song_export::file_name(&t)));
        go("speech", &mut || drop(speech_ref::find(&t, &aliases)));
        go("slugify", &mut || drop(profiles::slugify(&t)));
        go("hymnary", &mut || drop(lyrics_online::hymnary_results(&t)));
        go("hymnary words", &mut || drop(lyrics_online::hymnary_words(&t)));
        go("lrclib", &mut || drop(lyrics_online::lrclib_results(&t)));
        go("to_song_body", &mut || drop(lyrics_online::to_song_body(&t)));
        go("table", &mut || drop(table::read(t.as_bytes())));
        go("address", &mut || drop(table::address(&t)));
        go("parse_body", &mut || drop(songs::parse_body(&t)));
        go("strip_title", &mut || drop(songs::strip_title(&t)));
        go("number_in_title", &mut || drop(songs::number_in_title(&t)));
        go("title_after_number", &mut || drop(songs::title_after_number(&t, &u)));
        go("fill_title", &mut || drop(songs::fill_title(&t, &fields)));
        go("bibleshow", &mut || drop(import::bibleshow::convert_markup(&t)));
        go("jet text", &mut || drop(jet::decode_text(t.as_bytes())));
        go("openlyrics", &mut || drop(import::songfiles::parse_openlyrics(&t)));
        go("opensong", &mut || drop(import::songfiles::parse_opensong(&format!("<song><title>a</title><lyrics>{t}</lyrics></song>"))));
        go("rtf", &mut || drop(import::songfiles::rtf_text(&t)));
        go("ew rtf", &mut || drop(import::ew_songs::parse_rtf(&format!("{{\\rtf1 {t}"))));
        go("songselect", &mut || drop(import::songfiles::parse_songselect_txt(&t)));
        go("usr", &mut || drop(import::songfiles::parse_usr(&t)));
        go("chordpro", &mut || drop(import::songfiles::parse_chordpro(&t, &u)));
        go("plain", &mut || drop(import::songfiles::parse_plain(&t, &u)));
        go("vpl", &mut || drop(import::vpl::parse(&t)));
        go("vpl offers", &mut || drop(import::vpl::catalogue(&t)));
        go("short_label", &mut || drop(import::ew_songs::short_label(&t)));
        go("lang tag", &mut || { import::ew_songs::lang_from_tag(&t); });
        // typed into the search boxes
        go("search_songs", &mut || { library::search_songs(&conn, &t, 20).map_err(|e| panic!("query error {e}")).ok(); });
        go("quick_song", &mut || { library::quick_song(&conn, &t).map_err(|e| panic!("query error {e}")).ok(); });
        go("lookup", &mut || drop(library::lookup(&conn, &t, &["WEB"])));
        go("spelling", &mut || drop(spelling::check(&conn, "tw", &t)));
        go("quote", &mut || drop(speech_quote::find(&conn, &["WEB".into()], &t)));
        go("find and replace", &mut || drop(find_replace::plan(&conn, &t, &u, &serde_json::from_value(serde_json::json!({ "match_case": false, "whole_words": false, "in_words": true, "in_titles": true })).unwrap())));
        go("find one letter", &mut || drop(find_replace::plan(&conn, t.split_at(t.chars().next().map_or(0, char::len_utf8)).0, &u, &serde_json::from_value(serde_json::json!({ "match_case": false, "whole_words": false, "in_words": true, "in_titles": true })).unwrap())));
        // files that are not what they say
        let mut b = t.clone().into_bytes();
        b.extend((0..d.next() % 60).map(|_| d.next() as u8));
        for head in [&b""[..], b"PK\x03\x04", b"\x00\x01\x00\x00Standard Jet DB\x00", b"SQLite format 3\x00", b"\xff\xfe", b"{\\rtf1"] {
            let x = [head, &b[..]].concat();
            go("table bytes", &mut || drop(table::read(&x)));
            go("jet bytes", &mut || drop(jet::decode_text(&x)));
            go("ewtx", &mut || drop(import::foreign_themes::read_ewtx(&x)));
            go("pro", &mut || drop(import::foreign_themes::read_pro_theme(&x)));
            go("pro file", &mut || drop(import::foreign_themes::read_pro_theme_file("x", &x, &BTreeMap::new())));
            go("vpl text", &mut || drop(import::vpl::text_of(&x)));
        }
    }
    let _ = std::panic::take_hook();
    assert!(bad.is_empty(), "{:#?}", bad);
}
