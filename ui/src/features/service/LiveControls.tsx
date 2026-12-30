// The service window's live controls and small parts (moved out of Control.tsx).

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ClearMenu } from "./ClearMenu";
import { nextMedia, playThrough, setPlayThrough } from "../../live/mediaQueue";
import { api, type LiveState, type MediaItem, type Mode, type Slide, type Timer } from "../../api";
import { fmtLeft, timerLeft, useNow } from "../../Cues";
import { Icon } from "../../Icon";
import { OutputDots } from "../../OutputsPanel";
import { useMediaUrl } from "../../theme/media";

/** Blank, Logo and Clear, with Go live beside them: at the top of the Live pane, where the
 *  operator is looking. Each is a switch: on, it stands out; pressed again, the words come back. */
export function LiveSwitches({ mode, onMode, children }: { mode: Mode | undefined; onMode: (m: Mode) => void; children?: React.ReactNode }) {
  const tips: Record<string, string> = { blank: "Black screens", logo: "The logo on the screens", clear: "Everything but the background goes: words, bands, shapes and pictures" };
  const btn = (m: Mode, label: string) => {
    const on = mode === m;
    return (
      <button className={`wp-btn wp-mode sw-btn ${on ? `is-on is-on--${m}` : ""}`} aria-pressed={on} onClick={() => onMode(on ? "live" : m)} title={on ? `${label} is on: press again to bring the words back` : tips[m]}>
        <Icon name={m} /> {label}
      </button>
    );
  };
  return (
    <div className="wp-service-actions ew-switch" role="group" aria-label="What the screens show">
      <div className="sw-group" role="group" aria-label="Switcher">
        {btn("blank", "Blank")}
        {btn("logo", "Logo")}
        {btn("clear", "Clear")}
      </div>
      <span className="wp-spacer" />
      {children}
    </div>
  );
}

export function ServiceActions({ state, looks }: { looks?: React.ReactNode; state: LiveState | undefined }) {
  return (
    <div className="wp-service-actions" role="group" aria-label="Screens">
      {/* layers (as ProPresenter): the media layer, props, macros and clear all */}
      <div className="sw-group sw-group--layers" role="group" aria-label="Layers">
      <button
        className={`wp-btn wp-mode sw-btn ${state?.media_off ? "is-on is-on--blank" : ""}`}
        aria-pressed={!!state?.media_off}
        title={state?.media_off ? "Backgrounds, pictures and video are hidden (the words stay): click to show them" : "Hide the backgrounds, pictures and video, keeping the words (Clear Media)"}
        onClick={() => void api.setMediaOff(!state?.media_off)}
      >
        <Icon name="layers" /> <span className="lbl2">{state?.media_off ? "Media off" : "Media"}</span>
      </button>
      <button className={`wp-btn sw-btn ${state?.props?.length ? "is-on is-on--props" : ""}`} title="Props: a logo, a LIVE badge, the sermon title, a clock" onClick={() => window.dispatchEvent(new CustomEvent("wp-props"))}>
        <Icon name="badge" /> <span className="lbl2">Props</span>{state?.props?.length ? ` ${state.props.length}` : ""}
      </button>
      <button data-opens-popover className={`wp-btn sw-btn ${state?.squeeze ? "is-on is-on--props" : ""}`} aria-pressed={!!state?.squeeze} title="Squeeze back: the screen shrinks into a box and the offering (or a notice) comes in around it" onClick={() => window.dispatchEvent(new CustomEvent("wp-squeeze"))}>
        <Icon name="squeeze" /> <span className="lbl2">Squeeze</span>
      </button>
      <button className="wp-btn sw-btn" title="Macros: one button for several actions" onClick={() => window.dispatchEvent(new CustomEvent("wp-macros"))}>
        <Icon name="bolt" /> <span className="lbl2">Macros</span>
      </button>
      {looks}
      <ClearMenu />
      </div>
      <OutputDots onOpen={() => window.dispatchEvent(new CustomEvent("wp-outputs"))} />
    </div>
  );
}

