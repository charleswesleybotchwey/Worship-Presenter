//! The folder everything is kept in (wp_core::data_folder), as the app uses it.

use crate::{applog, err, progress, AppState, Res};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use wp_core::data_folder as home;
use wp_core::live::Mode;

/// What the operator should be told once, from the start: (kind, folder).
static NEWS: Mutex<Option<(&'static str, PathBuf)>> = Mutex::new(None);

/// Public Documents: every Windows user of the computer finds it, and OneDrive (which often
/// takes over a person's own Documents, and can damage a library in use) leaves it alone.
fn usual(app: &AppHandle) -> Option<PathBuf> {
    #[cfg(windows)]
    {
        let _ = app;
        let p = PathBuf::from(std::env::var_os("PUBLIC")?).join("Documents");
        p.is_dir().then(|| p.join(home::NAME))
    }
    #[cfg(not(windows))]
    app.path().document_dir().ok().map(|d| d.join(home::NAME))
}

/// At the start, before any library is opened: which folder of profiles to use.
pub fn settle(app: &AppHandle) -> tauri::Result<PathBuf> {
    let app_data = app.path().app_data_dir()?;
    let s = home::settle(&app_data, usual(app).as_deref(), Duration::from_secs(6));
    applog::write("START", &format!("data folder: {}{}", s.folder.display(), if s.moved { " (moved here from the hidden AppData folder)" } else { "" }));
    std::fs::create_dir_all(&s.profiles)?;
    // pictures and videos are shown straight from there
    app.asset_protocol_scope().allow_directory(&s.profiles, true)?;
    if s.folder != app_data {
        home::leave_note(&s.folder);
    }
    if s.moved {
        open_to_all(&s.profiles);
        *NEWS.lock().unwrap_or_else(PoisonError::into_inner) = Some(("moved", s.folder.clone()));
    }
    if let Some(m) = s.missing {
        applog::write("START", &format!("the chosen data folder is not there: {}", m.display()));
        *NEWS.lock().unwrap_or_else(PoisonError::into_inner) = Some(("missing", m));
    }
    Ok(s.profiles)
}

/// What moved out of AppData still lets only one Windows user in: it takes the rights of its
/// new place, like anything made there.
fn open_to_all(dir: &Path) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("icacls").arg(dir).args(["/reset", "/T", "/C", "/Q"]).creation_flags(0x0800_0000).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn();
    }
    #[cfg(not(windows))]
    let _ = dir;
}

/// The data folder: what `Profiles` is in.
pub fn folder(st: &AppState) -> PathBuf {
    st.profiles_root.parent().map(Path::to_path_buf).unwrap_or_else(|| st.profiles_root.clone())
}

/// The Deepgram key was written in the open until Dec 2026. The folder is there to be copied
/// and sent, so it is locked like the other keys, and taken out of older backups.
pub fn lock_keys(conn: &rusqlite::Connection, profile: &Path) {
    let Ok(plain) = conn.query_row("SELECT value FROM setting WHERE key = 'deepgram_key'", [], |r| r.get::<_, String>(0)) else { return };
    if !plain.trim().is_empty() && crate::secrets::set(conn, "deepgram_key", &plain).is_err() {
        return; // could not be locked: better readable than lost
    }
    let _ = conn.pragma_update(None, "secure_delete", "ON");
    let _ = conn.execute("DELETE FROM setting WHERE key = 'deepgram_key'", []);
    let _ = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
    let _ = conn.pragma_update(None, "secure_delete", "OFF");
    let dir = profile.to_path_buf();
    std::thread::spawn(move || home::wipe_setting(&dir, "deepgram_key"));
}

#[derive(Serialize)]
pub struct DataFolder {
    /// Where everything is.
    folder: String,
    /// This profile's own folder in it.
    profile: String,
    bytes: u64,
    /// "moved" or "missing", with the folder it is about; told once.
    news: Option<(&'static str, String)>,
}

#[tauri::command(async)]
pub fn data_folder(st: State<'_, AppState>, measure: bool) -> DataFolder {
    let p = st.profile_dir();
    DataFolder {
        folder: folder(&st).to_string_lossy().into_owned(),
        bytes: if measure { home::size_of(&p) } else { 0 },
        profile: p.to_string_lossy().into_owned(),
        news: NEWS.lock().unwrap_or_else(PoisonError::into_inner).take().map(|(k, f)| (k, f.to_string_lossy().into_owned())),
    }
}

/// Explorer with this file or folder chosen. Its path goes in quotes of its own after
/// "/select,": with the whole argument quoted, a path with a space opens another folder.
pub fn chosen_in_explorer(path: &Path) -> std::process::Command {
    let mut c = std::process::Command::new("explorer");
    let arg = format!("/select,\"{}\"", path.display());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.raw_arg(arg);
    }
    #[cfg(not(windows))]
    c.arg(arg);
    c
}

