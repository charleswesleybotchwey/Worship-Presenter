//! Forgiving word search over the app's full-text indexes: a word typed with a slip
//! ("thousnad", "Yesu" typed "Yseu") is matched to the nearest words the library really
//! has, and a word still being typed matches the words it begins.

use crate::Result;
use rusqlite::Connection;

/// How far apart two words are: letters added, dropped, changed or swapped side by side.
pub fn distance(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let (n, m) = (a.len(), b.len());
    let mut d = vec![vec![0usize; m + 1]; n + 1];
    for (i, row) in d.iter_mut().enumerate() {
        row[0] = i;
    }
    for j in 0..=m {
        d[0][j] = j;
    }
    for i in 1..=n {
        for j in 1..=m {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            d[i][j] = (d[i - 1][j] + 1).min(d[i][j - 1] + 1).min(d[i - 1][j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                d[i][j] = d[i][j].min(d[i - 2][j - 2] + 1);
            }
        }
    }
    d[n][m]
}

/// The slips allowed in a word of this length: none in short words (they match too much).
pub fn allowed(len: usize) -> usize {
    match len {
        0..=3 => 0,
        4..=6 => 1,
        _ => 2,
    }
}

/// What a folded word may stand for in `table`'s index: itself (as the start of words) when
/// the index has words beginning with it; else the nearest real words, closest and most
/// used first. Empty: nothing near it.
pub fn words_for(conn: &Connection, table: &str, word: &str) -> Result<Vec<String>> {
    let vocab = format!("{table}_vocab");
    conn.execute_batch(&format!("CREATE VIRTUAL TABLE IF NOT EXISTS temp.{vocab} USING fts5vocab(main, {table}, row);"))?;
    let begins: bool = conn
        .query_row(&format!("SELECT EXISTS (SELECT 1 FROM temp.{vocab} WHERE term >= ?1 AND term < ?1 || char(1114111))"), [word], |r| r.get(0))
        .unwrap_or(false);
    if begins {
        return Ok(vec![word.to_string()]);
    }
    let len = word.chars().count();
    let most = allowed(len);
    if most == 0 {
        return Ok(vec![]);
    }
    // the first letter is seldom the slip; a swap of the first two is allowed for
    let first: Vec<String> = word.chars().take(2).map(|c| c.to_string()).collect();
    let mut st = conn.prepare(&format!(
        "SELECT term, doc FROM temp.{vocab} WHERE substr(term, 1, 1) IN (?1, ?2) AND length(term) BETWEEN ?3 AND ?4"
    ))?;
    let rows = st.query_map(rusqlite::params![first[0], first.get(1).unwrap_or(&first[0]), (len.saturating_sub(most)) as i64, (len + 12) as i64], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
    })?;
    let mut near: Vec<(usize, i64, String)> = vec![];
    for r in rows.flatten() {
        let (term, docs) = r;
        let whole = distance(word, &term);
        // a word still being typed: against the same length of the real word
        let start: String = term.chars().take(len).collect();
        let d = if term.chars().count() > len { whole.min(distance(word, &start)) } else { whole };
        if d <= most {
            near.push((d, -docs, term));
        }
    }
    near.sort();
    Ok(near.into_iter().take(6).map(|(_, _, t)| t).collect())
}

/// An FTS5 query: every typed word (or one of the words it may stand for) must be there,
/// a word at the end of a list matching the words it begins. Words with nothing near them
/// are left out while at least half the words remain. None: nothing to look for.
pub fn all_words(groups: &[Vec<String>]) -> Option<String> {
    let known: Vec<&Vec<String>> = groups.iter().filter(|g| !g.is_empty()).collect();
    if known.is_empty() || known.len() * 2 < groups.len() {
        return None;
    }
    Some(known.iter().map(|g| any_of(g)).collect::<Vec<_>>().join(" AND "))
}

/// An FTS5 query: any of the typed words.
pub fn any_word(groups: &[Vec<String>]) -> Option<String> {
    let known: Vec<String> = groups.iter().filter(|g| !g.is_empty()).map(|g| any_of(g)).collect();
    (!known.is_empty()).then(|| known.join(" OR "))
}

fn any_of(g: &[String]) -> String {
    let alts: Vec<String> = g.iter().map(|w| format!("\"{}\"*", w.replace('"', ""))).collect();
    if alts.len() == 1 {
        alts[0].clone()
    } else {
        format!("({})", alts.join(" OR "))
    }
}

