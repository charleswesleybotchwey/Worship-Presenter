//! Planning Center Services: a service plan into the service order (as ProPresenter's
//! Planning Center link). The app fetches the plan with the church's own Personal Access
//! Token; this module reads Planning Center's answers and matches the songs to the
//! library (by CCLI number, then by title).

use crate::reference;
use crate::text::fold;
use crate::Result;
use rusqlite::{params, Connection};
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Choice {
    pub id: String,
    pub name: String,
    /// Plans: the date as Planning Center writes it ("Sunday, 6 December 2026").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub when: Option<String>,
}

/// What one line of the plan becomes in the service order.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PlanItem {
    /// A song found in the library.
    Song { song_id: i64, title: String },
    /// A song the library does not have: a heading saying so, to add it before the service.
    Missing { title: String },
    /// A reading Planning Center names by reference ("Scripture: John 3:16-18").
    Scripture { reference: String },
    /// Headers and other items (welcome, sermon, offering) as headings.
    Header { title: String },
}

fn list(json: &serde_json::Value, name: impl Fn(&serde_json::Value) -> String, when: impl Fn(&serde_json::Value) -> Option<String>) -> Vec<Choice> {
    json["data"].as_array().map(|a| a.iter().filter_map(|d| Some(Choice { id: d["id"].as_str()?.to_string(), name: name(&d["attributes"]), when: when(&d["attributes"]) })).collect()).unwrap_or_default()
}

/// GET /services/v2/service_types
pub fn service_types(json: &serde_json::Value) -> Vec<Choice> {
    list(json, |a| a["name"].as_str().unwrap_or("Service").to_string(), |_| None)
}

/// GET /services/v2/service_types/{id}/plans
pub fn plans(json: &serde_json::Value) -> Vec<Choice> {
    list(
        json,
        |a| {
            let t = a["title"].as_str().unwrap_or("").trim();
            let s = a["series_title"].as_str().unwrap_or("").trim();
            match (t.is_empty(), s.is_empty()) {
                (false, _) => t.to_string(),
                (true, false) => s.to_string(),
                _ => a["dates"].as_str().unwrap_or("Plan").to_string(),
            }
        },
        |a| a["dates"].as_str().map(str::to_string),
    )
}

fn find_song(conn: &Connection, title: &str, ccli: Option<&str>) -> Option<(i64, String)> {
    if let Some(c) = ccli.map(str::trim).filter(|c| !c.is_empty()) {
        if let Ok(hit) = conn.query_row("SELECT id, title FROM song WHERE trim(ccli) = ?1 ORDER BY id LIMIT 1", params![c], |r| Ok((r.get(0)?, r.get(1)?))) {
            return Some(hit);
        }
    }
    let want = fold(title);
    if want.is_empty() {
        return None;
    }
    let mut st = conn.prepare("SELECT id, title FROM song ORDER BY id").ok()?;
    let rows: Vec<(i64, String)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).ok()?.filter_map(|r| r.ok()).collect();
    // the same title, or the library's title with its hymn number in front ("MHB 1, O for a…")
    rows.iter().find(|(_, t)| fold(t) == want).or_else(|| rows.iter().find(|(_, t)| fold(t).ends_with(&format!(" {want}")))).cloned()
}