export function TimerChip({ timer, onClick }: { timer: Timer | null; onClick: () => void }) {
  const now = useNow(!!timer, 500);
  const left = timer ? timerLeft(timer, now) : 0;
  return (
    <button data-opens-popover className={`wp-btn wp-btn--quiet wp-num ${timer ? "is-on" : ""} ${timer && left < 0 ? "is-over" : ""}`} onClick={onClick} title="A countdown on the stage or the screens">
      <Icon name="timer" /> {timer ? fmtLeft(left) + (timer.paused_left_ms != null ? " paused" : "") : <span className="lbl1">Timer</span>}
    </button>
  );
}

export function AutoBar({ state, onPause }: { state: LiveState; onPause: (paused: boolean) => void }) {
  const now = useNow(!state.auto?.paused, 500);
  const a = state.auto!;
  const d = a.durations_ms[state.slide_idx] ?? 0;
  const left = Math.max(0, Math.ceil((d - (now - state.slide_since_ms)) / 1000));
  const last = state.slide_idx >= a.durations_ms.length - 1 && !a.looping;
  return (
    <div className="wp-livebar">
      <span className="wp-num">{a.paused ? "Paused" : last ? "Last slide" : `Next slide in ${left} s`}</span>
      {a.looping && <span className="wp-note wp-note--inline">Loops</span>}
      <span className="wp-spacer" />
      <button className="wp-btn" onClick={() => onPause(!a.paused)}>
        {a.paused ? "Resume advancing" : "Pause advancing"}
      </button>
    </div>
  );
}

