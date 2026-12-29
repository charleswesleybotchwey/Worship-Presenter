//! Where everything is kept: one folder a person can find, copy and send, as EasyWorship has.
//!
//! `<Public Documents>/Worship Presenter/Profiles/<profile>/` holds library.db (songs, Bibles,
//! service orders, themes, titles, settings), media/ and backups/. Until Dec 2026 it was in
//! the hidden AppData folder; `settle` moves it once, whole or not at all. Which folder is in
//! use is written in `data-folder.json` in AppData, the one thing that stays there.

use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const NAME: &str = "Worship Presenter";
const POINTER: &str = "data-folder.json";

#[derive(Serialize, Deserialize)]
struct Pointer {
    folder: PathBuf,
}

/// The data folder in use, and anything the operator must know about it.
#[derive(Debug, Clone, PartialEq)]
pub struct Settled {
    /// The folder holding `Profiles` (or, where it could not be moved, AppData's `profiles`).
    pub folder: PathBuf,
    pub profiles: PathBuf,
    /// The chosen folder was not there (a drive not connected): another one is used for now.
    pub missing: Option<PathBuf>,
    /// It was moved here just now.
    pub moved: bool,
}

fn bad(why: impl Into<String>) -> Error {
    Error::Format("Data folder".into(), "folder", why.into())
}

/// A folder's libraries: `Profiles` or `profiles` in it, by the name it has on the disk
/// (Windows takes the two for the same, so asking for one also finds the other).
pub fn profiles_in(folder: &Path) -> PathBuf {
    let names: Vec<_> = std::fs::read_dir(folder)
        .map(|d| d.filter_map(|e| e.ok()).filter(|e| e.path().is_dir()).map(|e| e.file_name()).collect())
        .unwrap_or_default();
    let found = ["Profiles", "profiles"].into_iter().find(|n| names.iter().any(|x| x == n));
    folder.join(found.unwrap_or("Profiles"))
}

/// Does this folder of profiles hold at least one library?
pub fn has_library(profiles: &Path) -> bool {
    std::fs::read_dir(profiles).is_ok_and(|d| d.filter_map(|e| e.ok()).any(|e| !e.file_name().to_string_lossy().starts_with('.') && e.path().join("library.db").is_file()))
}

/// Can files be made there (made if it is not there yet)?
pub fn writable(folder: &Path) -> bool {
    let t = folder.join(".wp-write-test");
    std::fs::create_dir_all(folder).is_ok() && std::fs::write(&t, b"ok").is_ok() && std::fs::remove_file(&t).is_ok()
}

pub fn remember(app_data: &Path, folder: &Path) -> Result<()> {
    std::fs::create_dir_all(app_data)?;
    // written beside it first: a power cut never leaves half of it
    let tmp = app_data.join("data-folder.part");
    std::fs::write(&tmp, serde_json::to_vec_pretty(&Pointer { folder: folder.to_path_buf() })?)?;
    std::fs::rename(&tmp, app_data.join(POINTER))?;
    Ok(())
}

fn remembered(app_data: &Path) -> Option<PathBuf> {
    serde_json::from_slice::<Pointer>(&std::fs::read(app_data.join(POINTER)).ok()?).ok().map(|p| p.folder)
}