/// Whether `phrase` starts `text` or stands in it as whole words (both folded).
pub fn has_phrase(text: &str, phrase: &str) -> bool {
    !phrase.is_empty() && (text == phrase || text.starts_with(&format!("{phrase} ")) || text.contains(&format!(" {phrase} ")) || text.ends_with(&format!(" {phrase}")))
}

/// How well a short text (a media title, its tags and file name) answers what was typed:
/// None when some typed word is in none of its words. Lower is better: 0 the text begins
/// with what was typed, 1 the words as a phrase, 2 every word begins a word of the text,
/// 3 with slips allowed.
pub fn rank_text(text: &str, typed: &str) -> Option<u8> {
    let t = crate::text::fold(&text.replace(['_', '-', '.', '/', '\\'], " "));
    let q = crate::text::fold(typed);
    if q.is_empty() {
        return Some(0);
    }
    if t.starts_with(&q) {
        return Some(0);
    }
    if has_phrase(&t, &q) {
        return Some(1);
    }
    let words: Vec<&str> = t.split_whitespace().collect();
    let mut slips = false;
    for w in q.split_whitespace() {
        if words.iter().any(|x| x.starts_with(w)) {
            continue;
        }
        let most = allowed(w.chars().count());
        let near = most > 0
            && words.iter().any(|x| {
                let start: String = x.chars().take(w.chars().count()).collect();
                distance(w, x).min(distance(w, &start)) <= most
            });
        if !near {
            return None;
        }
        slips = true;
    }
    Some(if slips { 3 } else { 2 })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slips_are_counted() {
        assert_eq!(distance("thousand", "thousnad"), 1, "two letters swapped");
        assert_eq!(distance("grace", "grase"), 1);
        assert_eq!(distance("redeemer", "redemer"), 1);
        assert_eq!(distance("yesu", "yseu"), 1);
        assert_eq!(distance("abc", "xyz"), 3);
    }

    #[test]
    fn words_are_matched_to_the_library() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            "CREATE VIRTUAL TABLE f USING fts5(a, content='', contentless_delete=1);
             INSERT INTO f (rowid, a) VALUES (1, 'o for a thousand tongues to sing'), (2, 'amazing grace how sweet the sound'), (3, 'thou art worthy');",
        )
        .unwrap();
        assert_eq!(words_for(&c, "f", "thou").unwrap(), vec!["thou"], "a word being typed stays as typed");
        assert_eq!(words_for(&c, "f", "thousnad").unwrap(), vec!["thousand"]);
        assert_eq!(words_for(&c, "f", "amzing").unwrap(), vec!["amazing"]);
        assert_eq!(words_for(&c, "f", "gracf").unwrap(), vec!["grace"]);
        assert_eq!(words_for(&c, "f", "tonges").unwrap(), vec!["tongues"], "a word half typed with a slip");
        assert!(words_for(&c, "f", "zzz").unwrap().is_empty());
        assert!(words_for(&c, "f", "xyzzyq").unwrap().is_empty());
        let q = all_words(&[vec!["thousand".into()], vec!["tongues".into(), "tongs".into()]]).unwrap();
        assert_eq!(q, "\"thousand\"* AND (\"tongues\"* OR \"tongs\"*)");
        assert_eq!(all_words(&[vec![], vec![], vec!["x".into()]]), None, "most words unknown: nothing");
    }

    #[test]
    fn short_texts_are_ranked() {
        assert_eq!(rank_text("Easter sunrise loop", "easter"), Some(0));
        assert_eq!(rank_text("Easter sunrise loop", "sunrise loop"), Some(1));
        assert_eq!(rank_text("Easter sunrise loop", "loop east"), Some(2), "any order, half typed");
        assert_eq!(rank_text("Easter sunrise loop", "sunrse"), Some(3), "a slip");
        assert_eq!(rank_text("church_logo-2024.png", "logo 2024"), Some(1), "the file name's parts");
        assert_eq!(rank_text("Ɔdɔ Kronkron", "odo"), Some(0), "folded");
        assert_eq!(rank_text("Easter sunrise loop", "christmas"), None);
    }

    #[test]
    fn phrases_stand_as_whole_words() {
        assert!(has_phrase("o for a thousand tongues", "o for a"));
        assert!(has_phrase("o for a thousand tongues", "thousand tongues"));
        assert!(!has_phrase("o for a thousand tongues", "thousand tongue"));
    }
}