export function RepeatBar({ state, slides, onSet }: { state: LiveState | undefined; slides: Slide[]; onSet: (label: string | null, total: number, done: number | null) => void }) {
  const labels = [...new Set(slides.map((s) => s.label))];
  const [label, setLabel] = useState(labels.find((l) => l.startsWith("C")) ?? labels[0] ?? "C");
  const [total, setTotal] = useState(3);
  const r = state?.repeat;
  if (!labels.length) return null;
  return (
    <div className="wp-livebar">
      {r ? (
        <>
          <span className="wp-num wp-livebar__count">
            {r.label}: {Math.min(r.done, 99)} of {r.total}
          </span>
          <button className="wp-icon-btn" aria-label="One fewer" onClick={() => onSet(r.label, r.total, Math.max(0, r.done - 1))}>
            <Icon name="minus" />
          </button>
          <button className="wp-icon-btn" aria-label="One more" onClick={() => onSet(r.label, r.total, r.done + 1)}>
            <Icon name="plus" />
          </button>
          <span className="wp-spacer" />
          <button className="wp-btn wp-btn--quiet" onClick={() => onSet(null, 1, null)}>
            Stop counting
          </button>
        </>
      ) : (
        <>
          <span>Count</span>
          <select className="wp-input" aria-label="Section to count" value={label} onChange={(e) => setLabel(e.target.value)}>
            {labels.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
          <span>×</span>
          <select className="wp-input" aria-label="Times" value={total} onChange={(e) => setTotal(Number(e.target.value))}>
            {[2, 3, 4, 5, 6, 8].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <button className="wp-btn wp-btn--quiet" onClick={() => onSet(label, total, null)} title="The stage display shows the count large for the band">
            Start counting
          </button>
        </>
      )}
    </div>
  );
}

export function Clock() {
  const now = useNow(true, 1000);
  return <span className="wp-num">{new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>;
}

export type SlideShow = "list" | "thumbs" | "whole";

export function ViewToggle({ value, onChange, whole }: { value: SlideShow; onChange: (v: SlideShow) => void; /** Preview: every item of the service order too */ whole?: boolean }) {
  return (
    <div className="wp-tabs ew-view" role="radiogroup" aria-label="Show slides as">
      <button role="radio" aria-checked={value === "list"} aria-selected={value === "list"} onClick={() => onChange("list")} title="Text list">
        List
      </button>
      <button role="radio" aria-checked={value === "thumbs"} aria-selected={value === "thumbs"} onClick={() => onChange("thumbs")} title="Pictures">
        Pictures
      </button>
      {whole && (
        <button role="radio" aria-checked={value === "whole"} aria-selected={value === "whole"} onClick={() => onChange("whole")} title="Every item of the service order, with its slides">
          <span className="wide-only">Whole </span>service
        </button>
      )}
    </div>
  );
}

/** A video or sound file in Preview, with EasyWorship-style controls: play, skip, seek,
 *  loop (also how it plays when live) and volume; muted to begin with. */
export function PreviewMedia({ item, barIn }: { item: MediaItem; barIn?: HTMLElement | null }) {
  const url = useMediaUrl();
  const src = url(`media:${item.path}`);
  const el = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [vol, setVol] = useState(0.8);
  const [loop, setLoop] = useState(item.repeat === "loop");
  useEffect(() => setLoop(item.repeat === "loop"), [item.id, item.repeat]);
  const m = () => el.current;
  // the controls go under the Preview monitor when there is a place for them, not over the picture
  const wrapBar = (bar: React.ReactNode) => (barIn ? createPortal(bar, barIn) : bar);
  const common = {
    ref: el,
    src,
    preload: "metadata" as const,
    loop,
    muted,
    onTimeUpdate: () => setT(m()?.currentTime ?? 0),
    onLoadedMetadata: () => (setDur(m()?.duration ?? 0), m() && (m()!.volume = vol)),
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onEnded: () => setPlaying(false),
  };
  return (
    <div className="pmx">
      {item.kind === "video" ? (
        <video className="ew-preview-media" playsInline {...common} onClick={() => (m()?.paused ? m()?.play() : m()?.pause())} />
      ) : (
        <div className="ew-preview-media ew-preview-media--audio">
          <span><Icon name="music" /> {item.title}</span>
          <audio {...common} />
        </div>
      )}
      {wrapBar(
      <MediaBar
        t={t * 1000}
        dur={dur * 1000}
        playing={playing}
        loop={loop}
        muted={muted}
        vol={vol}
        mutedTitle="Muted here (the screens are not affected): click to listen"
        onPlay={() => (m()?.paused ? void m()?.play() : m()?.pause())}
        onSeek={(ms) => m() && (m()!.currentTime = Math.max(0, Math.min(dur, ms / 1000)))}
        onLoop={() => {
          const next = !loop;
          setLoop(next);
          void api.setMediaOptions(item.id, next ? "loop" : "once", null).catch(() => {});
        }}
        onMute={() => setMuted((x) => !x)}
        onVol={(v) => {
          setVol(v);
          if (m()) m()!.volume = v;
          if (v > 0) setMuted(false);
        }}
      />,
      )}
    </div>
  );
}

export const fmtMs = (ms: number) => {
  const x = Math.max(0, Math.floor((isFinite(ms) ? ms : 0) / 1000));
  const h = Math.floor(x / 3600);
  const mm = Math.floor((x % 3600) / 60);
  const ss = String(x % 60).padStart(2, "0");
  return h ? `${h}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
};

/** EasyWorship's output media bar: play, back and forward 10 s, the position, loop, mute and volume. */
export function MediaBar({ t, dur, playing, loop, muted, vol, onPlay, onSeek, onLoop, onMute, onVol, mutedTitle, label, extra }: { t: number; dur: number; playing: boolean; loop: boolean; muted: boolean; vol: number; onPlay: () => void; onSeek: (ms: number) => void; onLoop: () => void; onMute: () => void; onVol: (v: number) => void; mutedTitle?: string; label?: string; extra?: React.ReactNode }) {
  const at = dur > 0 ? Math.min(t, dur) : t;
  return (
    <div className="pmx__bar pmx__bar--two" role="group" aria-label={label ?? "Media controls"}>
      <div className="pmx__row">
        <input className="pmx__seek" type="range" min={0} max={dur || 0} step={100} value={at} disabled={!dur} onChange={(e) => onSeek(Number(e.target.value))} aria-label="Position" style={{ ["--pmx-at" as string]: dur ? `${(at / dur) * 100}%` : "0%" }} />
        <span className="pmx__time wp-num">
          {fmtMs(at)} / {dur ? fmtMs(dur) : "--:--"}
        </span>
      </div>
      <div className="pmx__row">
        <button className="pmx__play" onClick={onPlay} aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause" : "Play"}>
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <span className="pmx__skip">
          <button className="wp-icon-btn" onClick={() => onSeek(Math.max(0, at - 10_000))} aria-label="Back 10 seconds" title="Back 10 seconds">
            <Icon name="back" />
          </button>
          <button className="wp-icon-btn" onClick={() => onSeek(dur > 0 ? Math.min(dur, at + 10_000) : at + 10_000)} aria-label="Forward 10 seconds" title="Forward 10 seconds">
            <Icon name="forward" />
          </button>
        </span>
        <span className="wp-spacer" />
        {extra}
        <button className={`wp-icon-btn ${loop ? "is-on" : ""}`} aria-pressed={loop} aria-label="Loop" title={loop ? "Loops: click to play once" : "Plays once: click to loop"} onClick={onLoop}>
          <Icon name="loop" />
        </button>
        <button className={`wp-icon-btn ${muted ? "is-muted" : ""}`} onClick={onMute} aria-label={muted ? "Unmute" : "Mute"} title={muted ? mutedTitle ?? "Muted: click for sound" : "Mute"}>
          <Icon name={muted ? "mute" : "speaker"} />
        </button>
        <input className="pmx__vol" type="range" min={0} max={1} step={0.05} value={muted ? 0 : vol} onChange={(e) => onVol(Number(e.target.value))} aria-label="Volume" />
      </div>
    </div>
  );
}

/** Where the live video is now, from the core's clock (the screens follow the same). */
export function mediaPosition(st: LiveState | undefined, now: number) {
  if (!st) return 0;
  const at = st.media_at_ms ?? 0;
  const since = st.media_since_ms ?? 0;
  return st.media_playing && since > 0 ? at + Math.max(0, now - since) : at;
}

/** The Live media bar: drives every screen through the core. */
export function LiveMediaBar({ state, item }: { state: LiveState | undefined; item: MediaItem }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!state?.media_playing) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [state?.media_playing]);
  // a trimmed video's length is the part that plays
  const dur = Math.max(0, (item.cue?.end_ms ?? item.duration_ms ?? 0) - (item.cue?.start_ms ?? 0));
  const loop = state?.media_loop ?? item.repeat === "loop";
  let t = mediaPosition(state, Math.max(now, Date.now()));
  if (dur > 0) t = loop ? t % dur : Math.min(t, dur);
  const set = (p: { playing?: boolean; seekMs?: number; volume?: number; muted?: boolean; looped?: boolean }) => void api.mediaSet(p).catch(() => {});
  // ProPresenter's playlist: at the end, the next video of the list it came from goes live
  const [through, setThrough] = useState(playThrough);
  const next = nextMedia(item.id);
  const went = useRef<number | null>(null);
  useEffect(() => {
    if (!through || loop || !next || !state?.media_playing || dur <= 0 || went.current === item.id) return;
    if (t >= dur - 250) {
      went.current = item.id;
      void api.goLive({ kind: "media", media_id: next.id, title: next.title }, 0).catch(() => {});
    }
  }, [t, through, loop, next, dur, item.id, state?.media_playing]);
  return (
    <div className="pmx pmx--live">
      <MediaBar
        label="Live media controls: every screen follows"
        t={t}
        dur={dur}
        playing={!!state?.media_playing}
        loop={loop}
        muted={!!state?.media_muted}
        vol={state?.media_volume ?? 1}
        mutedTitle="The main output is muted: click for sound"
        onPlay={() => set({ playing: !state?.media_playing })}
        onSeek={(ms) => set({ seekMs: Math.round(ms) })}
        onLoop={() => set({ looped: !loop })}
        onMute={() => set({ muted: !state?.media_muted })}
        onVol={(v) => set({ volume: v, ...(v > 0 && state?.media_muted ? { muted: false } : {}) })}
        extra={
      <button
        className={`wp-btn wp-btn--quiet pmx__through ${through ? "is-on" : ""}`}
        aria-pressed={through}
        disabled={loop}
        title={loop ? "This video loops" : next ? `At the end: “${next.title}” goes live` : "At the end, the next video of the list it came from goes live"}
        onClick={() => (setPlayThrough(!through), setThrough(!through))}
      >
        Then the next
      </button>
        }
      />
    </div>
  );
}

/** The media item in the Preview and Live lists: a card with its picture, its sound and
 *  its length on it, and the title under it. */
export function MediaTile({ item, current, onPick, onActivate, live }: { item: MediaItem; current: boolean; onPick: () => void; onActivate?: () => void; live?: boolean }) {
  const url = useMediaUrl();
  const thumb = item.thumb ? url(item.thumb.startsWith("data:") ? item.thumb : `media:${item.thumb}`) : item.kind === "image" ? url(`media:${item.path}`) : undefined;
  const len = item.kind !== "image" && item.duration_ms ? fmtMs((item.cue?.end_ms ?? item.duration_ms) - (item.cue?.start_ms ?? 0)) : null;
  return (
    <div className="mtile-wrap" role="listbox" aria-label={live ? "Live media" : "Preview media"}>
      <div
        role="option"
        aria-selected={current}
        className={`mtile ${current ? "is-current" : ""} ${live ? "mtile--live" : ""}`}
        onClick={onPick}
        onDoubleClick={onActivate}
        title={onActivate ? "Double-click to go live" : item.title}
      >
        <span className="mtile__n wp-num">1</span>
        <div className="mtile__pic">
          {thumb ? (
            <img src={thumb} alt="" />
          ) : item.kind === "video" && !item.missing ? (
            // a frame from the video itself
            <video src={`${url(`media:${item.path}`)}#t=1`} preload="metadata" muted playsInline />
          ) : (
            <Icon name={item.kind === "audio" ? "music" : item.kind === "image" ? "image" : "video"} />
          )}
          {item.kind !== "image" && (
            <span className="mtile__snd" aria-label="Has sound">
              <Icon name="speaker" />
            </span>
          )}
          {len && <span className="mtile__dur wp-num">{len}</span>}
        </div>
        <span className="mtile__title">
          <strong>{item.title}</strong>
          {item.repeat === "loop" ? " · loops" : ""}
        </span>
      </div>
    </div>
  );
}

