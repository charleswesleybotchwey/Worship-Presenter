//! Moving video for the built-in NDI renderer. FFmpeg decodes the live video at its own
//! pace, already scaled to the stream's size (fit, fill or stretch) with the cue's colour
//! effects, and hands over raw BGRA frames. The player follows the core's media clock:
//! play, pause, a jump, Restart and the loop.

use std::io::Read;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

/// What should be playing.
#[derive(Clone, PartialEq, Debug)]
pub struct Spec {
    /// Changes when FFmpeg must start again (another video, a jump, play or pause).
    pub key: String,
    pub ffmpeg: PathBuf,
    pub file: PathBuf,
    /// Where to start in the file (ms) and where the cue ends (ms in the file).
    pub from_ms: u64,
    pub cue_start_ms: u64,
    pub cue_end_ms: Option<u64>,
    pub looping: bool,
    pub playing: bool,
    /// "fit", "fill" or "stretch".
    pub fit: String,
    /// FFmpeg filters for the cue's brightness, contrast, saturation and blur.
    pub effects: Option<String>,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
}

struct Feed {
    spec: Spec,
    stop: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
}

impl Drop for Feed {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(mut c) = self.child.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }
}

/// The newest decoded frame and a counter that moves with each new one.
#[derive(Default)]
pub struct Latest {
    pub count: AtomicU64,
    pub frame: Mutex<Vec<u8>>,
}

#[derive(Default)]
pub struct Player {
    feed: Option<Feed>,
    pub latest: Arc<Latest>,
}

impl Player {
    /// Plays `spec` (restarting FFmpeg only when it changed), or stops with None.
    pub fn want(&mut self, spec: Option<Spec>) {
        match spec {
            None => self.feed = None,
            Some(s) => {
                if self.feed.as_ref().is_some_and(|f| f.spec.key == s.key) {
                    return;
                }
                self.feed = None;
                let stop = Arc::new(AtomicBool::new(false));
                let child = Arc::new(Mutex::new(None));
                let (st, ch, latest, sp) = (stop.clone(), child.clone(), self.latest.clone(), s.clone());
                let _ = std::thread::Builder::new().name("ndi-video".into()).spawn(move || run(sp, st, ch, latest));
                self.feed = Some(Feed { spec: s, stop, child });
            }
        }
    }

    pub fn active(&self) -> bool {
        self.feed.is_some()
    }
}

/// The video filter: scaled to the frame as the item's fit says, then the cue's effects.
pub fn filter(fit: &str, w: u32, h: u32, effects: Option<&str>) -> String {
    let scale = match fit {
        "fill" => format!("scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}"),
        "stretch" => format!("scale={w}:{h}"),
        _ => format!("scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:black"),
    };
    match effects {
        Some(e) if !e.is_empty() => format!("{scale},{e},format=bgra"),
        _ => format!("{scale},format=bgra"),
    }
}

/// FFmpeg's arguments for one run from `from_ms` (one frame when paused).
pub fn args(s: &Spec, from_ms: u64) -> Vec<String> {
    let mut a: Vec<String> = ["-hide_banner", "-loglevel", "error", "-nostdin"].iter().map(|x| x.to_string()).collect();
    a.extend(["-ss".into(), format!("{:.3}", from_ms as f64 / 1000.0)]);
    if let Some(end) = s.cue_end_ms.filter(|e| *e > from_ms) {
        a.extend(["-t".into(), format!("{:.3}", (end - from_ms) as f64 / 1000.0)]);
    }
    a.extend(["-i".into(), s.file.to_string_lossy().into_owned()]);
    a.extend(["-an".into(), "-sn".into(), "-vf".into(), filter(&s.fit, s.width, s.height, s.effects.as_deref())]);
    if s.playing {
        a.extend(["-r".into(), s.fps.to_string()]);
    } else {
        a.extend(["-frames:v".into(), "1".into()]);
    }
    a.extend(["-pix_fmt".into(), "bgra".into(), "-f".into(), "rawvideo".into(), "pipe:1".into()]);
    a
}