/// Called once at the start, before any library is opened. `wait`: how long to give a chosen
/// folder on another drive to appear.
pub fn settle(app_data: &Path, usual: Option<&Path>, wait: std::time::Duration) -> Settled {
    let at = |folder: &Path| Settled { folder: folder.to_path_buf(), profiles: profiles_in(folder), missing: None, moved: false };
    let before = at(app_data);
    if let Some(chosen) = remembered(app_data) {
        let from = std::time::Instant::now();
        loop {
            if has_library(&profiles_in(&chosen)) {
                return at(&chosen);
            }
            if from.elapsed() >= wait {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        // not there: never forgotten, and never quietly replaced by an empty library
        return Settled { missing: Some(chosen), ..before };
    }
    let Some(usual) = usual else { return before };
    let there = profiles_in(usual);
    let (old, new) = (has_library(&before.profiles), has_library(&there));
    if old && new {
        // somebody else's library is there (another Windows user): each keeps their own
        return before;
    }
    if !writable(usual) {
        return before;
    }
    if old {
        // one rename: all of it moves, or none (a file in use, another drive)
        let to = usual.join("Profiles");
        let _ = std::fs::remove_dir(&to); // only when empty
        if to.exists() || std::fs::rename(&before.profiles, &to).is_err() {
            return before;
        }
        if remember(app_data, usual).is_err() {
            // it could not be written down: put it back rather than lose it
            let _ = std::fs::rename(&to, &before.profiles);
            return at(if has_library(&before.profiles) { app_data } else { usual });
        }
        let _ = std::fs::rename(app_data.join("Transcripts"), usual.join("Transcripts"));
        return Settled { moved: true, ..at(usual) };
    }
    let _ = remember(app_data, usual);
    at(usual)
}

/// What is wrong with a folder the operator chose, before anything is copied.
pub fn problem(folder: &Path, now: &Path) -> Option<String> {
    let real = |p: &Path| std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let (f, n) = (real(folder), real(now));
    let text = f.to_string_lossy().to_lowercase();
    if text.starts_with(r"\\?\unc\") || (text.starts_with(r"\\") && !text.starts_with(r"\\?\")) {
        return Some("That is a network folder. A library in use there can be damaged: choose a folder on this computer. To share it, use Share between computers.".into());
    }
    if f == n || f.starts_with(&n) || home_of(&f) == n {
        return Some("It is kept there already.".into());
    }
    if !writable(folder) {
        return Some("Windows does not let the app write in that folder. Choose another one.".into());
    }
    None
}

/// A folder a cloud service keeps copying (it can grab the library while it is being written).
pub fn synced(folder: &Path) -> bool {
    let t = folder.to_string_lossy().to_lowercase();
    ["onedrive", "dropbox", "google drive", "googledrive", "my drive", "icloud"].iter().any(|x| t.contains(x))
}

/// The data folder for a chosen place: the place itself when it is one already, else a
/// "Worship Presenter" folder in it.
pub fn home_of(chosen: &Path) -> PathBuf {
    let named = chosen.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case(NAME));
    if named || has_library(&profiles_in(chosen)) { chosen.to_path_buf() } else { chosen.join(NAME) }
}

/// Files that belong to a running app, or that the library's own copy already holds.
fn skipped(name: &str) -> bool {
    name == "running.flag" || name.ends_with(".db-wal") || name.ends_with(".db-shm")
}

pub fn size_of(dir: &Path) -> u64 {
    std::fs::read_dir(dir).map(|d| d.filter_map(|e| e.ok()).map(|e| if e.path().is_dir() { size_of(&e.path()) } else { e.metadata().map(|m| m.len()).unwrap_or(0) }).sum()).unwrap_or(0)
}

/// Copies a folder; library.db through SQLite, so what is still in its journal comes too.
fn copy_tree(from: &Path, to: &Path, each: &mut dyn FnMut(u64)) -> Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let name = e.file_name();
        let dest = to.join(&name);
        if e.file_type()?.is_dir() {
            copy_tree(&e.path(), &dest, each)?;
        } else if name == "library.db" {
            let c = rusqlite::Connection::open(e.path())?;
            crate::db::backup(&c, &dest)?;
            crate::backup::verify(&dest)?;
            each(e.metadata()?.len());
        } else if !skipped(&name.to_string_lossy()) {
            each(std::fs::copy(e.path(), &dest)?);
        }
    }
    Ok(())
}

/// Copies everything to a new data folder and uses it from the next start. The old folder is
/// left as it is.
pub fn copy_to(profiles: &Path, home: &Path, app_data: &Path, each: &mut dyn FnMut(u64)) -> Result<()> {
    let to = home.join("Profiles");
    if has_library(&to) {
        return Err(bad("There is already a library in that folder."));
    }
    let part = home.join("Profiles.part");
    let _ = std::fs::remove_dir_all(&part);
    let done = copy_tree(profiles, &part, each).and_then(|()| {
        let _ = std::fs::remove_dir(&to);
        std::fs::rename(&part, &to)?;
        remember(app_data, home)
    });
    if done.is_err() {
        let _ = std::fs::remove_dir_all(&part);
    }
    done
}

