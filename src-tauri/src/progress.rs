//! Progress for the long jobs (imports, downloads, backups, packages, the update): the
//! operator's window shows a bar with what is happening and how far along it is.

use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter};

static APP: OnceLock<AppHandle> = OnceLock::new();
static NEXT: AtomicU64 = AtomicU64::new(1);

pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

#[derive(Serialize, Clone)]
struct Event<'a> {
    id: u64,
    label: &'a str,
    /// How far along (total 0: how far is not known; the bar moves to show it is working).
    done: u64,
    total: u64,
    end: bool,
}

/// A long job on the bar while it lasts (the bar goes when it is dropped, error or not).
pub struct Job {
    id: u64,
    label: std::sync::Mutex<String>,
}

impl Job {
    pub fn new(label: &str) -> Job {
        let j = Job { id: NEXT.fetch_add(1, Ordering::Relaxed), label: std::sync::Mutex::new(label.to_string()) };
        j.send(0, 0, false);
        j
    }

    /// A new step: what is happening now (how far not known).
    pub fn says(&self, label: &str) {
        *self.label.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = label.to_string();
        self.send(0, 0, false);
    }

    /// How far along: `done` of `total` (items, or bytes).
    pub fn at(&self, done: u64, total: u64) {
        self.send(done, total, false);
    }

    fn send(&self, done: u64, total: u64, end: bool) {
        if let Some(app) = APP.get() {
            let label = self.label.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
            let _ = app.emit("progress", Event { id: self.id, label: &label, done, total, end });
        }
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        self.send(0, 0, true);
    }
}

/// A download's progress, for the downloader (each download its own bar, by name).
pub fn download(what: &str, got: u64, total: Option<u64>) {
    use std::collections::HashMap;
    use std::sync::Mutex;
    static JOBS: OnceLock<Mutex<HashMap<String, Job>>> = OnceLock::new();
    let jobs = JOBS.get_or_init(Default::default);
    let mut jobs = jobs.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let done = total.is_some_and(|t| got >= t);
    if done {
        jobs.remove(what);
        return;
    }
    let job = jobs.entry(what.to_string()).or_insert_with(|| Job::new(&format!("Downloading the {what}")));
    job.at(got, total.unwrap_or(0));
}

/// The download of `what` ended (finished or stopped): its bar goes.
pub fn download_end(what: &str) {
    download(what, 1, Some(1));
}
