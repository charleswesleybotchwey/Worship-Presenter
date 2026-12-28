//! Reads a list from a spreadsheet: an Excel workbook (.xlsx), or CSV as Google Sheets and
//! most programs write it. Only the words are read: no formulas run, no links followed.

use crate::{Error, Result};
use std::io::Read;

/// Enough for any church's list; a larger sheet is cut here.
const ROWS: usize = 2000;
const COLUMNS: usize = 40;

fn bad(s: &str) -> Error {
    Error::Format("The list".into(), "spreadsheet", s.into())
}

/// The cells of the first sheet with anything in it, row by row, all rows equally long.
pub fn read(bytes: &[u8]) -> Result<Vec<Vec<String>>> {
    let mut rows = if bytes.starts_with(b"PK\x03\x04") {
        workbook(bytes)?
    } else if bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0]) {
        return Err(bad("This is an old Excel file (.xls). Open it in Excel and save it as .xlsx."));
    } else {
        let text = match std::str::from_utf8(bytes) {
            Ok(t) => t.trim_start_matches('\u{feff}').to_string(),
            // Excel's plain CSV is in Windows' own letters, not UTF-8
            Err(_) => bytes.iter().map(|b| windows_1252(*b)).collect(),
        };
        let head = text.trim_start().get(..200).unwrap_or(text.trim_start()).to_ascii_lowercase();
        if head.starts_with("<!doctype html") || head.starts_with("<html") {
            return Err(bad("That address opens a web page, not a sheet. In Google Sheets press Share, choose “Anyone with the link”, and copy the link again."));
        }
        csv(&text)
    };
    for r in &mut rows {
        r.truncate(COLUMNS);
        for c in r.iter_mut() {
            *c = c.split_whitespace().collect::<Vec<_>>().join(" ");
        }
    }
    rows.retain(|r| r.iter().any(|c| !c.is_empty()));
    rows.truncate(ROWS);
    let wide = rows.iter().map(|r| r.iter().rposition(|c| !c.is_empty()).map_or(0, |i| i + 1)).max().unwrap_or(0);
    if wide == 0 {
        return Err(bad("There is nothing in that sheet."));
    }
    rows.iter_mut().for_each(|r| r.resize(wide, String::new()));
    Ok(rows)
}

/// The address a sheet's words come from: a link copied from Google Sheets becomes its CSV.
pub fn address(link: &str) -> Result<String> {
    let link = link.trim();
    let rest = link.strip_prefix("https://").ok_or_else(|| bad("Paste the whole link of the sheet; it starts with https://"))?;
    let Some(rest) = rest.strip_prefix("docs.google.com/spreadsheets/") else { return Ok(link.to_string()) };
    let id = |s: &str| s.split(['/', '?', '#', '&']).next().unwrap_or_default().to_string();
    let gid = link.split(['?', '&', '#']).find_map(|p| p.strip_prefix("gid=")).map(|g| g.chars().take_while(|c| c.is_ascii_digit()).collect::<String>()).filter(|g| !g.is_empty());
    // "Publish to the web"
    if let Some(p) = rest.strip_prefix("d/e/") {
        return Ok(format!("https://docs.google.com/spreadsheets/d/e/{}/pub?output=csv{}", id(p), gid.map(|g| format!("&gid={g}&single=true")).unwrap_or_default()));
    }
    let key = rest.split("d/").nth(1).map(id).filter(|k| k.len() > 10).ok_or_else(|| bad("That is not the link of one sheet. Open the sheet and copy its link."))?;
    Ok(format!("https://docs.google.com/spreadsheets/d/{key}/export?format=csv{}", gid.map(|g| format!("&gid={g}")).unwrap_or_default()))
}

fn windows_1252(b: u8) -> char {
    const HIGH: [char; 32] = ['€', ' ', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', ' ', 'Ž', ' ', ' ', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', ' ', 'ž', 'Ÿ'];
    if (0x80..0xA0).contains(&b) { HIGH[(b - 0x80) as usize] } else { b as char }
}

