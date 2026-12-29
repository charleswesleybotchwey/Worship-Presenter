import { useEffect, useRef, useState } from "react";
import { api, type Broadcast, type LiveState, type ProgramItem } from "../../api";
import { Icon } from "../../Icon";
import { mediaPosition } from "./LiveControls";

// Items of the service order that go on by themselves: their slides every so many seconds,
// then stop, start again, or hand over to the next item. A pre-service loop or a whole
// meditation can run without anyone at the desk; one click holds it.

type Auto = NonNullable<ProgramItem["auto"]>;
export interface GoOn {
  /** the item that comes next, and when (null: not at the last slide yet) */
  next: number;
  leftMs: number | null;
  slideMs: number | null;
  held: boolean;
  hold: (on: boolean) => void;
}

/** "every 8 s, then the next item" */
export function autoText(it: ProgramItem): string {
  const a = it.auto;
  if (!a) return "";
  const every = a.seconds ? (it.kind === "media" || it.kind === "web" ? `after ${a.seconds} s` : `every ${a.seconds} s`) : it.kind === "media" ? "when it ends" : "its own times";
  return `${every}, then ${a.then === "next" ? "the next item" : a.then === "loop" ? "from the start again" : "it stops"}`;
}
/** The next item with something to show. */
export function nextItem(items: ProgramItem[], at: number): number | null {
  for (let i = at + 1; i < items.length; i++) if (items[i].kind !== "header") return i;
  return null;
}
/** Milliseconds until what is live is over (null: not at its last slide, or it has no end). */
export function untilEnd(item: ProgramItem, live: Pick<Broadcast, "slides" | "media">, state: LiveState, now: number): number | null {
  const a = item.auto;
  if (!a || state.mode !== "live") return null;
  if (item.kind === "media" || item.kind === "web") {
    const m = live.media;
    if (item.kind === "media" && m && m.kind !== "image") {
      const dur = (m.cue?.end_ms ?? m.duration_ms ?? 0) - (m.cue?.start_ms ?? 0);
      return !state.media_playing || dur <= 0 || (state.media_loop ?? m.repeat === "loop") ? null : dur - mediaPosition(state, now);
    }
    return a.seconds ? a.seconds * 1000 - (now - state.slide_since_ms) : null;
  }
  if (!state.auto || state.auto.paused || state.slide_idx < live.slides.length - 1) return null;
  return (state.auto.durations_ms[state.slide_idx] ?? 0) - (now - state.slide_since_ms);
}

export function useAdvance({ items, at, sent, live, state, onNext }: { items: ProgramItem[]; at: number | null; sent: unknown; live: Broadcast | null; state: LiveState | null; onNext: (next: number) => Promise<void> }): GoOn | null {
  const row = at != null ? items[at] : null;
  const auto = row?.auto ?? null;
  const [held, setHeld] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  // a new item is live (or the same one again): its slides start going on
  // (not its place: an item added above it must not start it again, or let go of "Stay here")
  const key = row ? `${row.kind}|${"title" in row ? row.title : ""}` : "";
  useEffect(() => {
    setHeld(false);
    fired.current = false;
    if (!auto || !row || row.kind === "media" || row.kind === "web" || !live?.slides.length) return;
    if (auto.seconds) void api.setAutoEvery(auto.seconds * 1000, auto.then === "loop").catch(() => {});
    else if (row.kind === "announcement") void api.setAutoLoop(auto.then === "loop").catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, sent, auto?.seconds, auto?.then]);
  const next = row && auto?.then === "next" ? nextItem(items, at!) : null;
  const ticking = next != null && !held;
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [ticking]);
  const left = ticking && row && live && state ? untilEnd(row, live, state, now) : null;
  useEffect(() => {
    if (left == null || left > 100 || fired.current || next == null) return;
    fired.current = true;
    void onNext(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, next]);
  if (next == null || !state || state.mode !== "live") return null;
  // the operator turned the timing off in Live: it stays
  if (row!.kind !== "media" && row!.kind !== "web" && !state.auto) return null;
  const slide = state.auto && !state.auto.paused ? (state.auto.durations_ms[state.slide_idx] ?? 0) - (now - state.slide_since_ms) : null;
  return { next, leftMs: left, slideMs: slide, held, hold: (on) => {
    setHeld(on);
    if (state.auto) void api.setAutoPaused(on).catch(() => {});
  } };
}

