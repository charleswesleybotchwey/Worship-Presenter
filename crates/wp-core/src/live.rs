//! The single source of truth for what is on air.
//!
//! Every change bumps `revision`; outputs drop any message older than the last one
//! they rendered and acknowledge the revision they actually show. The durable part
//! is written to state.json atomically (temp file, then rename) on every change, so
//! a power cut reopens at the same schedule item and line.

use crate::splitter::{LangMode, Position};
use crate::Result;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    /// Slide is showing.
    Live,
    /// Black (or transparent on keyed outputs, per output rule).
    Blank,
    /// Logo image.
    Logo,
    /// Text hidden, background kept.
    Clear,
}

/// What each output does when the operator presses Logo or Blank.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OutputRule {
    Logo,
    Blank,
    Transparent,
    /// Keep showing the slide.
    Ignore,
}

/// The visual an output should render for a given global mode.
pub fn resolve(mode: Mode, on_logo: OutputRule, on_blank: OutputRule) -> Mode {
    let pick = |rule: OutputRule| match rule {
        OutputRule::Logo => Mode::Logo,
        OutputRule::Blank | OutputRule::Transparent => Mode::Blank,
        OutputRule::Ignore => Mode::Live,
    };
    match mode {
        Mode::Logo => pick(on_logo),
        Mode::Blank => pick(on_blank),
        m => m,
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Camera {
    /// The browser's device id for the camera, and its name for the operator.
    pub device_id: String,
    pub label: String,
    /// "full", "behind" (under the words) or "corner"
    pub mode: String,
    /// Where it comes from in the switcher: "camera:3" or "layout:2".
    #[serde(default)]
    pub source: Option<String>,
    /// Its name there ("Pulpit").
    #[serde(default)]
    pub name: String,
    /// A layout: several cameras, and the words, in their places.
    #[serde(default)]
    pub canvas: Option<crate::canvas::Canvas>,
    /// How long it takes to give way to this one (0: at once).
    #[serde(default)]
    pub ms: u32,
    /// The screens it is on, by role (empty: the main screen).
    #[serde(default)]
    pub screens: Vec<String>,
    /// Not a camera but a replay of one.
    #[serde(default)]
    pub clip: Option<Clip>,
}

/// The part of a recording that a replay shows.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Clip {
    pub src: String,
    pub from_ms: u32,
    pub len_ms: u32,
    /// 1.0, or slower
    pub rate: f32,
    pub at_ms: i64,
    /// The camera or layout to go back to at its end (None: off).
    #[serde(default)]
    pub back: Option<String>,
}

impl Clip {
    /// How long it plays.
    pub fn lasts_ms(&self) -> u64 {
        (self.len_ms as f64 / self.rate.max(0.1) as f64) as u64
    }
}

impl Camera {
    /// Whether a screen with this look shows it. Blank and Logo cover it on a full screen; a
    /// lower third keeps it, since it is the stream's picture.
    pub fn shows(&self, role: &str, look: &str, mode: Mode) -> bool {
        let on = if self.screens.is_empty() { role == "main" } else { self.screens.iter().any(|r| r == role) };
        on && !matches!(look, "stage" | "board" | "canvas") && (look == "lower" || matches!(mode, Mode::Live | Mode::Clear))
    }
}

/// The sweep of colours across the screens, once from `at_ms`. What it hides changes in its
/// middle, when it covers them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SweepOn {
    pub at_ms: i64,
    pub ms: u32,
    pub color1: String,
    pub color2: String,
    pub logo: bool,
    #[serde(default)]
    pub media_id: Option<i64>,
    /// The screens it crosses (empty: all).
    pub screens: Vec<String>,
}

fn one() -> f32 {
    1.0
}