/// CSV with commas, semicolons or tabs (whichever the first line has most of), and quotes.
fn csv(text: &str) -> Vec<Vec<String>> {
    let first = text.lines().find(|l| !l.trim().is_empty()).unwrap_or_default();
    let by = [',', ';', '\t'].into_iter().max_by_key(|c| (first.matches(*c).count(), *c == ',')).unwrap_or(',');
    let (mut rows, mut row, mut cell, mut quoted) = (vec![], vec![], String::new(), false);
    let mut it = text.chars().peekable();
    while let Some(c) = it.next() {
        match c {
            '"' if quoted && it.peek() == Some(&'"') => {
                cell.push('"');
                it.next();
            }
            '"' if quoted => quoted = false,
            '"' if cell.trim().is_empty() => (cell, quoted) = (String::new(), true),
            c if c == by && !quoted => row.push(std::mem::take(&mut cell)),
            '\n' if !quoted => {
                row.push(std::mem::take(&mut cell));
                rows.push(std::mem::take(&mut row));
                if rows.len() > ROWS * 2 {
                    return rows;
                }
            }
            '\r' if !quoted => {}
            c => cell.push(c),
        }
    }
    row.push(cell);
    rows.push(row);
    rows
}

fn part(zip: &mut zip::ZipArchive<std::io::Cursor<&[u8]>>, name: &str) -> Option<String> {
    // never more than 40 MB unpacked: a damaged or hostile file cannot fill the memory
    let mut s = String::new();
    zip.by_name(name).ok()?.take(40 << 20).read_to_string(&mut s).ok()?;
    Some(s)
}

/// The words of a node: its <t> parts, without the reading aids some languages carry.
fn words(n: roxmltree::Node) -> String {
    n.descendants().filter(|x| x.tag_name().name() == "t" && !x.ancestors().any(|a| a.tag_name().name() == "rPh")).filter_map(|x| x.text()).collect()
}

/// "BC12" → 54 (the column, from 0).
fn column(cell: &str) -> usize {
    cell.bytes().take_while(|b| b.is_ascii_alphabetic()).fold(0usize, |n, b| n.saturating_mul(26).saturating_add((b.to_ascii_uppercase() - b'A') as usize + 1)).saturating_sub(1)
}

