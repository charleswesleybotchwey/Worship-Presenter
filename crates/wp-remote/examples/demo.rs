//! Runs the remote with a pretend service, for trying the phone pages without the
//! desktop app:  cargo run -p wp-remote --example demo  (PIN is printed)

use std::sync::{Arc, Mutex};
use wp_remote::{Command, Host, Peek, Remote};

struct Pretend {
    s: Mutex<(usize, &'static str, Option<usize>)>, // slide, mode, live item
    remote: Mutex<Option<Arc<Remote>>>,
    score: Mutex<String>,
    /// what the other commands changed: camera, title, squeeze, replaying, stage message
    more: Mutex<serde_json::Map<String, serde_json::Value>>,
}

const SLIDES: [(&str, &str, &str); 3] = [
    ("V1", "O for a thousand tongues to sing", "Meenya ngyiramá apem matow ndwom"),
    ("V1", "The glories of my God and King,", "Makamfo me Hen N’enyimnyam,"),
    ("V2", "Jesus! the name that charms our fears,", "Jesus! dzin a ɔma suro yi,"),
];

impl Host for Pretend {
    fn snapshot(&self) -> serde_json::Value {
        let (i, mode, item) = *self.s.lock().unwrap();
        let mut v = serde_json::json!({
            "server_now_ms": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64,
            "connected": true, "service": "Sunday first service",
            "item": item.map(|_| serde_json::json!({ "kind": "song", "title": "MHB 1, ENG&FANTE" })),
            "mode": mode, "slide_idx": i,
            "slides": if item.is_some() { SLIDES.iter().map(|(l, p, s)| serde_json::json!({ "label": l, "primary": [p], "second": [s] })).collect::<Vec<_>>() } else { vec![] },
            "timer": null, "alert": null, "stage_message": "Two minutes", "repeat": null, "lining_out": false,
            "squeezes": [{ "id": 1, "name": "Offering" }, { "id": 2, "name": "Youth camp" }], "squeeze": 1, "schedule": [{ "title": "MHB 1, ENG&FANTE" }, { "title": "Yohane 3:16 · TK" }], "live_index": item,
            "title": { "id": 1, "row": ["Ama Boateng", "Worship leader"] },
            "titles": [
                { "id": 1, "name": "Speaker name", "fields": ["Name", "Role"], "numbers": [], "rows": [["Rev. Samuel Ofori", "Head Pastor"], ["Ama Boateng", "Worship leader"], ["Kofi Asante", ""]] },
                { "id": 2, "name": "Scoreboard", "fields": ["Team 1", "Score 1", "Team 2", "Score 2"], "numbers": [1, 3], "rows": [["Youth", self.score.lock().unwrap().clone(), "Choir", "1"]] }
            ],
            "camera": "camera:1", "cameras": [{ "source": "camera:1", "name": "Pulpit" }, { "source": "camera:2", "name": "Choir" }, { "source": "layout:1", "name": "Beside the words" }],
            "ui_theme": self.look(),
            "replay": 8, "replaying": false, "bibles": [{ "code": "WEB", "name": "World English Bible" }, { "code": "TK", "name": "Asante Twi" }],
        });
        for (k, x) in self.more.lock().unwrap().iter() {
            v[k] = x.clone();
        }
        v
    }
    fn peek(&self, what: &Peek) -> Result<serde_json::Value, String> {
        if let Peek::Scripture { reference, .. } = what {
            if reference.contains("99") {
                return Err(format!("{reference} is not in this Bible."));
            }
        }
        Ok(serde_json::json!({ "title": format!("{what:?}"), "slides": SLIDES.iter().map(|(l, p, s)| serde_json::json!({ "label": l, "primary": [p], "second": [s] })).collect::<Vec<_>>() }))
    }
    fn songs(&self, q: &str) -> serde_json::Value {
        let all = [(1, "MHB 1", "O for a thousand tongues to sing"), (50, "MHB 50", "Come, let us join our cheerful songs"), (328, "MHB 328", "Amazing grace! how sweet the sound"), (12, "NCAN 12", "Nyame ye ɔdɔ")];
        let q = q.to_lowercase();
        serde_json::Value::Array(all.iter().filter(|(_, n, t)| format!("{n} {t}").to_lowercase().contains(&q) || n.ends_with(&format!(" {q}"))).map(|(id, n, t)| serde_json::json!({ "id": id, "title": t, "numbers": [n], "first_line": t })).collect())
    }
    /// LOOK=light cargo run … shows the phone pages in the desk's light colours
    fn look(&self) -> String {
        std::fs::read_to_string("/tmp/wp-demo-look").ok().map(|s| s.trim().to_string()).or_else(|| std::env::var("LOOK").ok()).unwrap_or_else(|| "dark".into())
    }
    fn note(&self, device: &str, text: &str) -> Result<(), String> {
        println!("note from {device}: {text}");
        Ok(())
    }
    fn command(&self, cmd: &Command) -> Result<(), String> {
        println!("{cmd:?}");
        {
            let mut m = self.more.lock().unwrap();
            let mut set = |k: &str, v: serde_json::Value| drop(m.insert(k.into(), v));
            match cmd {
                Command::Camera { source, .. } => (set("camera", serde_json::json!(source)), set("replaying", false.into())).0,
                Command::Squeeze { id } => set("squeeze", serde_json::json!(id)),
                Command::Title { id: None, .. } => set("title", serde_json::Value::Null),
                Command::Title { id: Some(id), row } => set("title", serde_json::json!({ "id": id, "row": (if *id == 1 { [["Rev. Samuel Ofori", "Head Pastor"], ["Ama Boateng", "Worship leader"], ["Kofi Asante", ""]][*row].to_vec() } else { vec![] }) })),
                Command::Replay => set("replaying", true.into()),
                Command::StageMessage { text } => set("stage_message", serde_json::json!(text)),
                _ => {}
            }
        }
        {
            let mut s = self.s.lock().unwrap();
            // as in the app: slides change behind Blank/Logo, and going live ends them
            match cmd {
                Command::Next => s.0 = (s.0 + 1).min(2),
                Command::Previous => s.0 = s.0.saturating_sub(1),
                Command::Show { index } => s.0 = (*index).min(2),
                Command::Blank => s.1 = "blank",
                Command::Logo => s.1 = "logo",
                Command::Clear => s.1 = "clear",
                Command::Resume => s.1 = "live",
                Command::GoLiveItem { index, slide } => *s = (*slide, "live", Some(*index)),
                // Preview lives in the service window; the demo has none, so it just goes live
                Command::GoLivePreview => s.1 = "live",
                Command::NextItem => *s = (0, "live", Some(s.2.map_or(0, |i| i + 1))),
                Command::PreviousItem => *s = (0, "live", Some(s.2.map_or(0, |i| i.saturating_sub(1)))),
                // macros, layers and props: the demo has nothing to run them on
                Command::Squeeze { .. } | Command::Title { .. } | Command::Camera { .. } | Command::CameraAt { .. } | Command::Replay | Command::StageMessage { .. } | Command::Alert { .. } | Command::Timer { .. } => {}
                Command::Scripture { slide, .. } => *s = (*slide, "live", Some(1)),
                Command::Score { by, .. } => {
                    let mut n = self.score.lock().unwrap();
                    *n = (n.parse::<i64>().unwrap_or(0) + by.unwrap_or(0)).max(0).to_string();
                }
                Command::Macro { .. } | Command::MediaToggle | Command::PropsClear | Command::ClearLayer { .. } | Command::ClearGroup { .. } | Command::Look { .. } => {}
                Command::ClearAll => s.1 = "blank",
                // a song from the phone's search goes up as the live item; Preview and the
                // service order are the desk's, so the demo only prints them
                Command::GoLiveSong { song_id, slide } => *s = (*slide, "live", Some(*song_id as usize % 2)),
                Command::PreviewSong { song_id } | Command::AddSong { song_id } => { let _ = song_id; },
            }
        }
        if let Some(r) = self.remote.lock().unwrap().as_ref() {
            r.publish();
        }
        Ok(())
    }
}

#[tokio::main]
async fn main() {
    let host = Arc::new(Pretend { s: Mutex::new((0, "live", Some(0))), remote: Mutex::new(None), score: Mutex::new("2".into()), more: Mutex::default() });
    let remote = Remote::new(host.clone());
    remote.set_follow(true);
    *host.remote.lock().unwrap() = Some(remote.clone());
    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(7300);
    let (_tx, rx) = tokio::sync::oneshot::channel();
    let addr = remote.clone().serve(([127, 0, 0, 1], port).into(), rx).await.unwrap();
    println!("PIN {} at http://{addr}/", remote.pin());
    tokio::signal::ctrl_c().await.ok();
}