fn run(s: Spec, stop: Arc<AtomicBool>, slot: Arc<Mutex<Option<Child>>>, latest: Arc<Latest>) {
    let size = (s.width * s.height * 4) as usize;
    let mut from = s.from_ms;
    let mut failures = 0;
    while !stop.load(Ordering::Relaxed) {
        let mut cmd = Command::new(&s.ffmpeg);
        cmd.args(args(&s, from)).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // no console window
        }
        let Ok(mut child) = cmd.spawn() else {
            crate::applog::write("NDI", "FFmpeg could not start for the video; the stream shows its picture");
            return;
        };
        let Some(mut out) = child.stdout.take() else { return };
        *slot.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(child);
        let mut buf = vec![0u8; size];
        let mut frames = 0u64;
        // FFmpeg gives a steady `fps` (-r); each frame is handed over at its time, and the
        // pipe holds FFmpeg back meanwhile (its own -re would let the first half second out at once)
        let begun = std::time::Instant::now();
        let step = std::time::Duration::from_secs_f64(1.0 / s.fps.max(1) as f64);
        while !stop.load(Ordering::Relaxed) && out.read_exact(&mut buf).is_ok() {
            if s.playing {
                let due = step * frames as u32;
                let now = begun.elapsed();
                if due > now {
                    std::thread::sleep(due - now);
                }
            }
            *latest.frame.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = buf.clone();
            latest.count.fetch_add(1, Ordering::Relaxed);
            frames += 1;
        }
        if let Some(mut c) = slot.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take() {
            let _ = c.kill();
            let _ = c.wait();
        }
        // paused (one frame), played to the end, or stopped: the last frame stays
        if stop.load(Ordering::Relaxed) || !s.playing || !s.looping {
            return;
        }
        // looping: from the cue's start again (a file FFmpeg cannot read is not retried for ever)
        failures = if frames == 0 { failures + 1 } else { 0 };
        if failures >= 3 {
            crate::applog::write("NDI", "FFmpeg could not read the video; the stream shows its picture");
            return;
        }
        from = s.cue_start_ms;
    }
}

/// FFmpeg filters standing in for the screens' CSS effects (None: as filmed).
pub fn effects(brightness: u16, contrast: u16, saturation: u16, blur: u16) -> Option<String> {
    let mut f = vec![];
    if brightness != 100 {
        let k = brightness as f32 / 100.0;
        f.push(format!("colorchannelmixer=rr={k:.2}:gg={k:.2}:bb={k:.2}"));
    }
    if contrast != 100 || saturation != 100 {
        f.push(format!("eq=contrast={:.2}:saturation={:.2}", contrast as f32 / 100.0, saturation as f32 / 100.0));
    }
    if blur > 0 {
        f.push(format!("gblur=sigma={:.1}", blur as f32 / 2.0));
    }
    (!f.is_empty()).then(|| f.join(","))
}

