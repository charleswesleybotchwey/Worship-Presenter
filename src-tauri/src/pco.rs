//! Planning Center Services: the church's own Personal Access Token (pasted in Settings,
//! kept on this computer only) fetches a plan, which becomes the service order.

use crate::{AppState, ProgramItem, Res};
use std::time::Duration;
use tauri::State;
use wp_core::pco::{self, Choice, PlanItem};

const API: &str = "https://api.planningcenteronline.com/services/v2";

fn b64(s: &str) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let b = s.as_bytes();
    let mut out = String::new();
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18 & 63) as usize] as char);
        out.push(T[(n >> 12 & 63) as usize] as char);
        out.push(if c.len() > 1 { T[(n >> 6 & 63) as usize] as char } else { '=' });
        out.push(if c.len() > 2 { T[(n & 63) as usize] as char } else { '=' });
    }
    out
}

fn get(st: &State<'_, AppState>, path: &str) -> Res<serde_json::Value> {
    let (id, secret) = {
        let c = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let v = |k: &str| c.query_row("SELECT value FROM setting WHERE key = ?1", [k], |r| r.get::<_, String>(0)).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        // the secret is sealed for this Windows user (as the stream keys)
        (v("pco_app_id"), crate::secrets::get(&c, "pco").filter(|s| !s.trim().is_empty()))
    };
    let (Some(id), Some(secret)) = (id, secret) else {
        return Err("Add your Planning Center Personal Access Token first (Settings → Planning Center).".into());
    };
    let agent = ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(20)).timeout_read(Duration::from_secs(30)).user_agent(concat!("Worship Presenter/", env!("CARGO_PKG_VERSION"))).build();
    match agent.get(&format!("{API}{path}")).set("Authorization", &format!("Basic {}", b64(&format!("{id}:{secret}")))).call() {
        Ok(r) => {
            let text = r.into_string().map_err(|e| format!("Planning Center's answer could not be read ({e})."))?;
            serde_json::from_str(&text).map_err(|e| format!("Planning Center's answer could not be read ({e})."))
        }
        Err(ureq::Error::Status(401 | 403, _)) => Err("Planning Center refused the token. Check the Application ID and Secret in Settings → Planning Center.".into()),
        Err(ureq::Error::Status(404, _)) => Err("Planning Center has no such plan any more.".into()),
        Err(e) => Err(format!("No answer from Planning Center ({e}). Check the internet connection.")),
    }
}

/// Saves (or, empty, removes) the Planning Center secret; it is never sent back.
#[tauri::command(async)]
pub fn pco_secret_set(st: State<'_, AppState>, value: String) -> Res<()> {
    crate::secrets::set(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), "pco", &value)
}

#[tauri::command(async)]
pub fn pco_secret_saved(st: State<'_, AppState>) -> bool {
    crate::secrets::get(&st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner), "pco").is_some()
}

fn safe_id(id: &str) -> Res<&str> {
    if !id.is_empty() && id.len() <= 20 && id.chars().all(|c| c.is_ascii_digit()) {
        Ok(id)
    } else {
        Err("That is not a Planning Center id.".into())
    }
}

#[tauri::command(async)]
pub fn pco_service_types(st: State<'_, AppState>) -> Res<Vec<Choice>> {
    Ok(pco::service_types(&get(&st, "/service_types?per_page=50")?))
}

/// The next plans of a service type (and the last one, for a service just past).
#[tauri::command(async)]
pub fn pco_plans(st: State<'_, AppState>, service_type: String) -> Res<Vec<Choice>> {
    let t = safe_id(&service_type)?;
    let mut v = pco::plans(&get(&st, &format!("/service_types/{t}/plans?filter=future&order=sort_date&per_page=8"))?);
    v.extend(pco::plans(&get(&st, &format!("/service_types/{t}/plans?filter=past&order=-sort_date&per_page=2"))?));
    Ok(v)
}

/// A plan as service items, and the songs the library does not have.
#[tauri::command(async)]
pub fn pco_import(st: State<'_, AppState>, service_type: String, plan: String) -> Res<(Vec<ProgramItem>, Vec<String>)> {
    let path = format!("/service_types/{}/plans/{}/items?include=song&per_page=100", safe_id(&service_type)?, safe_id(&plan)?);
    let json = get(&st, &path)?;
    let conn = st.db.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let items = pco::plan_items(&conn, &json).map_err(|e| e.to_string())?;
    let first_bible: Option<String> = conn.query_row("SELECT code FROM bible_version ORDER BY id LIMIT 1", [], |r| r.get(0)).ok();
    let mut missing = Vec::new();
    let out = items
        .into_iter()
        .map(|i| match i {
            PlanItem::Song { song_id, title } => ProgramItem::Song { song_id, title, theme_id: None, lyrics: None, langs: None },
            PlanItem::Missing { title } => {
                missing.push(title.clone());
                ProgramItem::Header { title: format!("♪ {title} (not in the library yet)") }
            }
            PlanItem::Scripture { reference } => match &first_bible {
                Some(v) => ProgramItem::Scripture { reference, versions: vec![v.clone()], theme_id: None },
                None => ProgramItem::Header { title: reference },
            },
            PlanItem::Header { title } => ProgramItem::Header { title },
        })
        .collect();
    Ok((out, missing))
}

#[cfg(test)]
mod tests {
    #[test]
    fn basic_auth() {
        assert_eq!(super::b64("app:secret"), "YXBwOnNlY3JldA==");
        assert_eq!(super::b64("ab"), "YWI=");
    }
}