/// A picture or video from the media library, as a background.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Background {
    pub media_id: i64,
    /// "image" or "video"
    pub kind: String,
    /// The file, as "media:<path>"; a video's still picture likewise.
    pub src: String,
    pub poster: Option<String>,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LiveState {
    pub revision: u64,
    pub schedule_id: Option<i64>,
    pub item_idx: Option<usize>,
    pub position: Option<Position>,
    pub slide_idx: usize,
    pub mode: Mode,
    pub lang_mode: LangMode,
    pub lines_per_slide: u8,
    /// Mode to return to when "Undo go live" is pressed.
    #[serde(default)]
    pub previous: Option<Box<Snapshot>>,
    /// Live video: playing or paused, and a counter that restarts it from the top.
    #[serde(default = "yes")]
    pub media_playing: bool,
    #[serde(default)]
    pub media_restart: u64,
    /// Where the live video is: its position (ms) at the moment `media_since_ms` (Unix ms).
    /// While playing it runs on from there, so any window can tell the time without asking
    /// the projector. A change of `media_seek` makes the screens jump to it.
    #[serde(default)]
    pub media_at_ms: u64,
    #[serde(default)]
    pub media_since_ms: u64,
    #[serde(default)]
    pub media_seek: u64,
    /// The live media's volume (0–1), mute, and a loop chosen in Live (None: the item's own).
    #[serde(default = "full_volume")]
    pub media_volume: f32,
    #[serde(default)]
    pub media_muted: bool,
    #[serde(default)]
    pub media_loop: Option<bool>,
    /// A note from the operator shown on the stage display only ("Two minutes").
    #[serde(default)]
    pub stage_message: Option<String>,
    #[serde(default)]
    pub timer: Option<crate::cues::Timer>,
    #[serde(default)]
    pub alert: Option<crate::cues::Alert>,
    /// Announcements that advance by themselves.
    #[serde(default)]
    pub auto: Option<AutoAdvance>,
    /// The operator's slide transition for every screen (as ProPresenter's transition
    /// button); None: each theme's own.
    #[serde(default)]
    pub transition: Option<Transition>,
    /// When the current slide went up (ms since 1970), for auto-advance and "next in".
    #[serde(default)]
    pub slide_since_ms: i64,
    /// Chorus repeat counter shown on the stage display.
    #[serde(default)]
    pub repeat: Option<Repeat>,
    /// Lining out: one line at a time, next line large on the stage display.
    #[serde(default)]
    pub lining_out: bool,
    /// The media layer switched off (as ProPresenter's Clear Media): backgrounds, pictures
    /// and video hidden, the words stay.
    #[serde(default)]
    pub media_off: bool,
    /// A background picked from the Backgrounds panel: it takes the place of the theme's
    /// background on the screens set to take it (the words stay). None: the theme's own.
    #[serde(default)]
    pub background: Option<Background>,
    /// The props showing (ids), over the slides, independently of them.
    #[serde(default)]
    pub props: Vec<i64>,
    /// The squeeze back showing. Not kept over a restart: the app opens on the full picture.
    #[serde(default, skip_deserializing)]
    pub squeeze: Option<SqueezeOn>,
    /// The title (a name on the lower third) showing. Not kept over a restart either.
    #[serde(default, skip_deserializing)]
    pub title: Option<TitleOn>,
    /// Semitones the musicians' chords are moved up (+) or down (−) on the stage view.
    #[serde(default)]
    pub transpose: i8,
    /// The operator's quick change for the current item only: words larger or smaller
    /// (1.0 = as the theme says) and moved up (−) or down (+), in % of the screen height.
    #[serde(default = "one")]
    pub text_scale: f32,
    #[serde(default)]
    pub text_shift: f32,
    /// A camera on the main screen: full screen, behind the words, or in a corner.
    #[serde(default)]
    pub camera: Option<Camera>,
    /// The camera or layout ready to follow ("camera:3"): the screens open it beforehand.
    #[serde(default, skip_deserializing)]
    pub camera_next: Option<String>,
    /// How long the last camera takes to leave.
    #[serde(default, skip_deserializing)]
    pub camera_off_ms: u32,
    #[serde(default, skip_deserializing)]
    pub sweep: Option<SweepOn>,
    /// Live sermon subtitles: "stream" (lower third), "screens" (main) or "both"; None = off.
    #[serde(default)]
    pub subtitles: Option<String>,
    /// Saved-file version, for one-time fixes to older saved states.
    #[serde(default)]
    pub state_version: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SqueezeOn {
    pub id: i64,
    /// Goes back by itself at this moment (Unix ms).
    pub until_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TitleOn {
    pub id: i64,
    /// The words it shows, one for each of its fields.
    pub row: Vec<String>,
    /// Leaves by itself at this moment (Unix ms).
    pub until_ms: Option<i64>,
    /// The screens it is on, by role.
    pub screens: Vec<String>,
    /// The lower third's own words step aside for it.
    #[serde(default)]
    pub aside: bool,
    /// When its own countdown reaches zero (Unix ms).
    #[serde(default)]
    pub count_to_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AutoAdvance {
    /// Milliseconds each slide shows.
    pub durations_ms: Vec<i64>,
    pub looping: bool,
    pub paused: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Repeat {
    /// The section being counted, e.g. "C".
    pub label: String,
    pub total: u32,
    /// Times it has started so far (the first time counts as 1).
    pub done: u32,
}

impl LiveState {
    /// The live media's position at `now_ms` (not wrapped round for a loop: the window that
    /// knows the length does that).
    pub fn media_position(&self, now_ms: u64) -> u64 {
        if self.media_playing && self.media_since_ms > 0 {
            self.media_at_ms + now_ms.saturating_sub(self.media_since_ms)
        } else {
            self.media_at_ms
        }
    }

    /// The slide to move to if auto-advance is due at `now`, or None.
    pub fn auto_due(&self, now: i64, slides: usize) -> Option<usize> {
        let a = self.auto.as_ref()?;
        if a.paused || self.mode != Mode::Live || slides == 0 || self.item_idx.is_none() {
            return None;
        }
        let d = *a.durations_ms.get(self.slide_idx)?;
        if now - self.slide_since_ms < d {
            return None;
        }
        if self.slide_idx + 1 < slides {
            Some(self.slide_idx + 1)
        } else if a.looping {
            Some(0)
        } else {
            None
        }
    }
}

fn full_volume() -> f32 {
    1.0
}

fn yes() -> bool {
    true
}

/// The part of the state that "Undo go live" restores.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Snapshot {
    pub item_idx: Option<usize>,
    pub position: Option<Position>,
    pub slide_idx: usize,
}

/// 2: the language default became Both (older files said Primary only because it was
/// the old default, so it is reset once).
pub const STATE_VERSION: u32 = 2;

impl Default for LiveState {
    fn default() -> Self {
        Self {
            revision: 0,
            schedule_id: None,
            item_idx: None,
            position: None,
            slide_idx: 0,
            mode: Mode::Blank,
            // bilingual hymns show both languages unless the operator chooses one
            lang_mode: LangMode::Both,
            lines_per_slide: 2,
            previous: None,
            media_playing: true,
            media_restart: 0,
            media_at_ms: 0,
            media_since_ms: 0,
            media_seek: 0,
            media_volume: 1.0,
            media_muted: false,
            media_loop: None,
            stage_message: None,
            timer: None,
            alert: None,
            auto: None,
            transition: None,
            slide_since_ms: 0,
            repeat: None,
            lining_out: false,
            media_off: false,
            background: None,
            props: vec![],
            squeeze: None,
            title: None,
            subtitles: None,
            camera: None,
            camera_next: None,
            camera_off_ms: 0,
            sweep: None,
            transpose: 0,
            text_scale: 1.0,
            text_shift: 0.0,
            state_version: STATE_VERSION,
        }
    }
}

/// The transitions a theme can use (the operator's choice must be one of them).
pub const TRANSITIONS: [&str; 11] = ["cut", "fade", "slide-up", "wipe", "zoom", "push", "cover", "cube", "drop", "iris", "pageflip"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Transition {
    pub kind: String,
    pub ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub enum Command {
    GoLive { item_idx: usize, slide_idx: usize, position: Option<Position> },
    Show { slide_idx: usize, position: Option<Position> },
    SetMode { mode: Mode },
    SetLinesPerSlide { lines: u8 },
    SetLangMode { lang_mode: LangMode },
    UndoGoLive,
    SetMediaPlaying { playing: bool },
    /// Live media at a moment `now_ms` (Unix ms): play/pause, go to a position, volume, mute,
    /// loop. Pausing or seeking keeps where it is, so the time shown stays right.
    MediaSet { now_ms: u64, playing: Option<bool>, seek_ms: Option<u64>, volume: Option<f32>, muted: Option<bool>, looped: Option<bool> },
    RestartMedia,
    SetStageMessage { message: Option<String> },
    SetTimer { timer: Option<crate::cues::Timer> },
    SetAlert { alert: Option<crate::cues::Alert> },
    SetAuto { auto: Option<AutoAdvance> },
    SetTransition { transition: Option<Transition> },
    SetRepeat { repeat: Option<Repeat> },
    SetLiningOut { on: bool },
    SetMediaOff { off: bool },
    SetBackground { background: Option<Background> },
    SetProps { props: Vec<i64> },
    SetSqueeze { squeeze: Option<SqueezeOn> },
    SetTitle { title: Option<TitleOn> },
    SetSubtitles { target: Option<String> },
    SetCamera { camera: Option<Camera> },
    CameraOff { ms: u32 },
    CameraNext { source: Option<String> },
    SetSweep { sweep: Option<SweepOn> },
    SetTranspose { semitones: i8 },
    /// Words larger/smaller and up/down for the current item (reset on the next item).
    SetTextAdjust { scale: f32, shift: f32 },
}

impl LiveState {
    /// Blank, Logo or Clear is holding the screens. While latched, going live and
    /// stepping through slides are refused until the operator resumes output.
    pub fn latched(&self) -> bool {
        self.item_idx.is_some() && self.mode != Mode::Live
    }

    /// Applies a command and returns the new state with the revision bumped.
    /// Commands that change nothing still bump, so a reconnecting output resyncs.
    pub fn apply(&self, c: Command) -> LiveState {
        let mut n = self.clone();
        n.revision = self.revision + 1;
        match c {
            Command::GoLive { item_idx, slide_idx, position } => {
                n.previous = Some(Box::new(Snapshot { item_idx: self.item_idx, position: self.position, slide_idx: self.slide_idx }));
                n.item_idx = Some(item_idx);
                n.slide_idx = slide_idx;
                n.position = position;
                n.mode = Mode::Live;
                n.media_playing = true;
                n.media_restart = self.media_restart + 1;
                n.media_at_ms = 0;
                n.media_loop = None;
                n.auto = None;
                n.repeat = None;
            }
            Command::Show { slide_idx, position } => {
                n.slide_idx = slide_idx;
                n.position = position;
            }
            // Blank, Logo and Clear latch; pressing one again keeps it. Only Resume
            // (SetMode Live) brings the confirmed cue back.
            Command::SetMode { mode } => n.mode = mode,
            Command::SetLinesPerSlide { lines } => n.lines_per_slide = lines.clamp(1, 8),
            Command::SetLangMode { lang_mode } => n.lang_mode = lang_mode,
            Command::SetMediaPlaying { playing } => n.media_playing = playing,
            Command::SetTimer { timer } => n.timer = timer,
            Command::SetAlert { alert } => n.alert = alert,
            Command::SetAuto { auto } => n.auto = auto,
            Command::SetTransition { transition } => n.transition = transition.filter(|t| TRANSITIONS.contains(&t.kind.as_str())).map(|t| Transition { ms: t.ms.min(5000), ..t }),
            Command::SetRepeat { repeat } => n.repeat = repeat,
            Command::SetLiningOut { on } => n.lining_out = on,
            Command::SetMediaOff { off } => n.media_off = off,
            Command::SetBackground { background } => n.background = background,
            Command::SetSqueeze { squeeze } => n.squeeze = squeeze,
            Command::SetTitle { title } => n.title = title,
            Command::SetProps { props } => {
                let mut p = props;
                p.dedup();
                n.props = p;
            }
            Command::SetTranspose { semitones } => n.transpose = semitones.clamp(-11, 11),
            Command::SetTextAdjust { scale, shift } => {
                n.text_scale = if scale.is_finite() { scale.clamp(0.6, 1.6) } else { 1.0 };
                n.text_shift = if shift.is_finite() { shift.clamp(-30.0, 30.0) } else { 0.0 };
            }
            Command::SetCamera { camera } => n.camera = camera.filter(|c| ["full", "behind", "corner"].contains(&c.mode.as_str())),
            Command::CameraOff { ms } => {
                n.camera = None;
                n.camera_off_ms = ms;
            }
            Command::CameraNext { source } => n.camera_next = source,
            Command::SetSweep { sweep } => n.sweep = sweep,
            Command::SetSubtitles { target } => n.subtitles = target.filter(|t| ["stream", "screens", "both"].contains(&t.as_str())),
            Command::SetStageMessage { message } => n.stage_message = message.map(|m| m.trim().to_string()).filter(|m| !m.is_empty()),
            Command::RestartMedia => {
                n.media_restart = self.media_restart + 1;
                n.media_playing = true;
                n.media_at_ms = 0;
            }
            Command::MediaSet { now_ms, playing, seek_ms, volume, muted, looped } => {
                // where it is now, before anything changes
                let here = self.media_position(now_ms);
                n.media_at_ms = here;
                n.media_since_ms = now_ms;
                if let Some(p) = playing {
                    n.media_playing = p;
                }
                if let Some(at) = seek_ms {
                    n.media_at_ms = at;
                    n.media_seek = self.media_seek + 1;
                }
                if let Some(v) = volume {
                    n.media_volume = if v.is_finite() { v.clamp(0.0, 1.0) } else { 1.0 };
                }
                if let Some(m) = muted {
                    n.media_muted = m;
                }
                if let Some(l) = looped {
                    n.media_loop = Some(l);
                }
            }
            Command::UndoGoLive => {
                if let Some(p) = self.previous.as_deref() {
                    n.item_idx = p.item_idx;
                    n.position = p.position;
                    n.slide_idx = p.slide_idx;
                    n.previous = None;
                }
            }
        }
        n
    }

    /// Writes the durable state atomically: a crash mid-write leaves the old file.
    pub fn save(&self, path: &Path) -> Result<()> {
        let tmp = path.with_extension("json.tmp");
        let mut durable = self.clone();
        durable.previous = None;
        {
            // flush through the handle that wrote it (Windows refuses to flush a
            // read-only handle), and close it before the swap (Windows cannot rename
            // an open file)
            use std::io::Write;
            let mut f = std::fs::File::create(&tmp)?;
            f.write_all(&serde_json::to_vec_pretty(&durable)?)?;
            f.sync_all()?;
        }
        std::fs::rename(&tmp, path)?;
        Ok(())
    }

    /// Restores after a restart. Projection stays off unless `project_on_restart`.
    pub fn load(path: &Path, project_on_restart: bool) -> LiveState {
        let mut s: LiveState = std::fs::read(path)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        if !project_on_restart {
            s.mode = Mode::Blank;
        }
        if s.state_version < 2 {
            s.lang_mode = LangMode::Both;
        }
        s.state_version = STATE_VERSION;
        s.revision += 1;
        s
    }
}

#[cfg(test)]
mod adjust_tests {
    use super::*;
    #[test]
    fn text_adjust_is_kept_in_range() {
        let s = LiveState::default().apply(Command::SetTextAdjust { scale: 3.0, shift: -99.0 });
        assert_eq!((s.text_scale, s.text_shift), (1.6, -30.0));
        let s = s.apply(Command::SetTextAdjust { scale: f32::NAN, shift: 2.5 });
        assert_eq!((s.text_scale, s.text_shift), (1.0, 2.5));
        // an older saved state without these fields loads as "no change"
        let old: LiveState = serde_json::from_str(&serde_json::to_string(&LiveState::default()).unwrap().replace("\"text_scale\":1.0,", "").replace("\"text_shift\":0.0,", "")).unwrap();
        assert_eq!((old.text_scale, old.text_shift), (1.0, 0.0));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn revisions_increase_and_toggles_work() {
        let s = LiveState::default();
        let a = s.apply(Command::GoLive { item_idx: 2, slide_idx: 0, position: None });
        assert_eq!((a.revision, a.mode), (1, Mode::Live));
        let b = a.apply(Command::SetMode { mode: Mode::Logo });
        assert_eq!(b.mode, Mode::Logo);
        assert!(b.latched());
        let c = b.apply(Command::SetMode { mode: Mode::Logo });
        assert_eq!(c.mode, Mode::Logo, "pressing Logo again keeps the logo; it does not toggle");
        let d = c.apply(Command::SetMode { mode: Mode::Live });
        assert_eq!((d.mode, d.item_idx, d.slide_idx), (Mode::Live, a.item_idx, a.slide_idx), "resume restores the confirmed cue");
        assert!(d.revision > c.revision);
    }

    #[test]
    fn undo_go_live_restores_previous_item() {
        let a = LiveState::default().apply(Command::GoLive { item_idx: 1, slide_idx: 3, position: None });
        let b = a.apply(Command::GoLive { item_idx: 4, slide_idx: 0, position: None });
        let c = b.apply(Command::UndoGoLive);
        assert_eq!((c.item_idx, c.slide_idx), (Some(1), 3));
    }

    #[test]
    fn auto_advance_and_loop() {
        let mut s = LiveState::default().apply(Command::GoLive { item_idx: 0, slide_idx: 0, position: None });
        s.auto = Some(AutoAdvance { durations_ms: vec![1000, 1000], looping: true, paused: false });
        s.slide_since_ms = 10_000;
        assert_eq!(s.auto_due(10_500, 2), None);
        assert_eq!(s.auto_due(11_000, 2), Some(1));
        s.slide_idx = 1;
        assert_eq!(s.auto_due(11_000, 2), Some(0), "loops back");
        s.auto.as_mut().unwrap().looping = false;
        assert_eq!(s.auto_due(99_000, 2), None, "stops on the last slide");
        s.auto.as_mut().unwrap().looping = true;
        let held = s.apply(Command::SetMode { mode: Mode::Blank });
        assert_eq!(held.auto_due(99_000, 2), None, "nothing advances while blank");
        let next = held.apply(Command::GoLive { item_idx: 0, slide_idx: 0, position: None });
        assert!(next.auto.is_none() && next.repeat.is_none(), "a new item starts clean");
    }

    #[test]
    fn per_output_rules() {
        assert_eq!(resolve(Mode::Logo, OutputRule::Logo, OutputRule::Blank), Mode::Logo);
        assert_eq!(resolve(Mode::Logo, OutputRule::Transparent, OutputRule::Transparent), Mode::Blank);
        assert_eq!(resolve(Mode::Blank, OutputRule::Logo, OutputRule::Ignore), Mode::Live);
    }

    #[test]
    fn atomic_save_and_safe_restore() {
        let dir = std::env::temp_dir().join(format!("wp-live-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("state.json");
        let s = LiveState::default().apply(Command::GoLive { item_idx: 5, slide_idx: 2, position: None });
        s.save(&p).unwrap();
        let r = LiveState::load(&p, false);
        assert_eq!((r.item_idx, r.slide_idx, r.mode), (Some(5), 2, Mode::Blank));
        let r = LiveState::load(&p, true);
        assert_eq!(r.mode, Mode::Live);
        assert!(!p.with_extension("json.tmp").exists());
        // a state saved before version 2 had English-only as a default: reset to both
        std::fs::write(&p, r#"{"revision":3,"schedule_id":null,"item_idx":null,"position":null,"slide_idx":0,"mode":"live","lang_mode":"primary","lines_per_slide":2,"previous":null,"media_playing":true,"media_restart":0,"stage_message":null,"timer":null,"alert":null,"auto":null,"slide_since_ms":0,"repeat":null,"lining_out":false}"#).unwrap();
        assert_eq!(LiveState::load(&p, false).lang_mode, LangMode::Both);
        s.save(&p).unwrap();
        // saving again replaces the file (the case Windows is strict about)
        s.apply(Command::Show { slide_idx: 3, position: None }).save(&p).unwrap();
        assert_eq!(LiveState::load(&p, false).slide_idx, 3);
    }

    #[test]
    fn the_operators_transition() {
        let s = LiveState::default();
        let t = s.apply(Command::SetTransition { transition: Some(Transition { kind: "push".into(), ms: 9000 }) });
        assert_eq!(t.transition, Some(Transition { kind: "push".into(), ms: 5000 }), "at most 5 s");
        assert_eq!(s.apply(Command::SetTransition { transition: Some(Transition { kind: "spin".into(), ms: 500 }) }).transition, None, "only known ones");
        assert_eq!(t.apply(Command::SetTransition { transition: None }).transition, None);
    }

    #[test]
    fn live_media_keeps_its_time() {
        let s = LiveState { media_since_ms: 1_000, ..LiveState::default() };
        assert_eq!(s.media_position(11_000), 10_000, "playing: ten seconds in");
        let paused = s.apply(Command::MediaSet { now_ms: 11_000, playing: Some(false), seek_ms: None, volume: None, muted: None, looped: None });
        assert_eq!(paused.media_position(60_000), 10_000, "paused: stays at ten seconds");
        let on = paused.apply(Command::MediaSet { now_ms: 60_000, playing: Some(true), seek_ms: Some(30_000), volume: Some(2.0), muted: Some(true), looped: Some(true) });
        assert_eq!((on.media_position(65_000), on.media_seek, on.media_volume, on.media_muted, on.media_loop), (35_000, 1, 1.0, true, Some(true)));
    }
}