fn workbook(bytes: &[u8]) -> Result<Vec<Vec<String>>> {
    let not = || bad("This file could not be read as an Excel workbook (.xlsx).");
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|_| not())?;
    let shared: Vec<String> = match part(&mut zip, "xl/sharedStrings.xml") {
        Some(x) => roxmltree::Document::parse(&x).map_err(|_| not())?.root_element().children().filter(|n| n.tag_name().name() == "si").map(words).collect(),
        None => vec![],
    };
    // the sheets in the order of their tabs
    let mut sheets: Vec<String> = vec![];
    if let (Some(book), Some(rels)) = (part(&mut zip, "xl/workbook.xml"), part(&mut zip, "xl/_rels/workbook.xml.rels")) {
        let (book, rels) = (roxmltree::Document::parse(&book).map_err(|_| not())?, roxmltree::Document::parse(&rels).map_err(|_| not())?);
        for s in book.descendants().filter(|n| n.tag_name().name() == "sheet" && !matches!(n.attribute("state"), Some("hidden" | "veryHidden"))) {
            let id = s.attributes().find(|a| a.name() == "id" && a.namespace().is_some()).map(|a| a.value());
            if let Some(t) = rels.descendants().find(|r| r.attribute("Id") == id && id.is_some()).and_then(|r| r.attribute("Target")) {
                sheets.push(if let Some(t) = t.strip_prefix('/') { t.to_string() } else { format!("xl/{t}") });
            }
        }
    }
    if sheets.is_empty() {
        sheets.push("xl/worksheets/sheet1.xml".into());
    }
    let mut found = false;
    for name in sheets {
        let Some(x) = part(&mut zip, &name) else { continue };
        let doc = roxmltree::Document::parse(&x).map_err(|_| not())?;
        found = true;
        let mut rows = vec![];
        for r in doc.descendants().filter(|n| n.tag_name().name() == "row").take(ROWS * 2) {
            let mut row: Vec<String> = vec![];
            for (i, c) in r.children().filter(|n| n.tag_name().name() == "c").enumerate() {
                let at = c.attribute("r").map_or(i, column);
                if at >= COLUMNS {
                    continue;
                }
                let v = c.children().find(|n| n.tag_name().name() == "v").and_then(|n| n.text()).unwrap_or_default();
                let said = match c.attribute("t") {
                    Some("s") => v.trim().parse::<usize>().ok().and_then(|i| shared.get(i)).cloned().unwrap_or_default(),
                    Some("inlineStr") => words(c),
                    Some("b") => if v == "1" { "TRUE" } else { "FALSE" }.into(),
                    Some("e") => String::new(),
                    Some("str" | "d") => v.to_string(),
                    // 12.0 is written 12, and 0.1+0.2 as people see it
                    _ => v.parse::<f64>().map_or_else(|_| v.to_string(), |n| format!("{}", (n * 1e9).round() / 1e9)),
                };
                if row.len() <= at {
                    row.resize(at + 1, String::new());
                }
                row[at] = said;
            }
            rows.push(row);
        }
        if rows.iter().flatten().any(|c| !c.trim().is_empty()) {
            return Ok(rows);
        }
    }
    if found { Ok(vec![]) } else { Err(not()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn csv_as_google_and_excel_write_it() {
        let r = read("\u{feff}Name,Role\r\n\"Ofori, Rev. K.\",Head Pastor\r\n\r\nAma \"\"Boateng,\"Leads the \"\"Shɔla\"\" choir\"\r\n".as_bytes()).unwrap();
        assert_eq!(r[0], ["Name", "Role"]);
        assert_eq!(r[1], ["Ofori, Rev. K.", "Head Pastor"]);
        assert_eq!(r[2][1], "Leads the \"Shɔla\" choir");
        assert_eq!(r.len(), 3);
        // semicolons, and Windows' own letters
        assert_eq!(read(b"Name;Role\nJos\xe9;Tenor \x96 choir\n").unwrap()[1], ["José", "Tenor – choir"]);
        assert!(read(b"<!DOCTYPE html><html>").unwrap_err().to_string().contains("Anyone with the link"));
        assert!(read(b" , \n").is_err());
    }

    #[test]
    fn an_excel_workbook() {
        let mut z = zip::ZipWriter::new(std::io::Cursor::new(vec![]));
        let o = zip::write::SimpleFileOptions::default();
        let mut add = |n: &str, s: &str| {
            z.start_file(n, o).unwrap();
            z.write_all(s.as_bytes()).unwrap();
        };
        add("xl/workbook.xml", r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Old" sheetId="1" state="hidden" r:id="rId1"/><sheet name="Team" sheetId="2" r:id="rId2"/></sheets></workbook>"#);
        add("xl/_rels/workbook.xml.rels", r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>"#);
        add("xl/sharedStrings.xml", r#"<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Name</t></si><si><r><t>Efua </t></r><r><t>Mensah</t></r></si></sst>"#);
        add("xl/worksheets/sheet1.xml", r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row><c t="inlineStr"><is><t>hidden</t></is></c></row></sheetData></worksheet>"#);
        add("xl/worksheets/sheet2.xml", r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Score</t></is></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="C3"><v>12.0</v></c></row></sheetData></worksheet>"#);
        let b = z.finish().unwrap().into_inner();
        assert_eq!(read(&b).unwrap(), vec![vec!["Name", "", "Score"], vec!["Efua Mensah", "", "12"]]);
        assert_eq!(column("BC12"), 54);
        assert!(read(b"PK\x03\x04 broken").is_err());
    }

    #[test]
    fn a_link_from_google_sheets() {
        let k = "1AbCdEfGhIjKlMnOpQrStUvWxYz";
        assert_eq!(address(&format!(" https://docs.google.com/spreadsheets/d/{k}/edit?gid=45#gid=45 ")).unwrap(), format!("https://docs.google.com/spreadsheets/d/{k}/export?format=csv&gid=45"));
        assert_eq!(address(&format!("https://docs.google.com/spreadsheets/u/1/d/{k}/edit?usp=sharing")).unwrap(), format!("https://docs.google.com/spreadsheets/d/{k}/export?format=csv"));
        assert_eq!(address("https://docs.google.com/spreadsheets/d/e/2PACX-abc/pubhtml").unwrap(), "https://docs.google.com/spreadsheets/d/e/2PACX-abc/pub?output=csv");
        assert_eq!(address("https://church.org/team.csv").unwrap(), "https://church.org/team.csv");
        assert!(address("http://church.org/team.csv").is_err());
        assert!(address("https://docs.google.com/spreadsheets/").is_err());
    }
}