/// Opens it in Explorer: the whole folder, or with this profile's folder chosen in it.
#[tauri::command(async)]
pub fn data_folder_open(st: State<'_, AppState>, profile: bool) -> Res<()> {
    let (all, one) = (folder(&st), st.profile_dir());
    let mut c;
    if cfg!(windows) {
        if profile {
            c = chosen_in_explorer(&one);
        } else {
            c = std::process::Command::new("explorer");
            c.arg(&all);
        }
    } else {
        c = std::process::Command::new(if cfg!(target_os = "macos") { "open" } else { "xdg-open" });
        c.arg(if profile { one.parent().unwrap_or(&all) } else { &all });
    }
    c.spawn().map(drop).map_err(|e| format!("The folder could not be opened ({e})."))
}

#[derive(Serialize)]
pub struct Place {
    /// The folder it would be.
    folder: String,
    /// A Worship Presenter library is there already: it can be used as it is.
    has_library: bool,
    /// A cloud service copies this folder.
    synced: bool,
}

fn not_live(st: &AppState) -> Res<()> {
    let live = st.item.lock().unwrap_or_else(PoisonError::into_inner).is_some() && st.live.lock().unwrap_or_else(PoisonError::into_inner).mode == Mode::Live;
    if live { Err("Something is live: do this after the service.".into()) } else { Ok(()) }
}

/// Looks at a folder the operator chose, before anything is done.
#[tauri::command(async)]
pub fn data_folder_check(st: State<'_, AppState>, path: String) -> Res<Place> {
    not_live(&st)?;
    let chosen = PathBuf::from(path);
    if let Some(p) = home::problem(&chosen, &folder(&st)) {
        return Err(p);
    }
    let to = home::home_of(&chosen);
    Ok(Place { has_library: home::has_library(&home::profiles_in(&to)), synced: home::synced(&to), folder: to.to_string_lossy().into_owned() })
}

/// Uses another data folder from now on: `copy` everything there first, or use the library
/// that is there. The app starts again.
#[tauri::command(async)]
pub fn data_folder_use(app: AppHandle, st: State<'_, AppState>, folder: String, copy: bool) -> Res<()> {
    not_live(&st)?;
    let to = PathBuf::from(folder);
    if let Some(p) = home::problem(&to, &self::folder(&st)) {
        return Err(p);
    }
    let app_data = app.path().app_data_dir().map_err(err)?;
    if copy {
        let total = home::size_of(&st.profiles_root);
        let free = crate::check::free_space(&to).unwrap_or(u64::MAX);
        if free < total + total / 10 + 50_000_000 {
            return Err(format!("There is not enough room there: {:.1} GB is needed and {:.1} GB is free.", total as f64 / 1e9, free as f64 / 1e9));
        }
        let job = progress::Job::new("Copying everything to the new folder");
        // nothing is changed in the library while it is copied, and the app starts again right after
        let hold = st.db.lock().unwrap_or_else(PoisonError::into_inner);
        let mut n = 0;
        home::copy_to(&st.profiles_root, &to, &app_data, &mut |b| {
            n += b;
            job.at(n.min(total), total);
        })
        .map_err(err)?;
        drop(hold);
    } else {
        if !home::has_library(&home::profiles_in(&to)) {
            return Err("There is no Worship Presenter library in that folder.".into());
        }
        home::remember(&app_data, &to).map_err(err)?;
    }
    applog::write("DATA", &format!("data folder is now {} ({})", to.display(), if copy { "copied" } else { "as it was there" }));
    crate::remote::save_phones(&st);
    // not a crash: the next start must not offer to recover
    if let Some(f) = crate::RUNNING_FLAG.get() {
        let _ = std::fs::remove_file(f);
    }
    crate::only_one::leave();
    app.restart();
}

/// Adds the libraries in a folder somebody sent as profiles of their own.
#[tauri::command(async)]
pub fn profile_add_sent(st: State<'_, AppState>, path: String) -> Res<Vec<String>> {
    let job = progress::Job::new("Adding the library");
    let from = PathBuf::from(path);
    let total: u64 = home::libraries_in(&from).iter().map(|p| home::size_of(p)).sum();
    if crate::check::free_space(&st.profiles_root).unwrap_or(u64::MAX) < total + 50_000_000 {
        return Err("There is not enough room on this computer for it.".into());
    }
    let mut n = 0;
    home::add_sent(&st.profiles_root, &from, &mut |b| {
        n += b;
        job.at(n.min(total), total);
    })
    .map_err(err)
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_deepgram_key_is_locked_and_still_works() {
        let d = std::env::temp_dir().join(format!("wp-lock-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let c = wp_core::db::open(&d.join("library.db")).unwrap();
        c.execute("INSERT INTO setting (key, value) VALUES ('deepgram_key', 'dg-very-secret-key')", []).unwrap();
        super::lock_keys(&c, &d);
        assert_eq!(crate::secrets::get(&c, "deepgram_key").as_deref(), Some("dg-very-secret-key"));
        for f in ["library.db", "library.db-wal"] {
            assert!(!String::from_utf8_lossy(&std::fs::read(d.join(f)).unwrap_or_default()).contains("very-secret"), "{f}");
        }
        super::lock_keys(&c, &d); // again: nothing to do
        assert!(crate::secrets::get(&c, "deepgram_key").is_some());
    }
}