/// The libraries in something a person was sent: a profile's folder, a whole data folder, or
/// a library.db.
pub fn libraries_in(from: &Path) -> Vec<PathBuf> {
    if from.is_file() {
        return from.parent().filter(|_| from.file_name().is_some_and(|n| n == "library.db")).map(|p| vec![p.to_path_buf()]).unwrap_or_default();
    }
    if from.join("library.db").is_file() {
        return vec![from.to_path_buf()];
    }
    let mut v: Vec<PathBuf> = [from.to_path_buf(), profiles_in(from), profiles_in(&from.join(NAME))]
        .iter()
        .filter_map(|d| std::fs::read_dir(d).ok())
        .flat_map(|d| d.filter_map(|e| e.ok()).map(|e| e.path()).collect::<Vec<_>>())
        .filter(|p| !p.file_name().is_some_and(|n| n.to_string_lossy().starts_with('.')) && p.join("library.db").is_file())
        .collect();
    v.sort();
    v.dedup();
    v
}

/// Adds libraries somebody sent as profiles of their own. Nothing of this computer's changes.
/// Gives back their names.
pub fn add_sent(root: &Path, from: &Path, each: &mut dyn FnMut(u64)) -> Result<Vec<String>> {
    let found = libraries_in(from);
    if found.is_empty() {
        return Err(bad("There is no Worship Presenter library in that folder. Choose the folder that has library.db in it."));
    }
    let real = |p: &Path| std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    if found.iter().any(|f| real(f).starts_with(real(root))) {
        return Err(bad("That is one of this computer's own profiles: it is in the list already."));
    }
    let mut names = vec![];
    for f in found {
        let sent = crate::profiles::name_in(&f).unwrap_or_else(|| f.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
        let taken: Vec<String> = crate::profiles::list(root)?.into_iter().map(|p| p.name.to_lowercase()).collect();
        let mut name = sent.trim().to_string();
        if name.is_empty() || taken.contains(&name.to_lowercase()) {
            let base = if name.is_empty() { "Library".into() } else { format!("{name} (received)") };
            name = base.clone();
            let mut n = 2;
            while taken.contains(&name.to_lowercase()) {
                name = format!("{base} {n}");
                n += 1;
            }
        }
        let part = root.join(".receiving");
        let _ = std::fs::remove_dir_all(&part);
        let made = copy_tree(&f, &part, each).and_then(|()| {
            {
                let c = crate::db::open(&part.join("library.db"))?;
                // what belongs to the other computer: its keys and PIN, its shared folder
                c.execute("DELETE FROM setting WHERE key LIKE 'secret:%' OR key LIKE 'sync\\_%' ESCAPE '\\' OR key = 'deepgram_key'", [])?;
            }
            crate::profiles::place(root, &part, &name)
        });
        if let Err(e) = made {
            let _ = std::fs::remove_dir_all(&part);
            return Err(e);
        }
        names.push(name);
    }
    Ok(names)
}

/// A few words in the folder itself, for whoever opens it.
pub fn leave_note(folder: &Path) {
    let text = "This is where Worship Presenter keeps everything.\r\n\r\n\
Profiles\\<name>\\library.db   songs, Bibles, service orders, themes, titles and settings\r\n\
Profiles\\<name>\\media        pictures, videos and sounds\r\n\
Profiles\\<name>\\backups      automatic and manual backups\r\n\
Transcripts                  what was said, when scripture recognition was on\r\n\r\n\
TO SEND YOUR LIBRARY TO SOMEONE\r\n\
1. Close Worship Presenter.\r\n\
2. Copy the folder of your profile (in Profiles) to a USB stick, or zip it and send it.\r\n\r\n\
TO USE A LIBRARY SOMEONE SENT YOU\r\n\
In Worship Presenter: Profiles, then \"Add a library someone sent\", and choose the folder.\r\n\
It becomes a profile of its own; yours is not touched.\r\n\r\n\
Please do not rename or move files in here while Worship Presenter is open.\r\n";
    let p = folder.join("Read me.txt");
    if std::fs::read(&p).ok().as_deref() != Some(text.as_bytes()) {
        let _ = std::fs::write(p, text);
    }
}

/// Takes a setting that must not be read by others out of every library file in a profile
/// (its backups too), leaving no trace in the file. The open library is done by the caller.
pub fn wipe_setting(profile: &Path, key: &str) -> usize {
    let files = |d: PathBuf| std::fs::read_dir(d).map(|r| r.filter_map(|e| e.ok()).map(|e| e.path()).collect::<Vec<_>>()).unwrap_or_default();
    files(profile.join("backups"))
        .into_iter()
        .chain(files(profile.to_path_buf()))
        .filter(|p| p.extension().is_some_and(|x| x == "db") && p.file_name().is_some_and(|n| n != "library.db"))
        .filter(|p| {
            (|| -> rusqlite::Result<bool> {
                let c = rusqlite::Connection::open_with_flags(p, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)?;
                c.pragma_update(None, "secure_delete", "ON")?;
                let n = c.execute("DELETE FROM setting WHERE key = ?1", [key])?;
                // everything back in the one file
                c.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?;
                Ok(n > 0)
            })()
            .unwrap_or(false)
        })
        .count()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("wp-data-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    fn library(profiles: &Path, slug: &str, song: &str) {
        std::fs::create_dir_all(profiles.join(slug).join("media/images")).unwrap();
        std::fs::write(profiles.join(slug).join("media/images/a.png"), b"png").unwrap();
        let c = crate::db::open(&profiles.join(slug).join("library.db")).unwrap();
        c.execute("INSERT INTO song (title) VALUES (?1)", [song]).unwrap();
    }
    fn song(profiles: &Path, slug: &str) -> String {
        crate::db::open(&profiles.join(slug).join("library.db")).unwrap().query_row("SELECT title FROM song", [], |r| r.get(0)).unwrap()
    }
    const NOW: Duration = Duration::ZERO;

    #[test]
    fn the_hidden_folder_moves_once_whole() {
        let d = dir("move");
        let (app, usual) = (d.join("AppData"), d.join("Public/Worship Presenter"));
        library(&app.join("profiles"), "default", "MHB 1");
        library(&app.join("profiles"), "youth", "Youth");
        std::fs::write(app.join("profiles/active"), "youth").unwrap();
        std::fs::create_dir_all(app.join("Transcripts")).unwrap();
        let s = settle(&app, Some(&usual), NOW);
        assert!(s.moved && s.folder == usual && s.profiles == usual.join("Profiles"));
        assert!(!app.join("profiles").exists() && usual.join("Transcripts").exists());
        assert_eq!((song(&s.profiles, "default").as_str(), song(&s.profiles, "youth").as_str()), ("MHB 1", "Youth"));
        assert_eq!(crate::profiles::active(&s.profiles), "youth");
        assert!(s.profiles.join("default/media/images/a.png").exists());
        // and every start after that finds it there
        let again = settle(&app, Some(&usual), NOW);
        assert!(!again.moved && again.profiles == s.profiles && again.missing.is_none());
    }

    #[test]
    fn a_new_computer_starts_in_the_folder_people_can_find() {
        let d = dir("new");
        let s = settle(&d.join("AppData"), Some(&d.join("WP")), NOW);
        assert_eq!(s.profiles, d.join("WP/Profiles"));
        assert_eq!(crate::profiles::ensure_default(&s.profiles).unwrap(), "default");
        // another Windows user of this computer, with nothing of their own, uses the same
        assert_eq!(settle(&d.join("AppData2"), Some(&d.join("WP")), NOW).profiles, s.profiles);
        // one who has a library already keeps their own
        library(&d.join("AppData3/profiles"), "default", "Mine");
        assert_eq!(settle(&d.join("AppData3"), Some(&d.join("WP")), NOW).profiles, d.join("AppData3/profiles"));
    }

    #[test]
    fn where_it_cannot_move_it_stays() {
        let d = dir("stay");
        library(&d.join("AppData/profiles"), "default", "MHB 1");
        std::fs::write(d.join("blocked"), b"a file, not a folder").unwrap();
        let s = settle(&d.join("AppData"), Some(&d.join("blocked/WP")), NOW);
        assert!(!s.moved && s.profiles == d.join("AppData/profiles"));
        assert_eq!(song(&s.profiles, "default"), "MHB 1");
        // something unknown is in the way: it is not touched
        std::fs::create_dir_all(d.join("WP/Profiles/other")).unwrap();
        assert_eq!(settle(&d.join("AppData"), Some(&d.join("WP")), NOW).profiles, d.join("AppData/profiles"));
    }

    #[test]
    fn a_chosen_folder_that_is_not_there_is_said_not_replaced() {
        let d = dir("gone");
        remember(&d.join("AppData"), &d.join("usb/WP")).unwrap();
        let s = settle(&d.join("AppData"), Some(&d.join("WP")), NOW);
        assert_eq!(s.missing, Some(d.join("usb/WP")));
        library(&d.join("usb/WP/Profiles"), "default", "On the stick");
        let s = settle(&d.join("AppData"), Some(&d.join("WP")), NOW);
        assert!(s.missing.is_none() && s.profiles == d.join("usb/WP/Profiles"));
    }

    #[test]
    fn moving_to_a_chosen_folder_copies_what_is_still_being_written() {
        let d = dir("choose");
        let now = d.join("WP/Profiles");
        library(&now, "default", "MHB 1");
        std::fs::write(now.join("default/running.flag"), b"x").unwrap();
        let open = crate::db::open(&now.join("default/library.db")).unwrap();
        open.execute("UPDATE song SET title = 'Changed just now'", []).unwrap();
        let home = home_of(&d.join("drive"));
        assert_eq!(home, d.join("drive/Worship Presenter"));
        assert_eq!(problem(&d.join("drive"), &d.join("WP")), None);
        let mut n = 0;
        copy_to(&now, &home, &d.join("AppData"), &mut |b| n += b).unwrap();
        assert!(n > 0 && !home.join("Profiles/default/running.flag").exists());
        assert_eq!(song(&home.join("Profiles"), "default"), "Changed just now");
        assert_eq!(settle(&d.join("AppData"), None, NOW).folder, home);
        assert!(problem(&home, &home).unwrap().contains("already"));
        assert!(copy_to(&now, &home, &d.join("AppData"), &mut |_| {}).is_err(), "never over a library");
        assert!(synced(Path::new(r"C:\Users\Ama\OneDrive - Church\Docs")) && !synced(Path::new(r"D:\Church")));
    }

    #[test]
    fn a_library_somebody_sent_becomes_a_profile_without_their_keys() {
        let d = dir("sent");
        let root = d.join("WP/Profiles");
        library(&root, "default", "Mine");
        crate::profiles::ensure_default(&root).unwrap();
        let theirs = d.join("usb/Profiles");
        library(&theirs, "default", "Theirs");
        crate::profiles::ensure_default(&theirs).unwrap();
        {
            let c = crate::db::open(&theirs.join("default/library.db")).unwrap();
            c.execute("INSERT INTO setting (key, value) VALUES ('secret:remote_pin', 'aa'), ('deepgram_key', 'k'), ('sync_folder', 'X')", []).unwrap();
        }
        // the profile's folder, the data folder and the file itself all do
        for from in ["usb", "usb/Profiles/default", "usb/Profiles/default/library.db"] {
            assert_eq!(add_sent(&root, &d.join(from), &mut |_| {}).unwrap().len(), 1, "{from}");
        }
        let l = crate::profiles::list(&root).unwrap();
        assert_eq!(l.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Main", "Main (received)", "Main (received) 2", "Main (received) 3"]);
        let got = root.join(&l[1].slug);
        assert_eq!((song(&root, &l[1].slug).as_str(), song(&root, "default").as_str()), ("Theirs", "Mine"));
        assert!(got.join("media/images/a.png").exists() && !root.join(".receiving").exists());
        let left: i64 = crate::db::open(&got.join("library.db")).unwrap().query_row("SELECT count(*) FROM setting WHERE key IN ('secret:remote_pin', 'deepgram_key', 'sync_folder')", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0);
        assert!(add_sent(&root, &root.join("default"), &mut |_| {}).is_err() && add_sent(&root, &d.join("AppData"), &mut |_| {}).is_err());
        // a folder dropped in by hand shows too, and two of the same name can be told apart
        let _ = std::process::Command::new("cp").arg("-r").arg(theirs.join("default")).arg(root.join("From Kofi")).status();
        if root.join("From Kofi").exists() {
            assert!(crate::profiles::list(&root).unwrap().iter().any(|p| p.name == "Main (From Kofi)"));
        }
    }

    #[test]
    fn a_key_leaves_no_trace_in_old_backups() {
        let d = dir("wipe");
        let c = crate::db::open(&d.join("library.db")).unwrap();
        c.execute("INSERT INTO setting (key, value) VALUES ('deepgram_key', 'dg-very-secret-key')", []).unwrap();
        let b = crate::backup::create(&c, &d.join("backups"), "manual").unwrap();
        assert!(String::from_utf8_lossy(&std::fs::read(&b.path).unwrap()).contains("very-secret"));
        assert_eq!(wipe_setting(&d, "deepgram_key"), 1);
        assert!(!String::from_utf8_lossy(&std::fs::read(&b.path).unwrap()).contains("very-secret"));
        crate::backup::verify(Path::new(&b.path)).unwrap();
    }
}