/** Whether the screens are on, shared by the Screens button and the Live notice. */
export function useScreensOn(): [boolean, (on: boolean) => Promise<void>] {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const hear = (e: Event) => setOn((e as CustomEvent<boolean>).detail);
    window.addEventListener("wp-screens", hear);
    api.screensAreOn().then(setOn).catch(() => {});
    return () => window.removeEventListener("wp-screens", hear);
  }, []);
  const power = (want: boolean) =>
    api.screensPower(want).then((now) => {
      window.dispatchEvent(new CustomEvent("wp-screens", { detail: now }));
    });
  return [on, power];
}

/** Go live, as EasyWorship has it: the switch for the screens. Off, items are got ready in the
 *  Live pane and nobody sees them; on, whatever is in the Live pane is on the screens. */
export function GoLive({ rehearsal }: { rehearsal: boolean }) {
  const [on, power] = useScreensOn();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={`wp-btn golive ${on ? "is-on" : ""}`}
      aria-pressed={on}
      aria-label={on ? "Live" : "Go live"}
      disabled={busy || rehearsal}
      title={rehearsal ? "Rehearsal: nothing reaches the screens" : on ? "The screens are on. Press to switch every screen off (projector, stage, NDI)" : "Switch the screens on: what is in the Live pane shows"}
      onClick={() => (setBusy(true), void power(!on).finally(() => setBusy(false)))}
    >
      <span className="golive__dot" aria-hidden="true" />
      {on ? "Live" : "Go live"}
    </button>
  );
}