/// GET …/plans/{id}/items?include=song — the plan's lines, in order, as service items.
pub fn plan_items(conn: &Connection, json: &serde_json::Value) -> Result<Vec<PlanItem>> {
    let aliases = crate::library::aliases(conn)?;
    let songs: Vec<&serde_json::Value> = json["included"].as_array().map(|a| a.iter().filter(|x| x["type"] == "Song").collect()).unwrap_or_default();
    let mut items: Vec<&serde_json::Value> = json["data"].as_array().map(|a| a.iter().collect()).unwrap_or_default();
    items.sort_by_key(|d| d["attributes"]["sequence"].as_i64().unwrap_or(0));
    let mut out = Vec::new();
    for d in items {
        let a = &d["attributes"];
        let title = a["title"].as_str().unwrap_or("").trim().to_string();
        match a["item_type"].as_str().unwrap_or("item") {
            "song" => {
                let linked = d["relationships"]["song"]["data"]["id"].as_str().and_then(|id| songs.iter().find(|s| s["id"].as_str() == Some(id)));
                let name = linked.and_then(|s| s["attributes"]["title"].as_str()).map(str::trim).filter(|t| !t.is_empty()).unwrap_or(&title).to_string();
                let ccli = linked.and_then(|s| s["attributes"]["ccli_number"].as_i64().map(|n| n.to_string()).or_else(|| s["attributes"]["ccli_number"].as_str().map(str::to_string)));
                match find_song(conn, &name, ccli.as_deref()) {
                    Some((song_id, t)) => out.push(PlanItem::Song { song_id, title: t }),
                    None if !name.is_empty() => out.push(PlanItem::Missing { title: name }),
                    None => {}
                }
            }
            "media" => {}
            _ if title.is_empty() => {}
            _ => {
                // "Scripture Reading: John 3:16-18", "Reading – Psalm 23"
                let tail = title.rsplit_once([':', '–', '-']).map(|(_, r)| r.trim()).filter(|r| !r.is_empty());
                let reading = [Some(title.as_str()), tail, title.split_once(':').map(|(_, r)| r.trim())]
                    .into_iter()
                    .flatten()
                    .find(|t| t.chars().any(|c| c.is_ascii_digit()) && reference::parse(t, &aliases).is_ok());
                match reading {
                    Some(r) => out.push(PlanItem::Scripture { reference: r.to_string() }),
                    None => out.push(PlanItem::Header { title }),
                }
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn library() -> Connection {
        let c = crate::db::open_memory().unwrap();
        for (t, ccli) in [("MHB 1, O For a Thousand Tongues to Sing", None), ("Way Maker", Some("7115744")), ("Blessed Assurance", None)] {
            c.execute("INSERT INTO song (title, ccli) VALUES (?1, ?2)", params![t, ccli]).unwrap();
        }
        c
    }

    #[test]
    fn a_plan_becomes_the_service_order() {
        let c = library();
        let plan = serde_json::json!({
            "data": [
                { "id": "1", "attributes": { "title": "Call to worship", "item_type": "header", "sequence": 1 } },
                { "id": "2", "attributes": { "title": "Waymaker", "item_type": "song", "sequence": 2 }, "relationships": { "song": { "data": { "id": "s1" } } } },
                { "id": "3", "attributes": { "title": "O for a thousand tongues to sing", "item_type": "song", "sequence": 3 }, "relationships": { "song": { "data": { "id": "s2" } } } },
                { "id": "5", "attributes": { "title": "Scripture Reading: John 3:16-18", "item_type": "item", "sequence": 5 } },
                { "id": "4", "attributes": { "title": "Goodness of God", "item_type": "song", "sequence": 4 }, "relationships": { "song": { "data": { "id": "s3" } } } },
                { "id": "6", "attributes": { "title": "Sermon", "item_type": "item", "sequence": 6 } },
                { "id": "7", "attributes": { "title": "Walk-in loop", "item_type": "media", "sequence": 7 } }
            ],
            "included": [
                { "type": "Song", "id": "s1", "attributes": { "title": "Way Maker", "ccli_number": 7115744 } },
                { "type": "Song", "id": "s2", "attributes": { "title": "O For a Thousand Tongues to Sing", "ccli_number": null } },
                { "type": "Song", "id": "s3", "attributes": { "title": "Goodness of God", "ccli_number": 7117726 } }
            ]
        });
        let items = plan_items(&c, &plan).unwrap();
        assert_eq!(
            items,
            vec![
                PlanItem::Header { title: "Call to worship".into() },
                PlanItem::Song { song_id: 2, title: "Way Maker".into() },
                PlanItem::Song { song_id: 1, title: "MHB 1, O For a Thousand Tongues to Sing".into() },
                PlanItem::Missing { title: "Goodness of God".into() },
                PlanItem::Scripture { reference: "John 3:16-18".into() },
                PlanItem::Header { title: "Sermon".into() },
            ]
        );
    }

    #[test]
    fn service_types_and_plans() {
        let t = serde_json::json!({ "data": [{ "id": "11", "attributes": { "name": "Sunday Service" } }] });
        assert_eq!(service_types(&t), vec![Choice { id: "11".into(), name: "Sunday Service".into(), when: None }]);
        let p = serde_json::json!({ "data": [{ "id": "99", "attributes": { "title": null, "series_title": "Advent", "dates": "6 December 2026" } }] });
        assert_eq!(plans(&p)[0], Choice { id: "99".into(), name: "Advent".into(), when: Some("6 December 2026".into()) });
    }
}