const secs = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s} s`; };

/** In Live: what comes by itself and when, with one button to stay. */
export function AdvanceBar({ on, title }: { on: GoOn; title: string }) {
  return (
    <div className="wp-livebar adv" role="status">
      <Icon name="timer" />
      <span className="wp-num">
        {on.held ? "Staying on this item" : on.leftMs != null ? `“${title}” in ${secs(on.leftMs)}` : on.slideMs != null ? `Next slide in ${secs(on.slideMs)}, after the last “${title}”` : `Then “${title}”`}
      </span>
      <span className="wp-spacer" />
      <button className="wp-btn" onClick={() => on.hold(!on.held)}>
        {on.held ? "Go on by itself" : "Stay here"}
      </button>
    </div>
  );
}

/** Right-click on an item, Go on by itself. */
export function AdvanceDialog({ item, title, onSave, onClose }: { item: ProgramItem; title: string; onSave: (a: Auto | null) => void; onClose: () => void }) {
  const plays = item.kind === "media"; // a video or a sound ends by itself; a picture has no end
  const own = item.kind === "announcement";
  const [seconds, setSeconds] = useState(item.auto ? String(item.auto.seconds ?? "") : own || plays ? "" : item.kind === "scripture" ? "15" : "10");
  const [then, setThen] = useState<Auto["then"]>(item.auto?.then ?? "next");
  const n = Math.round(Number(seconds));
  const empty = !seconds.trim();
  const bad = empty ? !(own || plays) : !(n >= 1 && n <= 3600);
  const ends: [Auto["then"], string][] = plays || item.kind === "web" ? [["next", "The next item goes live"]] : [["next", "The next item goes live"], ["loop", "It starts again from its first slide"], ["stop", "It stays on the last slide"]];
  return (
    <div className="wp-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}>
      <form className="wp-dialog ask advd" role="dialog" aria-modal="true" aria-label="Go on by itself" onSubmit={(e) => (e.preventDefault(), !bad && onSave({ seconds: empty ? null : n, then: plays ? "next" : then }))}>
        <div className="ask__body">
          <p className="ask__lead">{title}</p>
          <label className="advd__secs">
            <span>{plays || item.kind === "web" ? "Goes on after" : "Next slide every"}</span>
            <input className="wp-input" inputMode="numeric" autoFocus value={seconds} onChange={(e) => setSeconds(e.target.value.replace(/\D/g, ""))} aria-label="Seconds" />
            <span>seconds</span>
          </label>
          {(own || plays) && <p className="ask__more">{own ? "Leave it empty to use the times set in the announcements." : "Leave it empty for a video or a sound: it goes on when it ends. A picture needs seconds."}</p>}
          {ends.length > 1 && (
            <fieldset className="advd__then">
              <legend>After the last slide</legend>
              {ends.map(([k, l]) => (
                <label key={k} className="wp-check">
                  <input type="radio" name="then" checked={then === k} onChange={() => setThen(k)} /> {l}
                </label>
              ))}
            </fieldset>
          )}
          <p className="ask__more">It starts when the item goes live. “Stay here” in Live holds it.</p>
        </div>
        <footer className="ask__foot">
          {item.auto && (
            <button type="button" className="wp-btn wp-btn--quiet" onClick={() => onSave(null)}>
              By hand again
            </button>
          )}
          <span className="wp-spacer" />
          <button type="button" className="wp-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="wp-btn wp-btn--primary" disabled={bad}>
            Save
          </button>
        </footer>
      </form>
    </div>
  );
}