/// Straight-alpha BGRA `top` over opaque `under`, in place.
pub fn over(under: &mut [u8], top: &[u8]) {
    for (u, t) in under.chunks_exact_mut(4).zip(top.chunks_exact(4)) {
        let a = t[3] as u32;
        if a == 0 {
            continue;
        }
        for i in 0..3 {
            u[i] = ((t[i] as u32 * a + u[i] as u32 * (255 - a)) / 255) as u8;
        }
        u[3] = 255;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec() -> Spec {
        Spec { key: String::new(), ffmpeg: "ffmpeg".into(), file: "/m/a.mp4".into(), from_ms: 1500, cue_start_ms: 1000, cue_end_ms: Some(9000), looping: true, playing: true, fit: "fit".into(), effects: None, width: 1920, height: 1080, fps: 30 }
    }

    #[test]
    fn playing_runs_at_its_own_speed_within_the_cue() {
        let a = args(&spec(), 1500).join(" ");
        assert!(a.contains("-ss 1.500 -t 7.500 -i /m/a.mp4"), "{a}");
        assert!(a.contains("-r 30") && a.ends_with("-pix_fmt bgra -f rawvideo pipe:1"));
        assert!(a.contains("pad=1920:1080"));
    }

    #[test]
    fn paused_sends_one_frame() {
        let a = args(&Spec { playing: false, cue_end_ms: None, ..spec() }, 4000).join(" ");
        assert!(a.contains("-ss 4.000 -i") && a.contains("-frames:v 1") && !a.contains("-r "), "{a}");
    }

    #[test]
    fn fit_fill_and_effects() {
        assert!(filter("fill", 100, 50, None).starts_with("scale=100:50:force_original_aspect_ratio=increase,crop=100:50"));
        assert_eq!(filter("stretch", 10, 10, Some("eq=contrast=1.20:saturation=1.00")), "scale=10:10,eq=contrast=1.20:saturation=1.00,format=bgra");
        assert_eq!(effects(100, 100, 100, 0), None);
        assert!(effects(50, 100, 100, 4).unwrap().contains("rr=0.50") && effects(50, 100, 100, 4).unwrap().contains("gblur=sigma=2.0"));
    }

    /// With WP_FFMPEG set: a real 2-second video plays at its own speed, pauses on one
    /// frame, and loops back to the cue's start.
    #[test]
    fn real_ffmpeg_plays_pauses_and_loops() {
        let Some(ff) = std::env::var_os("WP_FFMPEG") else { return };
        let file = std::env::temp_dir().join("wp-ndi-video-test.mp4");
        let ok = Command::new(&ff).args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=25:duration=2", "-pix_fmt", "yuv420p"]).arg(&file).status().unwrap();
        assert!(ok.success());
        let (w, h) = (160u32, 90u32);
        let base = Spec { key: "a".into(), ffmpeg: ff.into(), file, from_ms: 0, cue_start_ms: 0, cue_end_ms: None, looping: false, playing: true, fit: "fit".into(), effects: effects(120, 100, 100, 0), width: w, height: h, fps: 25 };
        let wait = |p: &Player, n: u64, ms: u64| {
            let t = std::time::Instant::now();
            while p.latest.count.load(Ordering::Relaxed) < n && t.elapsed().as_millis() < ms as u128 {
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            p.latest.count.load(Ordering::Relaxed)
        };
        // playing: about 25 frames a second, the right size
        let mut p = Player::default();
        p.want(Some(base.clone()));
        let t = std::time::Instant::now();
        assert!(wait(&p, 25, 5000) >= 25);
        assert!(t.elapsed().as_millis() >= 900, "not at its own speed: {:?}", t.elapsed());
        assert_eq!(p.latest.frame.lock().unwrap().len(), (w * h * 4) as usize);
        // played to the end once: stops at 50 frames
        std::thread::sleep(std::time::Duration::from_millis(2500));
        let end = p.latest.count.load(Ordering::Relaxed);
        assert!((45..=52).contains(&end), "{end}");
        // paused: one frame
        let mut q = Player::default();
        q.want(Some(Spec { key: "b".into(), playing: false, from_ms: 1000, ..base.clone() }));
        std::thread::sleep(std::time::Duration::from_millis(1500));
        assert_eq!(q.latest.count.load(Ordering::Relaxed), 1);
        // looping a cue (0.5 s to 1 s): keeps going past the cue's length
        let mut l = Player::default();
        l.want(Some(Spec { key: "c".into(), looping: true, cue_start_ms: 500, cue_end_ms: Some(1000), from_ms: 500, ..base }));
        assert!(wait(&l, 40, 6000) >= 40);
        // stopping ends FFmpeg
        l.want(None);
        let n = l.latest.count.load(Ordering::Relaxed);
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(l.latest.count.load(Ordering::Relaxed) <= n + 1);
    }

    #[test]
    fn words_over_video() {
        let mut under = vec![0, 0, 0, 255, 100, 100, 100, 255];
        over(&mut under, &[255, 255, 255, 255, 0, 0, 0, 0]);
        assert_eq!(under, vec![255, 255, 255, 255, 100, 100, 100, 255]);
    }
}
